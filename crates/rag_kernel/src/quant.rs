//! Fase W2 (`apps/zforge_node/knowledge/rag-retrieval-optimization.md`):
//! quantização int8 simétrica por vetor — a camada on-device de store que
//! corta o custo em 4× (f32 → i8) com perda desprezível.
//!
//! A semântica espelha a quantização int8 do sqlite-vec (C puro, embutido —
//! <https://github.com/asg017/sqlite-vec>): vetores `vec0` quantizados com
//! escala por vetor + produto interno acumulado em inteiro. O sqlite-vec é
//! o caminho de crescimento do store W2 (troca de backend sem alterar a
//! interface — plug point documentado no `VectorStore` do W1); esta camada
//! entrega o mesmo formato matemático determinístico no núcleo zero-dep.
//!
//! Na escala da Forge (centenas a poucos milhares de vetores) a varredura
//! exata de cosseno é rápida e tem recall de 100% — a quantização reduz o
//! footprint sem abrir mão da varredura exata (o ganho ANN/HNSW vem só
//! acima de ~50k, ver `ann.rs`).

use serde::{Deserialize, Serialize};

use crate::RagIndex;

/// Vetor quantizado int8 simétrico: `q[i] = round(v[i] / scale)`,
/// `scale = max|v| / 127`.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct QuantizedVec {
    pub scale: f32,
    pub q: Vec<i8>,
}

/// Quantização int8 simétrica por vetor (determinística).
pub fn quantize(v: &[f32]) -> QuantizedVec {
    let max_abs = v.iter().fold(0.0f32, |m, &x| m.max(x.abs()));
    let scale = (max_abs / 127.0).max(1e-12);
    let q = v
        .iter()
        .map(|&x| ((x / scale).round().clamp(-127.0, 127.0)) as i8)
        .collect();
    QuantizedVec { scale, q }
}

/// Reconstrução f32 (exata em relação aos bytes int8).
pub fn dequantize(qv: &QuantizedVec) -> Vec<f32> {
    qv.q.iter().map(|&x| x as f32 * qv.scale).collect()
}

/// Cosseno no espaço int8: produto interno acumulado em i64 (sem perda de
/// arredondamento intermediário) sobre os BYTES quantizados — determinístico
/// e independente da escala individual dos vetores.
pub fn cosine_int8(a: &QuantizedVec, b: &QuantizedVec) -> f32 {
    let mut dot: i64 = 0;
    let mut na: i64 = 0;
    let mut nb: i64 = 0;
    for i in 0..a.q.len().min(b.q.len()) {
        let (x, y) = (a.q[i] as i64, b.q[i] as i64);
        dot += x * y;
        na += x * x;
        nb += y * y;
    }
    if na == 0 || nb == 0 {
        return 0.0;
    }
    (dot as f32 / ((na as f32).sqrt() * (nb as f32).sqrt())).clamp(-1.0, 1.0)
}

/// Chunk quantizado: metadados intactos (id/path/heading/header/text) e o
/// vetor em int8. O texto NÃO é quantizado — o canal lexical (BM25) segue
/// exato na camada W2.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct QuantizedChunk {
    pub id: String,
    pub path: String,
    pub heading: String,
    #[serde(default)]
    pub header: String,
    pub text: String,
    pub q: QuantizedVec,
}

/// Índice RAG na camada W2 (int8). Serialização JSON determinística, no
/// mesmo padrão Git-friendly do `RagIndex` (f32).
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct QuantizedIndex {
    pub schema_version: u32,
    pub dim: usize,
    pub idf: Vec<f32>,
    pub sources: Vec<String>,
    pub chunks: Vec<QuantizedChunk>,
}

/// Versão do schema da camada quantizada.
pub const QUANT_SCHEMA_VERSION: u32 = 1;

impl QuantizedIndex {
    /// Converte um `RagIndex` f32 para a camada int8 (W2). Metadados e IDF
    /// são preservados; cada vetor vira `{scale, q}`.
    pub fn from_rag_index(src: &RagIndex) -> Self {
        Self {
            schema_version: QUANT_SCHEMA_VERSION,
            dim: src.dim,
            idf: src.idf.clone(),
            sources: src.sources.clone(),
            chunks: src
                .chunks
                .iter()
                .map(|c| QuantizedChunk {
                    id: c.id.clone(),
                    path: c.path.clone(),
                    heading: c.heading.clone(),
                    header: c.header.clone(),
                    text: c.text.clone(),
                    q: quantize(&c.vec),
                })
                .collect(),
        }
    }

    /// Serializa em JSON determinístico (mesmo padrão do f32).
    pub fn to_json(&self) -> Result<String, String> {
        serde_json::to_string_pretty(self).map_err(|e| e.to_string())
    }

    pub fn save(&self, path: &std::path::Path) -> Result<(), String> {
        std::fs::write(path, self.to_json()?.as_bytes())
            .map_err(|e| format!("escrever {}: {e}", path.display()))
    }

    pub fn load(path: &std::path::Path) -> Result<Self, String> {
        let bytes =
            std::fs::read(path).map_err(|e| format!("ler {}: {e}", path.display()))?;
        serde_json::from_slice(&bytes).map_err(|e| e.to_string())
    }

