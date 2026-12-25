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
//! - **`query`** — cosseno top-k com snippets (ranking denso puro).
//! - **`query_hybrid`** — Fase B: funde o ranking denso com um índice lexical
//!   BM25 (k1=1,2, b=0,75) por Reciprocal Rank Fusion (RRF, k=60), filtrando
//!   evidência zero; determinístico (desempate por id). Cada chunk carrega
//!   header contextual `doc › seção` (contextual retrieval determinístico),
//!   espelhando `apps/zforge_node/src/rag/pipeline.js`.
//!
//! ## Ondas de otimização (prescrição `apps/zforge_node/knowledge/
//! rag-retrieval-optimization.md`, nesta ordem)
//!
//! - **W1 — `rerank.rs` / `RagIndex::query_rerank`**: cross-encoder REAL
//!   (bge-reranker-v2-m3) via Provider HTTP (`HttpReranker`, API `/rerank`
//!   do TEI) — recupera amplo (top-50) e rerankeia para top-k. Plug point
//!   no contrato `RerankProvider`, mesmo padrão do `EmbeddingProvider`.
//! - **W2 — `quant.rs` / `QuantizedIndex`**: quantização int8 simétrica por
//!   vetor (4× menor, perda desprezível), semântica espelhando sqlite-vec;
//!   canal lexical BM25 permanece exato. Camada on-device de crescimento.
//! - **ANN — `ann.rs` / `RagIndex::query_hybrid_scaled`**: HNSW (m=16,
//!   ef_construct=100, ef_search 64–128) SÓ acima de ~50k vetores
//!   (`SearchMode::for_scale`); abaixo, varredura exata com recall 100%.
//!
//! O W1 (apps/zforge_node) usa TF-IDF 384d + BM25 híbrido + rerank opt-in
//! em Node; este crate é a versão Rust de produção com o MESMO contrato.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

pub mod ann;
pub mod quant;
pub mod rerank;

pub use ann::{
    HnswIndex, HnswParams, SearchMode, HNSW_EF_CONSTRUCT, HNSW_EF_SEARCH, HNSW_M, HNSW_M0,
    HNSW_MIN_VECTORS,
};
pub use quant::{
    cosine_int8, dequantize, quantize, QuantizedChunk, QuantizedIndex, QuantizedVec,
    QUANT_SCHEMA_VERSION,
};
pub use rerank::{
    validate_and_sort_rerank, HttpReranker, NoopReranker, RerankProvider, RerankScore,
    RERANK_MODEL, RERANK_RETRIEVE_K,
};

/// Dimensão padrão dos embeddings do HashingEmbedder.
pub const EMBED_DIM: usize = 256;

/// Tamanho máximo (chars) de um chunk.
pub const CHUNK_MAX_CHARS: usize = 1_400;

/// Constante k da Reciprocal Rank Fusion — padrão validado da literatura.
pub const RRF_K: usize = 60;
/// Saturação de termo (k1) do BM25 — padrão da literatura.
pub const BM25_K1: f64 = 1.2;
/// Normalização por comprimento (b) do BM25 — padrão da literatura.
pub const BM25_B: f64 = 0.75;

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
    /// Header contextual `doc › seção` (Fase B; índices antigos carregam vazio).
    #[serde(default)]
    pub header: String,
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

