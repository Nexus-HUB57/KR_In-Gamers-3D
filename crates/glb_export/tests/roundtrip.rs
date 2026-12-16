//! Round-trip bit a bit: DAG (undo/redo) -> JSON determinístico -> .glb
//! (POSITION/NORMAL/TEXCOORD_0/indices) -> decode -> igualdade exata.
//! Valida ainda alinhamento de chunks, cadeia LOD multi e preservação de
//! geometria sob `optimize_for_gpu`.

use dag_core::{DagEvaluator, DagNode, MeshSoA, NodeOp};
use glb_export::{
    decode_glb, decode_glb_multi, encode_glb, encode_glb_multi, grid_mesh, lod_chain,
    optimize_for_gpu, DEFAULT_LOD_RATIOS,
};

fn read_u32_le(bytes: &[u8], offset: usize) -> u32 {
    u32::from_le_bytes(bytes[offset..offset + 4].try_into().unwrap())
}

fn cube_id_dag() -> (DagEvaluator, u64) {
    let mut dag = DagEvaluator::default();
    dag.insert(DagNode {
        id: 2,
        op: NodeOp::Translate {
            offset: [1.0, 2.0, -0.5],
        },
        inputs: vec![1],
    });
    dag.insert(DagNode {
        id: 1,
        op: NodeOp::PrimitiveCube {
            scale: [2.0, 3.0, 4.0],
        },
        inputs: vec![],
    });
    (dag, 2)
}

#[test]
fn dag_undo_redo_json_and_glb_roundtrip_with_normals_and_uvs() {
    let (mut dag, leaf) = cube_id_dag();
    let mut mesh_initial: MeshSoA = dag.eval(leaf).unwrap();
    for (i, uv) in mesh_initial.uvs.iter_mut().enumerate() {
        *uv = [(i % 2) as f32, ((i / 2) % 2) as f32];
    }

    dag.insert(DagNode {
        id: 1,
        op: NodeOp::PrimitiveCube {
            scale: [10.0, 10.0, 10.0],
        },
        inputs: vec![],
    });
    assert_ne!(dag.eval(leaf).unwrap().positions, mesh_initial.positions);
    assert!(dag.undo());
    assert_eq!(dag.eval(leaf).unwrap().positions, mesh_initial.positions);
    assert!(dag.redo());
    assert!(dag.undo());

    let json_a = dag.to_deterministic_json().unwrap();
    let reloaded = DagEvaluator::from_deterministic_json(&json_a).unwrap();
    assert_eq!(json_a, reloaded.to_deterministic_json().unwrap());

    let glb = encode_glb(&mesh_initial, "SM_Crate").unwrap();
    let (doc, decoded) = decode_glb(&glb).unwrap();

    assert_eq!(doc["asset"]["version"], "2.0");
    assert_eq!(doc["nodes"][0]["name"], "SM_Crate");
    assert_eq!(decoded, mesh_initial);
}

#[test]
fn glb_header_e_alinhamento_de_chunks() {
    let (mut dag, leaf) = cube_id_dag();
    let mesh = dag.eval(leaf).unwrap();
    let glb = encode_glb(&mesh, "SM_Align").unwrap();

    assert_eq!(read_u32_le(&glb, 0), 0x4654_6C67, "magic glTF");
    assert_eq!(read_u32_le(&glb, 4), 2, "versão 2");
    assert_eq!(read_u32_le(&glb, 8) as usize, glb.len(), "tamanho total");
    let json_len = read_u32_le(&glb, 12) as usize;
    assert_eq!(json_len % 4, 0, "chunk JSON alinhado a 4");
    assert_eq!(read_u32_le(&glb, 16), 0x4E4F_534A, "tipo JSON");
    let bin_hdr = 20 + json_len;
    let bin_len = read_u32_le(&glb, bin_hdr) as usize;
    assert_eq!(bin_len % 4, 0, "chunk BIN alinhado a 4");
    assert_eq!(read_u32_le(&glb, bin_hdr + 4), 0x004E_4942, "tipo BIN");
    let bin_tail = &glb[bin_hdr + 8 + bin_len - 4..bin_hdr + 8 + bin_len];
    assert!(
        bin_tail.iter().all(|&b| b == 0x00),
        "padding do BIN deve ser 0x00"
    );
}

