//! Testes do núcleo RAG: determinismo de embeddings, contrato do adapter
//! neural, construção de índice com ranking relevante, busca híbrida
//! (BM25 + RRF — Fase B) e round-trip de bytes.

use rag_kernel::{
    Bm25Stats, HashingEmbedder, HttpNeuralEmbedder, EmbeddingProvider, RagIndex, RerankProvider,
};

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

// ---------------------------------------------------------------------------
// Fase B (paridade com o W1) — BM25 + query_hybrid com RRF k=60
// ---------------------------------------------------------------------------

#[test]
fn bm25_deterministico_com_filtro_de_evidencia_zero() {
    let textos = [
        "metallic roughness workflow do gltf",
        "fbm gera texturas procedurais tileáveis",
        "polos e T-junctions em retopologia",
    ];
    let bm = Bm25Stats::fit(&textos);
    let r1: Vec<usize> = bm.rank("gltf metallic").into_iter().map(|(i, _)| i).collect();
    let r2: Vec<usize> = bm.rank("gltf metallic").into_iter().map(|(i, _)| i).collect();
    assert_eq!(r1, r2, "ranking bm25 deve ser determinístico");
    let top = bm.rank("fbm texturas");
    assert_eq!(top[0].0, 1, "doc do fbm deveria ser top-1 lexical");
    assert!(top[0].1 > 0.0, "top-1 lexical deveria ter score > 0");
    // termo fora do corpus: todos os scores 0 (evidência zero)
    assert!(bm.rank("zebra inexistente").iter().all(|(_, s)| *s == 0.0));
}

