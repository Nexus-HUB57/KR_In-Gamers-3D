//! Consulta o índice RAG a partir do `rag_index.json`.
//!
//! Modos (prescrição `apps/zforge_node/knowledge/rag-retrieval-optimization.md`,
//! nesta ordem de adoção):
//! - `hybrid` (default) — cosseno + BM25 fundidos por RRF (k=60).
//! - `dense` — ranking denso puro (comportamento anterior).
//! - `rerank` — W1: recupera amplo (top-50 híbrido) e rerankeia com
//!   cross-encoder REAL (bge-reranker-v2-m3) via Provider HTTP
//!   (`--rerank-url`, API `/rerank` do TEI). Sem URL, cai para o
//!   `NoopReranker` (ordem de entrada preservada — pipeline determinística
//!   e auditável offline).
//! - `auto` — híbrido com gate de escala (Fase 3): varredura exata abaixo
//!   de ~50k vetores, HNSW acima (`RagIndex::query_hybrid_scaled`).
//!
//! Uso: `cargo run -p rag_kernel --bin query -- "ORM metallic roughness"`
//!      `cargo run -p rag_kernel --bin query -- --mode dense --k 5 "..."`
//!      `cargo run -p rag_kernel --bin query -- --mode rerank --rerank-url http://127.0.0.1:8080 "..."`
//!      `cargo run -p rag_kernel --bin query -- --mode auto "..."`

use rag_kernel::{
    HashingEmbedder, HttpReranker, NoopReranker, RagIndex, RerankProvider, RERANK_MODEL, RRF_K,
    SearchMode,
};
use std::path::PathBuf;
use std::process::exit;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let mut index_path = PathBuf::from("rag_index.json");
    let mut k = 5usize;
    let mut mode = "hybrid".to_string();
    let mut rrf_k = RRF_K;
    let mut rerank_url: Option<String> = None;
    let mut rerank_timeout = 2000u64;
    let mut positional: Vec<String> = Vec::new();
    let mut iter = args.iter();
    while let Some(a) = iter.next() {
        match a.as_str() {
            "--index" => {
                index_path = iter
                    .next()
                    .cloned()
                    .map(PathBuf::from)
                    .unwrap_or_else(|| "rag_index.json".into());
            }
            "--k" => k = iter.next().and_then(|v| v.parse().ok()).unwrap_or(5),
            "--mode" => mode = iter.next().cloned().unwrap_or_else(|| "hybrid".into()),
            "--rrf-k" => rrf_k = iter.next().and_then(|v| v.parse().ok()).unwrap_or(RRF_K),
            "--rerank-url" => rerank_url = iter.next().cloned(),
            "--rerank-timeout" => {
                rerank_timeout = iter.next().and_then(|v| v.parse().ok()).unwrap_or(2000);
            }
            s if s.starts_with("--") => {}
            s => positional.push(s.to_string()),
        }
    }
    if !matches!(mode.as_str(), "hybrid" | "dense" | "rerank" | "auto") {
        eprintln!("RAG_QUERY FAIL --mode precisa ser 'hybrid', 'dense', 'rerank' ou 'auto' (recebido '{mode}')");
        exit(2);
    }
    let query = positional.join(" ");
    if query.trim().is_empty() {
        eprintln!(
            "uso: rag-query [--index rag_index.json] [--k N] [--mode hybrid|dense|rerank|auto] \
             [--rrf-k K] [--rerank-url http://host:porta] [--rerank-timeout MS] \"consulta\""
        );
        exit(2);
    }

    let index = match RagIndex::load(&index_path) {
        Ok(i) => i,
        Err(e) => {
            eprintln!("RAG_QUERY FAIL {e} — rode antes: cargo run -p rag_kernel --bin index");
            exit(1);
        }
    };
    let embedder = HashingEmbedder::default();

    // W1: com --rerank-url o cross-encoder REAL (bge-reranker via TEI) entra;
    // sem URL, o NoopReranker preserva a ordem híbrida (fallback auditável).
    let reranker: Box<dyn RerankProvider> = match &rerank_url {
        Some(url) => Box::new(HttpReranker::new(url.as_str(), RERANK_MODEL).with_timeout_ms(rerank_timeout)),
        None => Box::new(NoopReranker),
    };

    let result = match mode.as_str() {
        "dense" => index.query(&embedder, &query, k).map(|h| (h, None)),
        "hybrid" => index
            .query_hybrid(&embedder, &query, k, rrf_k)
            .map(|h| (h, None)),
        "rerank" => index
            .query_rerank(&embedder, reranker.as_ref(), &query, k)
            .map(|h| (h, Some(reranker.model().to_string()))),
        _ => index
            .query_hybrid_scaled(&embedder, &query, k, rrf_k)
            .map(|h| (h, None)),
    };
    let (hits, rerank_model) = match result {
        Ok(r) => r,
        Err(e) => {
            eprintln!("RAG_QUERY FAIL {e}");
            exit(1);
        }
    };
    let mode_label = match mode.as_str() {
        "auto" => match index.search_mode() {
            SearchMode::BruteForce => "auto (bruteforce — exato, recall 100%)",
            SearchMode::Hnsw => "auto (hnsw — ANN >50k)",
        },
        m => m,
    };
    let model_tag = rerank_model
        .as_ref()
        .map(|m| format!(" rerank-model={m}"))
        .unwrap_or_default();
    println!(
        "RAG_QUERY \"{query}\" mode={mode_label} top={}{}",
        hits.len(),
        model_tag
    );
    for (rank, h) in hits.iter().enumerate() {
        if mode == "dense" {
            println!(
                "RAG_HIT #{} [{:.4}] {} — {} :: {}",
                rank + 1,
                h.score,
                h.path,
                h.heading,
                h.snippet
            );
        } else {
            println!(
                "RAG_HIT #{} [{:.4}] {} — {} :: {} (dense {:.4}, bm25 {:.4})",
                rank + 1,
                h.score,
                h.path,
                h.heading,
                h.snippet,
                h.dense,
                h.lexical
            );
        }
    }
}
