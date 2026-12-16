//! # rag_kernel — Núcleo RAG do Forge3D (camada 5 do blueprint)
//!
//! Adaptador de embeddings + indexer determinístico de documentação técnica:
//!
//! - **`EmbeddingProvider`** — contrato único para qualquer fonte de
//!   embeddings. Duas implementações:
//!   - `HashingEmbedder` — *feature hashing* determinístico (palavras +
//!     trigramas de caracteres -> FNV-1a -> N dims, tf sublinear, L2
//!     normalizado). Zero dependências, offline, byte-determinístico.
//!   - `HttpNeuralEmbedder` — placeholder do adapter neural assíncrono
//!     (MiniLM/bge via ONNX Runtime ou endpoint HTTP), ver
//!     `blueprint/05-ia3d-extensibilidade-rag.md`.
//! - **`RagIndex`** — chunking por headings, IDF por dimensão, serialização
//!   JSON determinística (Git-friendly: mesma árvore -> mesmos bytes).
//! - **`query`** — cosseno top-k com snippets.
//!
//! O W1 (apps/zforge_node) usa TF-IDF 384d equivalente em Node; este crate é
//! a versão Rust de produção com o mesmo contrato de consulta.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

/// Dimensão padrão dos embeddings do HashingEmbedder.
pub const EMBED_DIM: usize = 256;

/// Tamanho máximo (chars) de um chunk.
pub const CHUNK_MAX_CHARS: usize = 1_400;

// ---------------------------------------------------------------------------
// Provider de embeddings
// ---------------------------------------------------------------------------

/// Contrato de provedor de embeddings (adaptador neural plugável).
pub trait EmbeddingProvider {
    fn dim(&self) -> usize;
    fn embed_batch(&self, texts: &[&str]) -> Result<Vec<Vec<f32>>, String>;
}

fn fnv1a(bytes: &[u8]) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for &b in bytes {
        hash ^= b as u64;
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    hash
}

/// Tokeniza: palavras alfanuméricas (unicode) em minúsculas + trigramas de
/// caracteres das palavras (robustez morfológica para PT-BR/EN).
fn tokenize(text: &str) -> Vec<String> {
    let mut tokens: Vec<String> = Vec::new();
    let mut word = String::new();
    for ch in text.chars() {
        if ch.is_alphanumeric() || ch == '_' {
            word.push(ch);
        } else if !word.is_empty() {
            flush_word(&word, &mut tokens);
            word.clear();
        }
    }
    if !word.is_empty() {
        flush_word(&word, &mut tokens);
    }
    tokens
}

fn flush_word(word: &str, tokens: &mut Vec<String>) {
    let w = word.to_lowercase();
    tokens.push(w.clone());
    let chars: Vec<char> = w.chars().collect();
    if chars.len() >= 3 {
        for i in 0..=chars.len() - 3 {
            tokens.push(chars[i..i + 3].iter().collect());
        }
    }
}

/// Embeddings por *feature hashing* — determinístico, offline, sem deps.
pub struct HashingEmbedder {
    pub dim: usize,
}

impl HashingEmbedder {
    pub fn new(dim: usize) -> Self {
        assert!(dim >= 8, "dimensão mínima 8");
        Self { dim }
    }
}

impl Default for HashingEmbedder {
    fn default() -> Self {
        Self::new(EMBED_DIM)
    }
}

impl EmbeddingProvider for HashingEmbedder {
    fn dim(&self) -> usize {
        self.dim
    }

    fn embed_batch(&self, texts: &[&str]) -> Result<Vec<Vec<f32>>, String> {
        Ok(texts.iter().map(|t| embed_raw(t, self.dim)).collect())
    }
}

/// Vetor tf-hash bruto (sem IDF), tf sublinear, L2 normalizado.
fn embed_raw(text: &str, dim: usize) -> Vec<f32> {
    let mut counts = std::collections::BTreeMap::new();
    for tok in tokenize(text) {
        *counts.entry(tok).or_insert(0u32) += 1;
    }
    let mut v = vec![0.0f64; dim];
    for (tok, count) in counts {
        let slot = (fnv1a(tok.as_bytes()) % dim as u64) as usize;
        v[slot] += 1.0 + (count as f64).ln();
    }
    l2(&v).iter().map(|&x| x as f32).collect()
}