#[test]
fn hibrido_funde_dense_e_lexical_por_rrf() {
    let dir = std::env::temp_dir().join(format!("raghybrid-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(
        dir.join("orm.md"),
        "# Convenção ORM\n\nR=AO, G=roughness, B=metallic no glTF. Embalagem ORM em textura Non-Color.\n",
    )
    .unwrap();
    std::fs::write(
        dir.join("vago.md"),
        "# Discussões vagas\n\nCor, luz e material em geral sem termos técnicos.\n",
    )
    .unwrap();

    let embedder = HashingEmbedder::default();
    let index = RagIndex::build(&[dir.clone()], &embedder).unwrap();
    assert_eq!(index.schema_version, 2, "schema do índice híbrido");
    assert!(
        index.chunks.iter().all(|c| !c.header.is_empty()),
        "todo chunk deve carregar header contextual"
    );
    assert!(
        index.chunks.iter().any(|c| c.header == "Convenção ORM"),
        "header doc == seção não deve duplicar: {}",
        index.chunks[0].header
    );

    let hits = index
        .query_hybrid(&embedder, "ORM roughness gltf", 2, rag_kernel::RRF_K)
        .unwrap();
    assert!(!hits.is_empty());
    assert!(
        hits[0].path.contains("orm.md"),
        "top-1 híbrido deveria ser o doc de ORM: {hits:?}"
    );
    // evidência dupla: rrf = 2/(k+1) quando o doc é top-1 nos DOIS rankings
    let esperado = 2.0 / (rag_kernel::RRF_K as f64 + 1.0);
    assert!(
        (hits[0].score as f64 - esperado).abs() < 1e-5,
        "rrf do top-1 {} ≠ esperado {esperado}",
        hits[0].score
    );
    assert!(hits[0].dense > 0.0 && hits[0].lexical > 0.0, "dupla evidência");
    // nenhum resultado pode ter rrf 0 (evidência zero filtrada)
    assert!(hits.iter().all(|h| h.score > 0.0));

    // round-trip com schema 2: header sobrevive a save/load
    let p = dir.join("idx.json");
    index.save(&p).unwrap();
    let re = RagIndex::load(&p).unwrap();
    assert_eq!(re.chunks[0].header, index.chunks[0].header);
    assert_eq!(re.schema_version, 2);

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn hibrido_padrao_do_harness_mantem_top1_relevante() {
    // Espelho do gate 8 do harness: consulta lexical-pesada sobre shader_gate
    // deve manter o doc relevante no topo-1 no modo híbrido (default).
    let dir = std::env::temp_dir().join(format!("raghybrid2-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(
        dir.join("shader_gate.md"),
        "# Validador headless WGSL\n\nShader gate valida WGSL com orçamento mobile de bindings e workgroup antes do CI.\n",
    )
    .unwrap();
    std::fs::write(
        dir.join("baker.md"),
        "# Baker de texturas\n\nFBM tileável cozinha albedo, normal por Sobel e ORM para PBR procedural.\n",
    )
    .unwrap();

    let embedder = HashingEmbedder::default();
    let index = RagIndex::build(&[dir.clone()], &embedder).unwrap();
    let hits = index
        .query_hybrid(&embedder, "validador headless WGSL orçamento mobile", 3, rag_kernel::RRF_K)
        .unwrap();
    assert!(!hits.is_empty());
    assert!(
        hits[0].path.contains("shader_gate"),
        "gate 8 do harness no modo híbrido: top-1 deveria ser shader_gate — {hits:?}"
    );

    let _ = std::fs::remove_dir_all(&dir);
}

// ---------------------------------------------------------------------------
// W1 — rerank cross-encoder (plug point RerankProvider, Provider HTTP)
// ---------------------------------------------------------------------------

/// Reranker scriptado p/ testes: prefere candidatos que contêm a agulha
/// (score 1.0), resto 0.0 — ordenação determinística por índice no empate.
struct NeedleReranker {
    needle: &'static str,
}

impl rag_kernel::RerankProvider for NeedleReranker {
    fn model(&self) -> &str {
        "needle-test"
    }
    fn rerank(
        &self,
        _query: &str,
        texts: &[&str],
    ) -> Result<Vec<rag_kernel::RerankScore>, String> {
        Ok(texts
            .iter()
            .enumerate()
            .map(|(i, t)| rag_kernel::RerankScore {
                index: i,
                score: if t.contains(self.needle) { 1.0 } else { 0.0 },
            })
            .collect())
    }
}

#[test]
fn noop_reranker_preserva_ordem_de_entrada() {
    let texts = ["a", "b", "c"];
    let order = rag_kernel::NoopReranker.rerank("q", &texts).unwrap();
    assert_eq!(order.len(), 3);
    // desc por score com desempate por índice ascendente: 0, 1, 2
    let idx: Vec<usize> = order.iter().map(|r| r.index).collect();
    assert_eq!(idx, vec![0, 1, 2]);
    assert!(order[0].score > order[1].score && order[1].score > order[2].score);
}

#[test]
fn validate_and_sort_rerank_rejeita_contrato_quebrado() {
    use rag_kernel::{validate_and_sort_rerank, RerankScore};
    // faltando índice (permutação incompleta)
    let err = validate_and_sort_rerank(
        vec![
            RerankScore { index: 0, score: 1.0 },
            RerankScore { index: 1, score: 0.5 },
        ],
        3,
    )
    .unwrap_err();
    assert!(err.contains("2 scores para 3"), "{err}");
    // índice duplicado
    let err = validate_and_sort_rerank(
        vec![
            RerankScore { index: 0, score: 1.0 },
            RerankScore { index: 0, score: 0.5 },
        ],
        2,
    )
    .unwrap_err();
    assert!(err.contains("duplicado"), "{err}");
    // índice fora do range
    let err =
        validate_and_sort_rerank(vec![RerankScore { index: 7, score: 1.0 }], 1).unwrap_err();
    assert!(err.contains("índice inválido"), "{err}");
    // válido: empate de score resolve por índice ascendente
    let ok = validate_and_sort_rerank(
        vec![
            RerankScore { index: 1, score: 0.9 },
            RerankScore { index: 0, score: 0.9 },
        ],
        2,
    )
    .unwrap();
    assert_eq!(ok.iter().map(|r| r.index).collect::<Vec<_>>(), vec![0, 1]);
}

#[test]
fn query_rerank_cross_encoder_reordena_os_candidatos() {
    let dir = std::env::temp_dir().join(format!("ragrerank-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(
        dir.join("orm.md"),
        "# Convenção ORM\n\nR=AO, G=roughness, B=metallic no glTF. Embalagem ORM em textura Non-Color.\n",
    )
    .unwrap();
    std::fs::write(
        dir.join("notas.md"),
        "# Notas de reconciliação\n\nNotas soltas da reunião sobre o glTF — pendências de reconciliação de imports.\n",
    )
    .unwrap();

    let embedder = HashingEmbedder::default();
    let index = RagIndex::build(&[dir.clone()], &embedder).unwrap();

    // sanity: sem rerank, o doc técnico de ORM vence o híbrido
    let broad = index
        .query_hybrid(&embedder, "convenção ORM roughness gltf metallic", 5, rag_kernel::RRF_K)
        .unwrap();
    assert!(
        broad[0].path.contains("orm.md"),
        "sanity híbrido: {}",
        broad[0].path
    );
    // o doc de notas tem evidência parcial (termo "gltf") — entra na recuperação ampla
    assert!(
        broad.iter().any(|h| h.path.contains("notas.md")),
        "notas deveria estar no top-50 amplo"
    );

    // com o cross-encoder scriptado (prefere "reconciliação"), notas sobe p/ top-1
    let hits = index
        .query_rerank(
            &embedder,
            &NeedleReranker { needle: "reconciliação" },
            "convenção ORM roughness gltf metallic",
            2,
        )
        .unwrap();
    assert_eq!(hits.len(), 2);
    assert!(
        hits[0].path.contains("notas.md"),
        "cross-encoder deveria promover notas: {:?}",
        hits.iter().map(|h| h.path.clone()).collect::<Vec<_>>()
    );
    assert!(
        (hits[0].rerank - 1.0).abs() < 1e-6,
        "score do rerank = score do provider"
    );
    assert!(
        (hits[0].score - hits[0].rerank).abs() < 1e-6,
        "score principal passa a ser o do cross-encoder"
    );
    assert!(
        hits[0].dense > 0.0 && hits[0].lexical > 0.0,
        "dense/lexical preservados p/ auditoria"
    );

    let _ = std::fs::remove_dir_all(&dir);
}

// ---------------------------------------------------------------------------
// W2 — quantização int8 (camada on-device de store, semântica sqlite-vec)
// ---------------------------------------------------------------------------

#[test]
fn quantize_roundtrip_e_cosseno_int8() {
    use rag_kernel::{cosine_int8, dequantize, quantize};
    let v = [0.5, -0.25, 0.125, -1.0, 0.0, 0.75];
    let qv = quantize(&v);
    assert_eq!(qv.q.len(), v.len());
    // round-trip com tolerância de meio degrau
    let rec = dequantize(&qv);
    for (a, b) in v.iter().zip(rec.iter()) {
        assert!((a - b).abs() <= qv.scale / 2.0 + 1e-6, "{a} vs {b}");
    }
    // determinístico: mesma entrada -> mesmos bytes
    assert_eq!(quantize(&v).q, qv.q);
    // cosseno int8 preserva a ORDENAÇÃO do par (paridade de ranking)
    let qa = quantize(&[0.9, 0.1, 0.0, 0.0]);
    let qb = quantize(&[0.8, 0.2, 0.1, 0.0]);
    let qc = quantize(&[-0.5, 0.0, 0.5, 0.9]);
    let cos_ab = cosine_int8(&qa, &qb);
    let cos_ac = cosine_int8(&qa, &qc);
    assert!(cos_ab > cos_ac, "int8 deve preservar a ordem dos pares");
    assert!(cos_ab > 0.0);
    assert!(cos_ac < 0.5);
}

#[test]
fn quantized_index_parity_com_o_f32() {
    let dir = std::env::temp_dir().join(format!("ragquant-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(
        dir.join("orm.md"),
        "# Convenção ORM\n\nR=AO, G=roughness, B=metallic no glTF. Embalagem ORM em textura Non-Color.\n",
    )
    .unwrap();
    std::fs::write(
        dir.join("vago.md"),
        "# Discussões vagas\n\nCor, luz e material em geral sem termos técnicos.\n",
    )
    .unwrap();

    let embedder = HashingEmbedder::default();
    let f32_index = RagIndex::build(&[dir.clone()], &embedder).unwrap();
    let q_index = rag_kernel::QuantizedIndex::from_rag_index(&f32_index);
    assert_eq!(q_index.schema_version, rag_kernel::QUANT_SCHEMA_VERSION);
    assert_eq!(q_index.chunks.len(), f32_index.chunks.len());
    assert_eq!(q_index.dim, f32_index.dim);

    // ranking denso: mesmo top-1 nas duas camadas
    let top_f32 = f32_index.query(&embedder, "ORM roughness gltf", 1).unwrap();
    let top_i8 = q_index.query(&embedder, "ORM roughness gltf", 1).unwrap();
    assert_eq!(top_f32[0].id, top_i8[0].id, "paridade do top-1 denso");

    // híbrido int8: canal denso int8 + canal lexical EXATO (texto não quantiza)
    let hyb_i8 = q_index
        .query_hybrid(&embedder, "ORM roughness gltf", 2, rag_kernel::RRF_K)
        .unwrap();
    assert!(!hyb_i8.is_empty());
    assert!(
        hyb_i8[0].path.contains("orm.md"),
        "top-1 híbrido int8: {}",
        hyb_i8[0].path
    );
    assert!(hyb_i8[0].dense > 0.0);

    // round-trip de bytes da camada int8
    let p1 = dir.join("q1.json");
    let p2 = dir.join("q2.json");
    q_index.save(&p1).unwrap();
    let re = rag_kernel::QuantizedIndex::load(&p1).unwrap();
    re.save(&p2).unwrap();
    assert_eq!(
        std::fs::read(&p1).unwrap(),
        std::fs::read(&p2).unwrap(),
        "serialização int8 determinística"
    );

    let _ = std::fs::remove_dir_all(&dir);
}

// ---------------------------------------------------------------------------
// Fase 3 — gate de escala (HNSW só >~50k) + HNSW determinístico
// ---------------------------------------------------------------------------

#[test]
fn search_mode_gate_da_prescricao() {
    use rag_kernel::SearchMode;
    assert_eq!(SearchMode::for_scale(0), SearchMode::BruteForce);
    assert_eq!(SearchMode::for_scale(999), SearchMode::BruteForce);
    assert_eq!(
        SearchMode::for_scale(rag_kernel::HNSW_MIN_VECTORS - 1),
        SearchMode::BruteForce
    );
    assert_eq!(
        SearchMode::for_scale(rag_kernel::HNSW_MIN_VECTORS),
        SearchMode::Hnsw
    );
    assert_eq!(SearchMode::for_scale(150_000), SearchMode::Hnsw);
}

#[test]
fn query_hybrid_scaled_delega_para_o_exato_abaixo_de_50k() {
    // Na escala da Forge o gate DEVE devolver exatamente o resultado híbrido
    // (varredura exata, recall 100%) — ANN seria complexidade sem retorno.
    let dir = std::env::temp_dir().join(format!("ragscaled-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(
        dir.join("orm.md"),
        "# Convenção ORM\n\nR=AO, G=roughness, B=metallic no glTF.\n",
    )
    .unwrap();
    let embedder = HashingEmbedder::default();
    let index = RagIndex::build(&[dir.clone()], &embedder).unwrap();
    assert_eq!(
        index.search_mode(),
        rag_kernel::SearchMode::BruteForce,
        "corpus pequeno fica no exato"
    );
    let a = index
        .query_hybrid(&embedder, "ORM roughness gltf", 3, rag_kernel::RRF_K)
        .unwrap();
    let b = index
        .query_hybrid_scaled(&embedder, "ORM roughness gltf", 3, rag_kernel::RRF_K)
        .unwrap();
    assert_eq!(a, b, "abaixo de 50k, scaled == exato");

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn hnsw_deterministico_e_recupera_vizinho_exato() {
    use rag_kernel::{HnswIndex, HnswParams};
    // 512 vetores 8-dim determinísticos (splitmix64 por (i, j))
    let n = 512usize;
    let dim = 8usize;
    let mut ids = Vec::with_capacity(n);
    let mut vecs = Vec::with_capacity(n);
    for i in 0..n {
        ids.push(format!("v{i}"));
        let mut v = Vec::with_capacity(dim);
        for j in 0..dim {
            let mut seed = ((i as u64) << 32) ^ (j as u64);
            seed = seed.wrapping_mul(0x9e37_79b9_7f4a_7c15);
            seed ^= seed >> 29;
            let x = ((seed >> 11) & ((1u64 << 20) - 1)) as f64 / ((1u64 << 20) as f64);
            v.push(((x - 0.5) * 2.0) as f32);
        }
        vecs.push(v);
    }
    let params = HnswParams::default();
    let a = HnswIndex::build(ids.clone(), vecs.clone(), params.clone());
    let b = HnswIndex::build(ids, vecs.clone(), params);
    assert_eq!(a.len(), n);
    assert!(!a.is_empty());
    assert_eq!(
        a.adjacency_snapshot(),
        b.adjacency_snapshot(),
        "mesma árvore de entrada -> mesmo grafo byte-a-byte"
    );

    // consulta igual a um vetor armazenado -> o próprio nó é o top-1
    let q = vecs[100].clone();
    let hits = a.search(&q, 5);
    assert_eq!(hits[0].0, 100, "self-retrieval: {:?}", hits[0]);
    assert!(hits[0].1 < 1e-6, "distância do próprio nó ~0 ({})", hits[0].1);
    assert!(
        hits.windows(2).all(|w| w[0].1 <= w[1].1),
        "distâncias em ordem ascendente"
    );
}
