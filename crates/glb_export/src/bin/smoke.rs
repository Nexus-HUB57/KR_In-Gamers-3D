//! Smoke test end-to-end do pipeline Forge3D:
//! DAG -> .glb -> decode -> cadeia LOD -> otimização GPU -> determinismo.
//!
//! Uso: `cargo run -p glb_export --bin smoke -- [--out examples]`
//! Falha com exit code != 0 em qualquer violação de contrato.

use dag_core::{DagEvaluator, DagNode, MeshSoA, NodeOp};
use glb_export::{
    decode_glb, decode_glb_multi, encode_glb, encode_glb_multi, grid_mesh, lod_chain,
    optimize_for_gpu, DEFAULT_LOD_RATIOS,
};
use std::path::PathBuf;
use std::process::exit;

fn check(cond: bool, label: &str, detail: impl std::fmt::Display) {
    if cond {
        println!("SMOKE {label} PASS {detail}");
    } else {
        eprintln!("SMOKE {label} FAIL {detail}");
        exit(1);
    }
}

/// Multiconjunto de triângulos canônico (para comparar geometria antes/depois
/// de reordenações): vértices ordenados dentro do triângulo, triângulos
/// ordenados no total — comparável com `==`.
fn triangle_multiset(mesh: &MeshSoA) -> Vec<[[f32; 3]; 3]> {
    fn cmp_f32(a: f32, b: f32) -> std::cmp::Ordering {
        a.partial_cmp(&b).unwrap_or(std::cmp::Ordering::Equal)
    }
    fn cmp_v3(a: &[f32; 3], b: &[f32; 3]) -> std::cmp::Ordering {
        for k in 0..3 {
            let o = cmp_f32(a[k], b[k]);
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
        pts.sort_by(|x, y| cmp_v3(x, y)); // ordena dentro do triângulo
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

fn build_preview_mesh() -> MeshSoA {
    let mut dag = DagEvaluator::new();
    dag.insert(DagNode {
        id: 1,
        op: NodeOp::PrimitiveCube {
            scale: [1.4, 1.4, 1.4],
        },
        inputs: vec![],
    });
    dag.insert(DagNode {
        id: 2,
        op: NodeOp::Translate {
            offset: [0.0, -0.7, 0.0],
        },
        inputs: vec![1],
    });
    let mut mesh = dag.eval(2).expect("falha ao avaliar DAG");
    for (i, uv) in mesh.uvs.iter_mut().enumerate() {
        *uv = [(i % 2) as f32, ((i / 2) % 2) as f32];
    }
    mesh
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let mut out_dir = PathBuf::from("examples");
    if let Some(pos) = args.iter().position(|a| a == "--out") {
        if let Some(v) = args.get(pos + 1) {
            out_dir = PathBuf::from(v);
        }
    }
    std::fs::create_dir_all(&out_dir).expect("criar diretório de saída");

    // 1) DAG -> GLB -> decode -> igualdade bit a bit
    let mesh = build_preview_mesh();
    let glb = encode_glb(&mesh, "SM_PreviewCube").expect("encode falhou");
    std::fs::write(out_dir.join("SM_PreviewCube.glb"), &glb).expect("escrever .glb");
    let (doc, decoded) = decode_glb(&glb).expect("decode falhou");
    check(doc["asset"]["version"] == "2.0", "gltf_version", "2.0");
    check(doc["nodes"][0]["name"] == "SM_PreviewCube", "node_name", "SM_PreviewCube");
    check(decoded == mesh, "roundtrip_single", format!("{} bytes", glb.len()));

    // 2) Cadeia LOD determinística
    let grid = grid_mesh(24);
    let lods = lod_chain(&grid, "SM_Grid", DEFAULT_LOD_RATIOS, 24).expect("lod_chain");
    check(lods[0].mesh.tri_count() == grid.tri_count(), "lod0_intact", format!("{} tris", grid.tri_count()));
    let mut monotonic = true;
    for w in lods.windows(2) {
        if w[1].mesh.tri_count() > w[0].mesh.tri_count() {
            monotonic = false;
        }
    }
    check(monotonic, "lod_monotonic", format!("{:?}", lods.iter().map(|l| l.mesh.tri_count()).collect::<Vec<_>>()));
    check(lods[3].mesh.tri_count() < lods[0].mesh.tri_count() / 2, "lod3_agressivo", "LOD3 < LOD0/2");

    // 3) Multi-LOD em um único .glb + decode
    let entries: Vec<(&str, &MeshSoA)> =
        lods.iter().map(|l| (l.name.as_str(), &l.mesh)).collect();
    let glb_multi = encode_glb_multi(&entries).expect("encode multi falhou");
    std::fs::write(out_dir.join("SM_Grid_LODs.glb"), &glb_multi).expect("escrever multi .glb");
    let (doc2, meshes) = decode_glb_multi(&glb_multi).expect("decode multi falhou");
    check(meshes.len() == DEFAULT_LOD_RATIOS.len(), "multi_count", format!("{} meshes", meshes.len()));
    check(
        meshes.iter().enumerate().all(|(i, (n, _))| n == &format!("SM_Grid_LOD{i}")),
        "multi_names",
        "SM_Grid_LOD0..LOD3",
    );
    check(doc2["asset"]["generator"] == "forge3d-glb-export", "generator", "forge3d-glb-export");

    // 4) Otimização GPU preserva geometria (multiconjunto de triângulos)
    let optimized = optimize_for_gpu(&grid);
    check(
        optimized.tri_count() == grid.tri_count(),
        "opt_tris",
        format!("{} tris", optimized.tri_count()),
    );
    check(
        optimized.positions.len() <= grid.positions.len(),
        "opt_verts",
        format!("{} de {} verts", optimized.positions.len(), grid.positions.len()),
    );
    check(
        triangle_multiset(&optimized) == triangle_multiset(&grid),
        "opt_geometry",
        "multiconjunto de triângulos idêntico",
    );

    // 5) Determinismo de serialização (ordem de inserção invertida)
    let mut a = DagEvaluator::new();
    a.insert(DagNode { id: 2, op: NodeOp::Translate { offset: [1.0, 2.0, -0.5] }, inputs: vec![1] });
    a.insert(DagNode { id: 1, op: NodeOp::PrimitiveCube { scale: [2.0, 3.0, 4.0] }, inputs: vec![] });
    let mut b = DagEvaluator::new();
    b.insert(DagNode { id: 1, op: NodeOp::PrimitiveCube { scale: [2.0, 3.0, 4.0] }, inputs: vec![] });
    b.insert(DagNode { id: 2, op: NodeOp::Translate { offset: [1.0, 2.0, -0.5] }, inputs: vec![1] });
    let ja = a.to_deterministic_json().unwrap();
    let jb = b.to_deterministic_json().unwrap();
    check(ja == jb, "json_determinism", "bytes idênticos");

    println!("SMOKE ALL PASS (12 checks)");
}
