//! Testes do núcleo RAG: determinismo de embeddings, contrato do adapter
//! neural, construção de índice com ranking relevante e round-trip de bytes.

use rag_kernel::{HashingEmbedder, HttpNeuralEmbedder, EmbeddingProvider, RagIndex};
use std::path::PathBuf;

#[test]
fn hashing_embedder_deterministico_e_normalizado() {
    let e = HashingEmbedder::default();
    let a = e.embed_batch(&["Ambient Occlusion Roughness Metallic ORM"]).unwrap();
    let b = e.embed_batch(&["Ambient Occlusion Roughness Metallic ORM"]).unwrap();
    assert_eq!(a, b, "mesma entrada -> mesmos bytes");
    assert_eq!(a[0].len(), rag_kernel::EMBED_DIM);
    let norm: f32 = a[0].iter().map(|x| x * x).sum::<f32>().sqrt();
    assert!((norm - 1.0).abs() < 1e-4, "L2 ≈ 1, obtido {norm}");
}

#[test]
fn neural_adapter_reporta_contrato_nao_habilitado() {
    let n = HttpNeuralEmbedder {
        endpoint: "https://embed.local/v1".into(),
        model: "bge-micro-v2".into(),
    };
    let err = n.embed_batch(&["x"]).unwrap_err();
    assert!(err.contains("adapter neural"), "erro: {err}");
    assert!(err.contains("blueprint/05"), "deve apontar o blueprint: {err}");
}

#[test]
fn indice_ranqueia_relevante_top1() {
    let dir = std::env::temp_dir().join(format!("ragtest-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(
        dir.join("orm.md"),
        "# Empacotamento ORM\n\nR=G AO, G=roughness, B=metallic em textura Non-Color. ORM packing reduz leituras de textura em GPUs mobile.\n",
    )
    .unwrap();
    std::fs::write(
        dir.join("dag.md"),
        "# Grafo procedural\n\nUndo e redo por comando reversível com before e after exatos, serialização JSON determinística amigável a Git.\n",
    )
    .unwrap();

    let embedder = HashingEmbedder::default();
    let index = RagIndex::build(&[dir.clone()], &embedder).unwrap();
    assert!(index.chunks.len() >= 2);
    assert_eq!(index.dim, rag_kernel::EMBED_DIM);

    let hits = index.query(&embedder, "empacotamento ORM metallic roughness", 2).unwrap();
    assert!(!hits.is_empty());
    assert!(
        hits[0].path.contains("orm.md"),
        "top-1 deveria ser o doc de ORM: {hits:?}"
    );

    // Round-trip de bytes: salvar, carregar, salvar de novo -> idêntico.
    let p1 = dir.join("idx1.json");
    let p2 = dir.join("idx2.json");
    index.save(&p1).unwrap();
    let reloaded = RagIndex::load(&p1).unwrap();
    reloaded.save(&p2).unwrap();
    let b1 = std::fs::read(&p1).unwrap();
    let b2 = std::fs::read(&p2).unwrap();
    assert_eq!(b1, b2, "serialização deve ser determinística");

    let _ = std::fs::remove_dir_all(&dir);
}
