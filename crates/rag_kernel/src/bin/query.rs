//! Consulta o índice RAG (cosseno top-k) a partir do `rag_index.json`.
//!
//! Uso: `cargo run -p rag_kernel --bin query -- "ORM metallic roughness"`

use rag_kernel::{HashingEmbedder, RagIndex};
use std::path::PathBuf;
use std::process::exit;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let mut index_path = PathBuf::from("rag_index.json");
    let mut k = 5usize;
    let mut positional: Vec<String> = Vec::new();
    let mut skip_next = false;
    for a in &args {
        if skip_next {
            skip_next = false;
            continue;
        }
        match a.as_str() {
            "--index" => {
                index_path = PathBuf::from(
                    args.get(args.iter().position(|x| x == a).unwrap() + 1)
                        .cloned()
                        .unwrap_or_else(|| "rag_index.json".into()),
                );
                skip_next = true;
            }
            "--k" => {
                k = args
                    .get(args.iter().position(|x| x == a).unwrap() + 1)
                    .and_then(|v| v.parse().ok())
                    .unwrap_or(5);
                skip_next = true;
            }
            s if s.starts_with("--") => {}
            s => positional.push(s.to_string()),
        }
    }
    let query = positional.join(" ");
    if query.trim().is_empty() {
        eprintln!("uso: rag-query [--index rag_index.json] [--k N] \"consulta\"");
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
    let hits = match index.query(&embedder, &query, k) {
        Ok(h) => h,
        Err(e) => {
            eprintln!("RAG_QUERY FAIL {e}");
            exit(1);
        }
    };
    println!("RAG_QUERY \"{query}\" top={}", hits.len());
    for (rank, h) in hits.iter().enumerate() {
        println!(
            "RAG_HIT #{} [{:.4}] {} — {} :: {}",
            rank + 1,
            h.score,
            h.path,
            h.heading,
            h.snippet
        );
    }
}
