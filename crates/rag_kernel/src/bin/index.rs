//! Indexa a documentação técnica (blueprint, hardwriten, knowledge) em
//! `rag_index.json` determinístico.
//!
//! Uso: `cargo run -p rag_kernel --bin index -- [--out rag_index.json] [dirs...]`

use rag_kernel::{HashingEmbedder, RagIndex};
use std::path::PathBuf;
use std::process::exit;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let mut out = PathBuf::from("rag_index.json");
    let mut roots: Vec<PathBuf> = Vec::new();
    let mut skip_next = false;
    for a in &args {
        if skip_next {
            skip_next = false;
            continue;
        }
        match a.as_str() {
            "--out" => {
                out = PathBuf::from(args.get(args.iter().position(|x| x == a).unwrap() + 1)
                    .cloned()
                    .unwrap_or_else(|| "rag_index.json".into()));
                skip_next = true;
            }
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
}