    fn query_vec(&self, provider: &dyn crate::EmbeddingProvider, text: &str) -> Result<QuantizedVec, String> {
        let raw = provider
            .embed_batch(&[text])?
            .into_iter()
            .next()
            .ok_or("provider devolveu vetor vazio")?;
        let q = crate::weight_and_normalize(&raw, &self.idf);
        Ok(quantize(&q))
    }

    /// Consulta top-k por cosseno int8 (varredura exata sobre os bytes
    /// quantizados — recall 100% na camada W2).
    pub fn query(
        &self,
        provider: &dyn crate::EmbeddingProvider,
        text: &str,
        k: usize,
    ) -> Result<Vec<crate::Scored>, String> {
        if self.chunks.is_empty() {
            return Ok(Vec::new());
        }
        let q = self.query_vec(provider, text)?;
        let mut scored: Vec<crate::Scored> = self
            .chunks
            .iter()
            .map(|c| {
                let s = cosine_int8(&q, &c.q);
                crate::Scored {
                    id: c.id.clone(),
                    path: c.path.clone(),
                    heading: c.heading.clone(),
                    score: s,
                    dense: s,
                    lexical: 0.0,
                    rerank: 0.0,
                    snippet: crate::snippet(&c.text, 140),
                }
            })
            .collect();
        scored.sort_by(|a, b| {
            b.score
                .partial_cmp(&a.score)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then(a.id.cmp(&b.id))
        });
        scored.truncate(k.max(1));
        Ok(scored)
    }

    /// Consulta HÍBRIDA na camada W2: canal denso via cosseno int8 + canal
    /// lexical BM25 exato (texto não quantizado), fundidos por RRF — mesma
    /// fórmula e filtros de evidência zero do `RagIndex::query_hybrid`.
    pub fn query_hybrid(
        &self,
        provider: &dyn crate::EmbeddingProvider,
        text: &str,
        k: usize,
        rrf_k: usize,
    ) -> Result<Vec<crate::Scored>, String> {
        if self.chunks.is_empty() {
            return Ok(Vec::new());
        }
        let q = self.query_vec(provider, text)?;

        // canal denso completo (cosseno int8 > 0), desempate por posição
        let mut dense: Vec<(usize, f32)> = self
            .chunks
            .iter()
            .enumerate()
            .map(|(i, c)| (i, cosine_int8(&q, &c.q)))
            .filter(|(_, s)| *s > 0.0)
            .collect();
        dense.sort_by(|a, b| {
            b.1.partial_cmp(&a.1)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then(a.0.cmp(&b.0))
        });

        // canal lexical exato (BM25 sobre header+text, como no f32)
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
        let bm25 = crate::Bm25Stats::fit(&refs);
        let lexical: Vec<(usize, f32)> = bm25
            .rank(text)
            .into_iter()
            .filter(|(_, s)| *s > 0.0)
            .collect();

        let refs: Vec<crate::ChunkRef> = self.chunks.iter().map(crate::ChunkRef::Int8).collect();
        Ok(fuse_rrf(&refs, dense, lexical, rrf_k, k))
    }
}

/// Fusão RRF compartilhada (mesma fórmula do `RagIndex::query_hybrid`):
/// score(d) = Σ 1/(rrf_k + rank_i(d)); evidência zero nos DOIS sinais não
/// entra; determinístico por desempate de id.
pub(crate) fn fuse_rrf(
    chunks: &[crate::ChunkRef<'_>],
    dense: Vec<(usize, f32)>,
    lexical: Vec<(usize, f32)>,
    rrf_k: usize,
    k: usize,
) -> Vec<crate::Scored> {
    let n = chunks.len();
    let mut dense_rank: Vec<Option<usize>> = vec![None; n];
    let mut dense_score: Vec<f32> = vec![0.0; n];
    let mut lex_rank: Vec<Option<usize>> = vec![None; n];
    let mut lex_score: Vec<f32> = vec![0.0; n];
    for (r, (idx, s)) in dense.into_iter().enumerate() {
        dense_rank[idx] = Some(r + 1);
        dense_score[idx] = s;
    }
    for (r, (idx, s)) in lexical.into_iter().enumerate() {
        lex_rank[idx] = Some(r + 1);
        lex_score[idx] = s;
    }
    let mut scored: Vec<crate::Scored> = chunks
        .iter()
        .enumerate()
        .filter(|(i, _)| dense_rank[*i].is_some() || lex_rank[*i].is_some())
        .map(|(i, c)| {
            let mut rrf = 0.0f64;
            if let Some(r) = dense_rank[i] {
                rrf += 1.0 / (rrf_k as f64 + r as f64);
            }
            if let Some(r) = lex_rank[i] {
                rrf += 1.0 / (rrf_k as f64 + r as f64);
            }
            crate::Scored {
                id: c.id().to_string(),
                path: c.path().to_string(),
                heading: c.heading().to_string(),
                score: rrf as f32,
                dense: dense_score[i],
                lexical: lex_score[i],
                rerank: 0.0,
                snippet: crate::snippet(c.text(), 140),
            }
        })
        .collect();
    scored.sort_by(|a, b| {
        b.score
            .partial_cmp(&a.score)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then(a.id.cmp(&b.id))
    });
    scored.truncate(k.max(1));
    scored
}
