//! Indexa a documentação técnica (blueprint, hardwriten, knowledge) em
//! `rag_index.json` determinístico (camada f32) — e, opcionalmente, na
//! camada W2 int8 (`--int8`), a store on-device 4× menor com perda
//! desprezível (semântica sqlite-vec, ver `rag_kernel::quant`).
//!
//! Uso: `cargo run -p rag_kernel --bin index -- [--out rag_index.json]
//! [--int8 rag_index.int8.json] [dirs...]`

use rag_kernel::{HashingEmbedder, QuantizedIndex, RagIndex};
use std::path::PathBuf;
use std::process::exit;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let mut out = PathBuf::from("rag_index.json");
    let mut int8_out: Option<PathBuf> = None;
    let mut roots: Vec<PathBuf> = Vec::new();
    let mut iter = args.iter();
    while let Some(a) = iter.next() {
        match a.as_str() {
            "--out" => {
                out = iter
                    .next()
                    .cloned()
                    .map(PathBuf::from)
                    .unwrap_or_else(|| "rag_index.json".into());
            }
            "--int8" => int8_out = iter.next().cloned().map(PathBuf::from),
            s if s.starts_with("--") => {}
            s => roots.push(PathBuf::from(s)),
        }
    }
    if roots.is_empty() {
        roots = vec![
            PathBuf::from("blueprint"),
            PathBuf::from("hardwriten"),
            PathBuf::from("shaders"),
            PathBuf::from("crates"),
            PathBuf::from("README.md"),
            PathBuf::from("apps/zforge_node/knowledge"),
        ];
    }

    let embedder = HashingEmbedder::default();
    let t = std::time::Instant::now();
    let index = match RagIndex::build(&roots, &embedder) {
        Ok(i) => i,
        Err(e) => {
            eprintln!("RAG_INDEX FAIL {e}");
            exit(1);
        }
    };
    let files: usize = index
        .chunks
        .iter()
        .map(|c| c.path.as_str())
        .collect::<std::collections::BTreeSet<_>>()
        .len();
    if let Err(e) = index.save(&out) {
        eprintln!("RAG_INDEX FAIL {e}");
        exit(1);
    }
    println!(
        "RAG_INDEX PASS chunks={} files={} dim={} -> {} ({:.0}ms)",
        index.chunks.len(),
        files,
        index.dim,
        out.display(),
        t.elapsed().as_secs_f64() * 1e3
    );

    // W2: camada int8 determinística (mesmos chunks, vetores {scale, q}).
    if let Some(p) = &int8_out {
        let quant = QuantizedIndex::from_rag_index(&index);
        if let Err(e) = quant.save(p) {
            eprintln!("RAG_INDEX FAIL (int8) {e}");
            exit(1);
        }
        let f32_bytes = std::fs::metadata(&out).map(|m| m.len()).unwrap_or(0);
        let i8_bytes = std::fs::metadata(p).map(|m| m.len()).unwrap_or(0);
        let ratio = if f32_bytes > 0 {
            i8_bytes as f64 / f32_bytes as f64 * 100.0
        } else {
            100.0
        };
        println!(
            "RAG_INDEX PASS (W2 int8) chunks={} -> {} ({:.1}% do f32)",
            quant.chunks.len(),
            p.display(),
            ratio
        );
    }
}