fn chunk_markdown(_path: &str, text: &str) -> (Option<String>, Vec<(String, String)>) {
    let mut out: Vec<(String, String)> = Vec::new();
    let mut doc_title: Option<String> = None;
    let mut heading = String::new();
    let mut buf = String::new();
    for line in text.lines() {
        let trimmed = line.trim_start();
        if trimmed.starts_with("# ") || trimmed.starts_with("##") {
            if !buf.trim().is_empty() {
                out.push((heading.clone(), buf.trim().to_string()));
                buf.clear();
            }
            let h = trimmed.trim_start_matches('#').trim().to_string();
            if doc_title.is_none() {
                doc_title = Some(h.clone());
            }
            heading = h;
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
    (doc_title, out)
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
            let (doc_title, sections) = chunk_markdown(&path_str, &text);
            for (i, (heading, body)) in sections.into_iter().enumerate() {
                let id = format!("{path_str}#L{i}");
                // Header contextual determinístico (Fase B — paridade com o W1):
                // `doc › seção`, filtrando partes vazias, sem LLM.
                let header = match (&doc_title, heading.is_empty()) {
                    (Some(t), true) => t.clone(),
                    (Some(t), false) => {
                        if *t == heading {
                            heading.clone()
                        } else {
                            format!("{t} › {heading}")
                        }
                    }
                    (None, _) => heading.clone(),
                };
                chunks.push(Chunk {
                    id,
                    path: path_str.clone(),
                    heading,
                    header,
                    text: body,
                    vec: Vec::new(),
                });
                let last = chunks.len() - 1;
                let header = &chunks[last].header;
                if header.is_empty() {
                    texts.push(chunks[last].text.clone());
                } else {
                    texts.push(format!("{header}\n\n{}", chunks[last].text));
                }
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
            schema_version: 2,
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
                let s = dot / (q_norm * c_norm);
                Scored {
                    id: c.id.clone(),
                    path: c.path.clone(),
                    heading: c.heading.clone(),
                    score: s,
                    dense: s,
                    lexical: 0.0,
                    rerank: 0.0,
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

pub(crate) fn snippet(text: &str, max_chars: usize) -> String {
    let flat: String = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if flat.len() <= max_chars {
        flat
    } else {
        let cut: String = flat.chars().take(max_chars).collect();
        format!("{cut}…")
    }
}

/// Resultado ranqueado de uma consulta.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Scored {
    pub id: String,
    pub path: String,
    pub heading: String,
    /// Score principal do modo em uso: cosseno (dense), RRF (hybrid) ou
    /// score do cross-encoder (rerank).
    pub score: f32,
    /// Score denso (cosseno IDF-ponderado). Em `query_hybrid`, 0.0 = não ranqueado no denso.
    #[serde(default)]
    pub dense: f32,
    /// Score lexical (BM25). Em `query_hybrid`, 0.0 = sem evidência lexical.
    #[serde(default)]
    pub lexical: f32,
    /// Score do cross-encoder (W1). 0.0 quando o rerank não rodou.
    #[serde(default)]
    pub rerank: f32,
    pub snippet: String,
}

/// Referência unificada de chunk para a fusão RRF compartilhada entre a
/// camada f32 (`RagIndex`) e a camada int8 (`QuantizedIndex`, W2).
pub(crate) enum ChunkRef<'a> {
    F32(&'a Chunk),
    Int8(&'a crate::quant::QuantizedChunk),
}

impl<'a> ChunkRef<'a> {
    pub(crate) fn id(&self) -> &str {
        match self {
            ChunkRef::F32(c) => &c.id,
            ChunkRef::Int8(c) => &c.id,
        }
    }

    pub(crate) fn path(&self) -> &str {
        match self {
            ChunkRef::F32(c) => &c.path,
            ChunkRef::Int8(c) => &c.path,
        }
    }

    pub(crate) fn heading(&self) -> &str {
        match self {
            ChunkRef::F32(c) => &c.heading,
            ChunkRef::Int8(c) => &c.heading,
        }
    }

    pub(crate) fn text(&self) -> &str {
        match self {
            ChunkRef::F32(c) => &c.text,
            ChunkRef::Int8(c) => &c.text,
        }
    }
}

// ---------------------------------------------------------------------------
// BM25 (canal lexical da busca híbrida — paridade com apps/zforge_node)
// ---------------------------------------------------------------------------

/// Estatísticas BM25 sobre os textos indexados (mesma fórmula do W1:
/// idf saturado ln(1 + (N - dft + 0,5)/(dft + 0,5)), saturação k1 e
/// normalização por comprimento b). Construído on-the-fly por consulta:
/// com centenas de chunks o custo é irrelevante e não muda o schema do índice.
/// `BTreeMap` em toda iteração garante ordem estável dos termos (somatório
/// determinístico byte-a-byte).
pub struct Bm25Stats {
    docs: Vec<BTreeMap<String, u32>>,
    lens: Vec<usize>,
    df: BTreeMap<String, u32>,
    avg_len: f64,
}

impl Bm25Stats {
    /// Refit determinístico sobre os textos (ordem de chamada = ordem do doc).
    pub fn fit(texts: &[&str]) -> Self {
        let mut docs: Vec<BTreeMap<String, u32>> = Vec::with_capacity(texts.len());
        let mut lens: Vec<usize> = Vec::with_capacity(texts.len());
        let mut df: BTreeMap<String, u32> = BTreeMap::new();
        for text in texts {
            let mut tf: BTreeMap<String, u32> = BTreeMap::new();
            for tok in tokenize(text) {
                *tf.entry(tok).or_insert(0) += 1;
            }
            for t in tf.keys() {
                *df.entry(t.clone()).or_insert(0) += 1;
            }
            let len: usize = tf.values().map(|&x| x as usize).sum();
            docs.push(tf);
            lens.push(len);
        }
        let avg_len = if lens.is_empty() {
            0.0
        } else {
            lens.iter().sum::<usize>() as f64 / lens.len() as f64
        };
        Self { docs, lens, df, avg_len }
    }

    /// Score BM25 bruto de um documento para a query (soma por termo).
    fn score_doc(&self, query_tf: &BTreeMap<String, u32>, idx: usize) -> f64 {
        if self.avg_len <= 0.0 || self.lens[idx] == 0 {
            return 0.0;
        }
        let n = self.docs.len() as f64;
        let tf = &self.docs[idx];
        let len = self.lens[idx] as f64;
        let mut s = 0.0f64;
        for (t, &qf) in query_tf {
            let Some(&dft) = self.df.get(t) else { continue };
            if dft == 0 {
                continue;
            }
            let Some(&f) = tf.get(t) else { continue };
            if f == 0 {
                continue;
            }
            let dft = dft as f64;
            let f = f as f64;
            let idf = (1.0 + (n - dft + 0.5) / (dft + 0.5)).ln();
            let norm = (f * (BM25_K1 + 1.0))
                / (f + BM25_K1 * (1.0 - BM25_B + BM25_B * len / self.avg_len));
            s += idf * norm * qf as f64;
        }
        s
    }

    /// Ranking completo ({índice, score}) — desc, desempate por índice.
    pub fn rank(&self, query: &str) -> Vec<(usize, f32)> {
        let mut qt: BTreeMap<String, u32> = BTreeMap::new();
        for tok in tokenize(query) {
            *qt.entry(tok).or_insert(0) += 1;
        }
        let mut out: Vec<(usize, f32)> = self
            .docs
            .iter()
            .enumerate()
            .map(|(idx, _)| (idx, self.score_doc(&qt, idx) as f32))
            .collect();
        out.sort_by(|a, b| {
            b.1.partial_cmp(&a.1)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then(a.0.cmp(&b.0))
        });
        out
    }
}

impl RagIndex {
    /// Consulta HÍBRIDA (Fase B — paridade com `store.searchHybrid` do W1):
    /// funde o ranking denso (cosseno IDF-ponderado) com o lexical (BM25)
    /// por Reciprocal Rank Fusion — score(d) = Σ 1/(rrf_k + rank_i(d))
    /// sobre os dois rankings completos. Ranking com score 0 em AMBOS os
    /// sinais não entra na fusão (evidência zero não é candidato).
    /// Determinístico: desempate por id (comparação por bytes do id).
    pub fn query_hybrid(
        &self,
        provider: &dyn EmbeddingProvider,
        text: &str,
        k: usize,
        rrf_k: usize,
    ) -> Result<Vec<Scored>, String> {
        if self.chunks.is_empty() {
            return Ok(Vec::new());
        }
        let raw = provider
            .embed_batch(&[text])?
            .into_iter()
            .next()
            .ok_or("provider devolveu vetor vazio")?;
        let q = weight_and_normalize(&raw, &self.idf);
        let q_norm: f32 = q.iter().map(|x| x * x).sum::<f32>().sqrt().max(1e-9);

        // ranking denso completo (cosseno > 0), desempate por posição
        let mut dense: Vec<(usize, f32)> = self
            .chunks
            .iter()
            .enumerate()
            .map(|(i, c)| {
                let c_norm: f32 = c.vec.iter().map(|x| x * x).sum::<f32>().sqrt().max(1e-9);
                let dot: f32 = q.iter().zip(c.vec.iter()).map(|(a, b)| a * b).sum();
                (i, dot / (q_norm * c_norm))
            })
            .filter(|(_, s)| *s > 0.0)
            .collect();
        dense.sort_by(|a, b| {
            b.1.partial_cmp(&a.1)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then(a.0.cmp(&b.0))
        });

        // ranking lexical completo (BM25 sobre header+text, como o W1)
        let texts: Vec<String> = self
            .chunks
            .iter()
            .map(|c| {
                if c.header.is_empty() {
                    c.text.clone()
                } else {
                    format!("{}\n\n{}", c.header, c.text)
                }
            })
            .collect();
        let refs: Vec<&str> = texts.iter().map(|s| s.as_str()).collect();
        let bm25 = Bm25Stats::fit(&refs);
        let lexical: Vec<(usize, f32)> = bm25
            .rank(text)
            .into_iter()
            .filter(|(_, s)| *s > 0.0)
            .collect();

        // fusão RRF compartilhada com a camada int8 (W2) — mesma fórmula,
        // mesmos filtros de evidência zero e desempate por id (quant::fuse_rrf).
        let chunk_refs: Vec<ChunkRef> = self.chunks.iter().map(ChunkRef::F32).collect();
        Ok(quant::fuse_rrf(&chunk_refs, dense, lexical, rrf_k, k))
    }
}

// ---------------------------------------------------------------------------
// W1 + Fase 3 — rerank cross-encoder e gate de escala ANN
// ---------------------------------------------------------------------------

impl RagIndex {
    /// W1 — consulta com RERANK por cross-encoder REAL (plug point
    /// `RerankProvider`, mesma disciplina do `EmbeddingProvider`): recupera
    /// amplo (top-`RERANK_RETRIEVE_K` = 50, híbrido denso+lexical) e
    /// rerankeia para top-k com o provider. O score principal passa a ser o
    /// do cross-encoder; dense/lexical são preservados para auditoria. Erros
    /// do provider propagam (falha explícita > ranking silenciosamente pior).
    /// Determinístico: `validate_and_sort_rerank` impõe permutação completa,
    /// desc por score, desempate por índice ascendente.
    pub fn query_rerank(
        &self,
        provider: &dyn EmbeddingProvider,
        reranker: &dyn RerankProvider,
        text: &str,
        k: usize,
    ) -> Result<Vec<Scored>, String> {
        let retrieve = RERANK_RETRIEVE_K.max(k);
        let broad = self.query_hybrid(provider, text, retrieve, RRF_K)?;
        if broad.is_empty() {
            return Ok(Vec::new());
        }
        // Texto do candidato = header + text (mesma entrada do canal lexical
        // e do W1 Node) — o cross-encoder vê o contexto que o chunking cortou.
        let by_id: BTreeMap<&str, &Chunk> =
            self.chunks.iter().map(|c| (c.id.as_str(), c)).collect();
        let cands: Result<Vec<String>, String> = broad
            .iter()
            .map(|h| {
                let c = by_id
                    .get(h.id.as_str())
                    .ok_or_else(|| format!("rerank: candidato '{}' fora do índice", h.id))?;
                Ok(if c.header.is_empty() {
                    c.text.clone()
                } else {
                    format!("{}\n\n{}", c.header, c.text)
                })
            })
            .collect();
        let cands = cands?;
        let refs: Vec<&str> = cands.iter().map(|s| s.as_str()).collect();
        let order = validate_and_sort_rerank(reranker.rerank(text, &refs)?, refs.len())?;
        let k = k.max(1);
        let mut scored: Vec<Scored> = order
            .into_iter()
            .take(k)
            .map(|r| {
                let b = &broad[r.index];
                Scored {
                    id: b.id.clone(),
                    path: b.path.clone(),
                    heading: b.heading.clone(),
                    score: r.score,
                    dense: b.dense,
                    lexical: b.lexical,
                    rerank: r.score,
                    snippet: b.snippet.clone(),
                }
            })
            .collect();
        scored.sort_by(|a, b| {
            b.score
                .partial_cmp(&a.score)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then(a.id.cmp(&b.id))
        });
        Ok(scored)
    }

    /// Modo de busca do canal denso para a escala atual (gate da prescrição:
    /// varredura exata abaixo de ~50k vetores, HNSW acima).
    pub fn search_mode(&self) -> SearchMode {
        SearchMode::for_scale(self.chunks.len())
    }

    /// Fase 3 — consulta híbrida com GATE DE ESCALA: abaixo de
    /// `HNSW_MIN_VECTORS` (~50k) delega para `query_hybrid` (varredura exata,
    /// recall 100% — ANN seria complexidade sem retorno); acima, constrói o
    /// grafo HNSW determinístico (m=16, ef_construct=100, ef_search=64) para
    /// o canal denso e funde com o lexical BM25 por RRF, sem alterar o
    /// contrato de saída.
    pub fn query_hybrid_scaled(
        &self,
        provider: &dyn EmbeddingProvider,
        text: &str,
        k: usize,
        rrf_k: usize,
    ) -> Result<Vec<Scored>, String> {
        if self.chunks.is_empty() || self.search_mode() == SearchMode::BruteForce {
            return self.query_hybrid(provider, text, k, rrf_k);
        }
        let raw = provider
            .embed_batch(&[text])?
            .into_iter()
            .next()
            .ok_or("provider devolveu vetor vazio")?;
        let q = weight_and_normalize(&raw, &self.idf);

        // canal denso via ANN (recuperação ampla, mesmo retrieve do W1)
        let ids: Vec<String> = self.chunks.iter().map(|c| c.id.clone()).collect();
        let vecs: Vec<Vec<f32>> = self.chunks.iter().map(|c| c.vec.clone()).collect();
        let hnsw = HnswIndex::build(ids, vecs, HnswParams::default());
        let retrieve = RERANK_RETRIEVE_K.max(k);
        let dense: Vec<(usize, f32)> = hnsw
            .search(&q, retrieve)
            .into_iter()
            .map(|(i, d)| (i, 1.0 - d))
            .filter(|(_, s)| *s > 0.0)
            .collect();

        // canal lexical exato (BM25 sobre header+text) — idêntico ao exato
        let texts: Vec<String> = self
            .chunks
            .iter()
            .map(|c| {
                if c.header.is_empty() {
                    c.text.clone()
                } else {
                    format!("{}\n\n{}", c.header, c.text)
                }
            })
            .collect();
        let refs: Vec<&str> = texts.iter().map(|s| s.as_str()).collect();
        let bm25 = Bm25Stats::fit(&refs);
        let lexical: Vec<(usize, f32)> = bm25
            .rank(text)
            .into_iter()
            .filter(|(_, s)| *s > 0.0)
            .collect();

        let chunk_refs: Vec<ChunkRef> = self.chunks.iter().map(ChunkRef::F32).collect();
        Ok(quant::fuse_rrf(&chunk_refs, dense, lexical, rrf_k, k))
    }
}