fn l2(v: &[f64]) -> Vec<f64> {
    let norm: f64 = v.iter().map(|x| x * x).sum::<f64>().sqrt();
    if norm > 1e-12 {
        v.iter().map(|x| x / norm).collect()
    } else {
        v.to_vec()
    }
}

/// Pondera um vetor bruto por IDF por dimensão e renormaliza (L2).
pub fn weight_and_normalize(v: &[f32], idf: &[f32]) -> Vec<f32> {
    let weighted: Vec<f64> = v
        .iter()
        .enumerate()
        .map(|(i, &x)| {
            let w = idf.get(i).copied().unwrap_or(0.0) as f64;
            x as f64 * w
        })
        .collect();
    l2(&weighted).iter().map(|&x| x as f32).collect()
}

/// Adapter neural assíncrono (contrato documentado no blueprint/05).
///
/// Em produção plugaria um modelo local (bge-micro/MiniLM via ONNX Runtime)
/// ou endpoint HTTP; este build entrega o contrato + erro explícito para
/// manter o núcleo livre de dependências de rede.
pub struct HttpNeuralEmbedder {
    pub endpoint: String,
    pub model: String,
}

impl EmbeddingProvider for HttpNeuralEmbedder {
    fn dim(&self) -> usize {
        384
    }

    fn embed_batch(&self, _texts: &[&str]) -> Result<Vec<Vec<f32>>, String> {
        Err(format!(
            "adapter neural '{model}' não habilitado neste build — configurar endpoint '{endpoint}' \
             com a feature 'neural' (ver blueprint/05-ia3d-extensibilidade-rag.md)",
            model = self.model,
            endpoint = self.endpoint
        ))
    }
}

// ---------------------------------------------------------------------------
// Índice
// ---------------------------------------------------------------------------

/// Um chunk indexado (seção de documento).
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Chunk {
    pub id: String,
    pub path: String,
    pub heading: String,
    pub text: String,
    pub vec: Vec<f32>,
}

/// Índice RAG serializável. Determinístico: mesma árvore de docs -> mesmos
/// bytes de JSON (arquivos ordenados por caminho, chunks em ordem de leitura).
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct RagIndex {
    pub schema_version: u32,
    pub dim: usize,
    pub idf: Vec<f32>,
    pub sources: Vec<String>,
    pub chunks: Vec<Chunk>,
}

fn chunk_markdown(path: &str, text: &str) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = Vec::new();
    let mut heading = String::from(path);
    let mut buf = String::new();
    for line in text.lines() {
        let trimmed = line.trim_start();
        if trimmed.starts_with("# ") || trimmed.starts_with("##") {
            if !buf.trim().is_empty() {
                out.push((heading.clone(), buf.trim().to_string()));
                buf.clear();
            }
            heading = trimmed.trim_start_matches('#').trim().to_string();
            continue;
        }
        buf.push_str(line);
        buf.push('\n');
        if buf.len() >= CHUNK_MAX_CHARS {
            out.push((heading.clone(), buf.trim().to_string()));
            buf.clear();
        }
    }
    if !buf.trim().is_empty() {
        out.push((heading.clone(), buf.trim().to_string()));
    }
    out
}

fn collect_files(root: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(root) else { return };
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_dir() {
            collect_files(&p, out);
        } else if matches!(
            p.extension().and_then(|s| s.to_str()),
            Some("md") | Some("txt") | Some("wgsl") | Some("rs") | Some("py") | Some("toml")
        ) {
            out.push(p);
        }
    }
}