#[test]
fn multi_lod_glb_roundtrip_e_monotonicidade() {
    let grid = grid_mesh(12);
    let lods = lod_chain(&grid, "SM_Grid", DEFAULT_LOD_RATIOS, 12).unwrap();
    let entries: Vec<(&str, &MeshSoA)> =
        lods.iter().map(|l| (l.name.as_str(), &l.mesh)).collect();
    let glb = encode_glb_multi(&entries).unwrap();
    let (doc, meshes) = decode_glb_multi(&glb).unwrap();

    assert_eq!(meshes.len(), 4);
    assert_eq!(doc["scenes"][0]["nodes"].as_array().unwrap().len(), 4);
    for (i, (name, mesh)) in meshes.iter().enumerate() {
        assert_eq!(name, &format!("SM_Grid_LOD{i}"));
        assert!(mesh.tri_count() > 0);
        assert!(mesh.positions.len() == mesh.normals.len());
    }
    for w in meshes.windows(2) {
        assert!(
            w[1].1.tri_count() <= w[0].1.tri_count(),
            "cadeia LOD deve ser monotônica"
        );
    }
    assert_eq!(meshes[0].1, grid, "LOD0 deve ser a malha base exata");
}

#[test]
fn optimize_for_gpu_preserva_geometria_e_limites() {
    let grid = grid_mesh(16);
    let opt = optimize_for_gpu(&grid);
    assert_eq!(opt.tri_count(), grid.tri_count());
    assert!(opt.positions.len() <= grid.positions.len());
    // todos os índices dentro do intervalo
    assert!(opt
        .indices
        .iter()
        .all(|&i| (i as usize) < opt.positions.len()));
    // multiconjunto de posições por triângulo preservado (ordem irrelevante)
    fn tri_multiset(mesh: &MeshSoA) -> Vec<[[f32; 3]; 3]> {
        fn cmp_v3(a: &[f32; 3], b: &[f32; 3]) -> std::cmp::Ordering {
            for k in 0..3 {
                let o = a[k]
                    .partial_cmp(&b[k])
                    .unwrap_or(std::cmp::Ordering::Equal);
                if o != std::cmp::Ordering::Equal {
                    return o;
                }
            }
            std::cmp::Ordering::Equal
        }
        let mut out = Vec::with_capacity(mesh.tri_count());
        for tri in mesh.indices.chunks_exact(3) {
            let mut pts: [[f32; 3]; 3] = [
                mesh.positions[tri[0] as usize],
                mesh.positions[tri[1] as usize],
                mesh.positions[tri[2] as usize],
            ];
            pts.sort_by(|a, b| cmp_v3(a, b));
            out.push(pts);
        }
        out.sort_by(|a, b| {
            for k in 0..3 {
                let o = cmp_v3(&a[k], &b[k]);
                if o != std::cmp::Ordering::Equal {
                    return o;
                }
            }
            std::cmp::Ordering::Equal
        });
        out
    }
    assert_eq!(tri_multiset(&opt), tri_multiset(&grid), "geometria deve ser idêntica");
}

#[test]
fn erros_de_contrato() {
    let empty = MeshSoA::default();
    assert!(encode_glb(&empty, "X").is_err());
    assert!(decode_glb(&[0u8; 16]).is_err());

    let mut bad = MeshSoA::unit_cube();
    bad.indices.push(999); // índice fora do intervalo
    assert!(encode_glb(&bad, "Bad").is_err());
}

#[test]
fn lod_chain_deterministico() {
    let grid = grid_mesh(20);
    let a = lod_chain(&grid, "SM", DEFAULT_LOD_RATIOS, 20).unwrap();
    let b = lod_chain(&grid, "SM", DEFAULT_LOD_RATIOS, 20).unwrap();
    assert_eq!(a.len(), b.len());
    for (la, lb) in a.iter().zip(b.iter()) {
        assert_eq!(la.name, lb.name);
        assert_eq!(la.mesh.tri_count(), lb.mesh.tri_count());
        assert_eq!(la.mesh.positions, lb.mesh.positions);
        assert_eq!(la.mesh.indices, lb.mesh.indices);
    }
}
