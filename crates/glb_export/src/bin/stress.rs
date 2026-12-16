//! Stress test end-to-end do núcleo Forge3D.
//!
//! Mede e valida sob carga:
//! - S1: cadeia DAG profunda (2 501 nós) — avaliação fria
//! - S2: eficácia do cache por hash (avaliação quente)
//! - S3: malha grande (~100k vértices / ~200k triângulos) encode+decode GLB
//! - S4: cadeia LOD + otimização GPU por nível
//! - S5: determinismo de serialização sob reconstrução invertida
//!
//! Uso: `cargo run --release -p glb_export --bin stress -- [--out reports/stress_report.json]`
//! Escreve relatório JSON determinístico e falha (exit != 0) em qualquer
//! violação de contrato.

use dag_core::{DagEvaluator, DagNode, NodeOp};
use glb_export::{
    decode_glb, encode_glb, fnv1a, grid_mesh, lod_chain, optimize_for_gpu,
    DEFAULT_LOD_RATIOS,
};
use serde_json::json;
use std::path::PathBuf;
use std::process::exit;
use std::time::Instant;

fn fail(section: &str, msg: &str) -> ! {
    eprintln!("STRESS {section} FAIL {msg}");
    exit(1);
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let mut out = PathBuf::from("reports/stress_report.json");
    if let Some(pos) = args.iter().position(|a| a == "--out") {
        if let Some(v) = args.get(pos + 1) {
            out = PathBuf::from(v);
        }
    }
    if let Some(parent) = out.parent() {
        std::fs::create_dir_all(parent).expect("criar reports/");
    }

    let profile = if cfg!(debug_assertions) { "debug" } else { "release" };
    let mut report = json!({ "tool": "forge3d-stress", "profile": profile });

    // ---------------- S1: cadeia profunda de 2 501 nós ----------------
    let chain_nodes: u64 = 2_500;
    let t = Instant::now();
    let mut dag = DagEvaluator::new();
    dag.insert(DagNode {
        id: 0,
        op: NodeOp::PrimitiveCube {
            scale: [1.0, 1.0, 1.0],
        },
        inputs: vec![],
    });
    for i in 1..=chain_nodes {
        dag.insert(DagNode {
            id: i,
            op: NodeOp::Translate {
                offset: [0.001, 0.0, 0.0],
            },
            inputs: vec![i - 1],
        });
    }
    let build_ms = t.elapsed().as_secs_f64() * 1e3;

    let t = Instant::now();
    let leaf = dag.eval(chain_nodes).unwrap_or_else(|e| fail("s1_wide_dag", &e));
    let cold_ms = t.elapsed().as_secs_f64() * 1e3;
    if leaf.positions.len() != 8 {
        fail("s1_wide_dag", "malha do leaf deveria ter 8 vértices");
    }
    // Pivô na base: 1º vértice do cubo é -0.5 em X + 2500 deslocamentos de
    // 0.001 (tolerância cobre o acúmulo de 2500 somas em f32).
    let expected_x = -0.5 + 0.001 * chain_nodes as f32;
    if (leaf.positions[0][0] - expected_x).abs() > 5e-3 {
        fail(
            "s1_wide_dag",
            format!(
                "translação acumulada divergente: esperado {expected_x:.4}, obtido {:.4}",
                leaf.positions[0][0]
            )
            .as_str(),
        );
    }
    println!("STRESS s1_wide_dag PASS {} nós, cold={:.1}ms (build {:.0}ms)", chain_nodes + 1, cold_ms, build_ms);
    report["s1_wide_dag"] = json!({ "nodes": chain_nodes + 1, "cold_ms": cold_ms, "build_ms": build_ms });

    // ---------------- S2: cache hit ----------------
    let t = Instant::now();
    let _ = dag.eval(chain_nodes).expect("segunda avaliação");
    let hot_ms = t.elapsed().as_secs_f64() * 1e3;
    let speedup = if hot_ms > 0.0 { cold_ms / hot_ms } else { f64::INFINITY };
    if cold_ms > 5.0 && hot_ms > cold_ms * 0.5 {
        fail("s2_cache_hit", format!("cache ineficaz: cold={cold_ms:.2} hot={hot_ms:.2}").as_str());
    }
    println!("STRESS s2_cache_hit PASS cold={:.2}ms hot={:.3}ms speedup={:.0}x", cold_ms, hot_ms, speedup);
    report["s2_cache_hit"] = json!({ "cold_ms": cold_ms, "hot_ms": hot_ms, "speedup_x": speedup });

    // ---------------- S3: malha grande ----------------
    let n = 316usize;
    let grid = grid_mesh(n); // 99 856 verts, 199 712 tris
    let t = Instant::now();
    let glb = encode_glb(&grid, "SM_GridStress").expect("encode grande");
    let encode_ms = t.elapsed().as_secs_f64() * 1e3;

    let t = Instant::now();
    let (_, decoded) = decode_glb(&glb).expect("decode grande");
    let decode_ms = t.elapsed().as_secs_f64() * 1e3;

    if decoded != grid {
        fail("s3_big_mesh", "round-trip divergente");
    }
    let pos_bytes: Vec<u8> = grid
        .positions
        .iter()
        .flat_map(|p| p.iter().flat_map(|c| c.to_le_bytes()))
        .collect();
    let checksum = fnv1a(&pos_bytes);
    let mbps = glb.len() as f64 / 1e6 / ((encode_ms + decode_ms) / 1e3).max(1e-9);
    println!(
        "STRESS s3_big_mesh PASS {} verts, {} tris, {} bytes, encode={:.0}ms decode={:.0}ms ({:.1} MB/s)",
        grid.positions.len(),
        grid.tri_count(),
        glb.len(),
        encode_ms,
        decode_ms,
        mbps
    );
    report["s3_big_mesh"] = json!({
        "verts": grid.positions.len(),
        "tris": grid.tri_count(),
        "glb_bytes": glb.len(),
        "encode_ms": encode_ms,
        "decode_ms": decode_ms,
        "throughput_mb_s": mbps,
        "positions_fnv1a": format!("{checksum:#018x}"),
    });

    // ---------------- S4: LODs + otimização GPU ----------------
    let t = Instant::now();
    let lods = lod_chain(&grid, "SM_GridStress", DEFAULT_LOD_RATIOS, 24).expect("lods");
    let lod_ms = t.elapsed().as_secs_f64() * 1e3;
    let mut levels_json = Vec::new();
    let mut prev_tris = usize::MAX;
    for l in &lods {
        let t = Instant::now();
        let opt = optimize_for_gpu(&l.mesh);
        let opt_ms = t.elapsed().as_secs_f64() * 1e3;
        if opt.tri_count() != l.mesh.tri_count() {
            fail("s4_lods", "otimização alterou contagem de triângulos");
        }
        if l.mesh.tri_count() == 0 || l.mesh.tri_count() > prev_tris {
            fail("s4_lods", "cadeia LOD não é monotônica");
        }
        prev_tris = l.mesh.tri_count();
        levels_json.push(json!({
            "name": l.name,
            "ratio": l.ratio,
            "tris": l.mesh.tri_count(),
            "verts": l.mesh.positions.len(),
            "optimize_ms": opt_ms,
        }));
        println!("STRESS s4_lods[{}] PASS {} tris (opt {:.1}ms)", l.name, l.mesh.tri_count(), opt_ms);
    }
    report["s4_lods"] = json!({ "lod_ms": lod_ms, "levels": levels_json });

    // ---------------- S5: determinismo sob reconstrução ----------------
    let t = Instant::now();
    let mut a = DagEvaluator::new();
    for id in 0..=chain_nodes {
        let node = if id == 0 {
            DagNode { id, op: NodeOp::PrimitiveCube { scale: [2.0, 1.0, 0.5] }, inputs: vec![] }
        } else {
            DagNode { id, op: NodeOp::Translate { offset: [0.002, 0.001, 0.0] }, inputs: vec![id - 1] }
        };
        a.insert(node);
    }
    let mut b = DagEvaluator::new();
    for id in (0..=chain_nodes).rev() {
        let node = if id == 0 {
            DagNode { id, op: NodeOp::PrimitiveCube { scale: [2.0, 1.0, 0.5] }, inputs: vec![] }
        } else {
            DagNode { id, op: NodeOp::Translate { offset: [0.002, 0.001, 0.0] }, inputs: vec![id - 1] }
        };
        b.insert(node);
    }
    let ja = a.to_deterministic_json().unwrap();
    let jb = b.to_deterministic_json().unwrap();
    let det_ms = t.elapsed().as_secs_f64() * 1e3;
    if ja != jb || ja.len() < 100_000 {
        fail("s5_determinism", "snapshots divergem entre ordens de inserção");
    }
    println!("STRESS s5_determinism PASS {} bytes JSON idênticos ({:.0}ms)", ja.len(), det_ms);
    report["s5_determinism"] = json!({ "json_bytes": ja.len(), "ms": det_ms });

    // ---------------- Consolidação ----------------
    let nodes_total: usize = report["s1_wide_dag"]["nodes"].as_u64().unwrap_or(0) as usize;
    report["summary"] = json!({
        "mesh_verts": grid.positions.len(),
        "mesh_tris": grid.tri_count(),
        "dag_nodes": nodes_total,
        "all_sections_pass": true,
    });

    std::fs::write(&out, serde_json::to_vec_pretty(&report).unwrap()).expect("escrever relatório");
    println!("STRESS ALL PASS -> {}", out.display());
}