impl RagIndex {
    /// Constrói o índice sobre os diretórios/arquivos listados (recursivo).
    pub fn build(roots: &[PathBuf], provider: &dyn EmbeddingProvider) -> Result<Self, String> {
        let mut files = Vec::new();
        for root in roots {
            if root.is_file() {
                files.push(root.clone());
            } else {
                collect_files(root, &mut files);
            }
        }
        files.sort();

        let mut chunks: Vec<Chunk> = Vec::new();
        let mut texts: Vec<String> = Vec::new();
        for path in &files {
            let Ok(text) = std::fs::read_to_string(path) else { continue };
            let path_str = path.to_string_lossy().replace('\\', "/");
            for (i, (heading, body)) in chunk_markdown(&path_str, &text).into_iter().enumerate() {
                let id = format!("{path_str}#L{i}");
                chunks.push(Chunk {
                    id,
                    path: path_str.clone(),
                    heading,
                    text: body,
                    vec: Vec::new(),
                });
                let last = chunks.len() - 1;
                texts.push(format!("{}\n{}", chunks[last].heading, chunks[last].text));
            }
        }
        if chunks.is_empty() {
            return Err("nenhum documento indexável nos caminhos informados".into());
        }

        let refs: Vec<&str> = texts.iter().map(|s| s.as_str()).collect();
        let raw = provider.embed_batch(&refs)?;
        let dim = provider.dim();

        // IDF por dimensão (log(N / df_dim)) sobre vetores não nulos.
        let mut df = vec![0u32; dim];
        for v in &raw {
            for (slot, &x) in v.iter().enumerate() {
                if x > 0.0 {
                    df[slot] += 1;
                }
            }
        }
        let n = raw.len().max(1) as f32;
        let idf: Vec<f32> = df
            .iter()
            .map(|&d| if d > 0 { (n / d as f32).ln().max(0.01) } else { 0.0 })
            .collect();

        for (chunk, v) in chunks.iter_mut().zip(raw.into_iter()) {
            chunk.vec = weight_and_normalize(&v, &idf);
        }

        Ok(Self {
            schema_version: 1,
            dim,
            idf,
            sources: roots
                .iter()
                .map(|p| p.to_string_lossy().replace('\\', "/"))
                .collect(),
            chunks,
        })
    }

    /// Serializa em JSON determinístico (pretty, ordem estável).
    pub fn to_json(&self) -> Result<String, String> {
        serde_json::to_string_pretty(self).map_err(|e| e.to_string())
    }

    pub fn save(&self, path: &Path) -> Result<(), String> {
        std::fs::write(path, self.to_json()?.as_bytes())
            .map_err(|e| format!("escrever {}: {e}", path.display()))
    }

    pub fn load(path: &Path) -> Result<Self, String> {
        let bytes = std::fs::read(path).map_err(|e| format!("ler {}: {e}", path.display()))?;
        serde_json::from_slice(&bytes).map_err(|e| e.to_string())
    }

    /// Consulta top-k por cosseno (IDF ponderado no vetor de consulta).
    pub fn query(&self, provider: &dyn EmbeddingProvider, text: &str, k: usize) -> Result<Vec<Scored>, String> {
        let raw = provider
            .embed_batch(&[text])?
            .into_iter()
            .next()
            .ok_or("provider devolveu vetor vazio")?;
        let q = weight_and_normalize(&raw, &self.idf);
        let q_norm: f32 = q.iter().map(|x| x * x).sum::<f32>().sqrt().max(1e-9);

        let mut scored: Vec<Scored> = self
            .chunks
            .iter()
            .map(|c| {
                let c_norm: f32 = c.vec.iter().map(|x| x * x).sum::<f32>().sqrt().max(1e-9);
                let dot: f32 = q.iter().zip(c.vec.iter()).map(|(a, b)| a * b).sum();
                Scored {
                    id: c.id.clone(),
                    path: c.path.clone(),
                    heading: c.heading.clone(),
                    score: dot / (q_norm * c_norm),
                    snippet: snippet(&c.text, 140),
                }
            })
            .collect();
        // Ordem determinística: score desc, desempate por id.
        scored.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap().then(a.id.cmp(&b.id)));
        scored.truncate(k);
        Ok(scored)
    }
}

fn snippet(text: &str, max_chars: usize) -> String {
    let flat: String = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if flat.len() <= max_chars {
        flat
    } else {
        let cut: String = flat.chars().take(max_chars).collect();
        format!("{cut}…")
    }
}

/// Resultado ranqueado de uma consulta.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Scored {
    pub id: String,
    pub path: String,
    pub heading: String,
    pub score: f32,
    pub snippet: String,
}
