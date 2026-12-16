//! Testes do kernel DAG: avaliação, undo/redo, cache, determinismo e proteção
//! contra ciclos.

use dag_core::{DagCommand, DagEvaluator, DagNode, MeshSoA, NodeOp};

fn cube(id: u64, scale: [f32; 3]) -> DagNode {
    DagNode {
        id,
        op: NodeOp::PrimitiveCube { scale },
        inputs: vec![],
    }
}

fn translate(id: u64, input: u64, offset: [f32; 3]) -> DagNode {
    DagNode {
        id,
        op: NodeOp::Translate { offset },
        inputs: vec![input],
    }
}

#[test]
fn undo_redo_restaura_malha_exata() {
    let mut dag = DagEvaluator::default();
    dag.insert(translate(2, 1, [1.0, 2.0, -0.5]));
    dag.insert(cube(1, [2.0, 3.0, 4.0]));
    let mesh_initial: MeshSoA = dag.eval(2).unwrap();

    // Edição reversível: altera a escala do nó 1.
    dag.insert(cube(1, [10.0, 10.0, 10.0]));
    assert_ne!(dag.eval(2).unwrap().positions, mesh_initial.positions);

    assert!(dag.undo());
    assert_eq!(dag.eval(2).unwrap().positions, mesh_initial.positions);
    assert!(dag.redo());
    assert_ne!(dag.eval(2).unwrap().positions, mesh_initial.positions);
    assert!(dag.undo());
    assert_eq!(dag.eval(2).unwrap().positions, mesh_initial.positions);
}

#[test]
fn json_deterministico_independe_da_ordem_de_insercao() {
    let mut a = DagEvaluator::default();
    a.insert(translate(2, 1, [1.0, 2.0, -0.5]));
    a.insert(cube(1, [2.0, 3.0, 4.0]));

    let mut b = DagEvaluator::default();
    b.insert(cube(1, [2.0, 3.0, 4.0])); // ordem invertida
    b.insert(translate(2, 1, [1.0, 2.0, -0.5]));

    let ja = a.to_deterministic_json().unwrap();
    let jb = b.to_deterministic_json().unwrap();
    assert_eq!(ja, jb, "bytes do snapshot devem ser idênticos");

    let reloaded = DagEvaluator::from_deterministic_json(&ja).unwrap();
    assert_eq!(reloaded.to_deterministic_json().unwrap(), ja);
    assert_eq!(reloaded.node_count(), 2);
}

#[test]
fn edicao_invalida_cache_incrementalmente() {
    let mut dag = DagEvaluator::default();
    dag.insert(cube(1, [1.0, 1.0, 1.0]));
    dag.insert(translate(2, 1, [0.0, 0.0, 0.0]));
    let m0 = dag.eval(2).unwrap();
    let m0_again = dag.eval(2).unwrap(); // cache hit deve devolver igual
    assert_eq!(m0, m0_again);

    dag.insert(cube(1, [3.0, 3.0, 3.0]));
    let m1 = dag.eval(2).unwrap();
    assert_ne!(m1.positions, m0.positions);
    assert!(dag.undo());
    assert_eq!(dag.eval(2).unwrap().positions, m0.positions);
}

#[test]
fn no_ausente_e_entrada_inexistente() {
    let mut dag = DagEvaluator::default();
    assert!(dag.eval(42).is_err());
    dag.insert(translate(2, 1, [0.0, 0.0, 0.0])); // entrada 1 não existe
    assert!(dag.eval(2).is_err());
}

#[test]
fn ciclo_e_protegido_por_profundidade() {
    let mut dag = DagEvaluator::default();
    dag.insert(DagNode {
        id: 1,
        op: NodeOp::Translate {
            offset: [0.0, 0.0, 0.0],
        },
        inputs: vec![2],
    });
    dag.insert(DagNode {
        id: 2,
        op: NodeOp::Translate {
            offset: [0.0, 0.0, 0.0],
        },
        inputs: vec![1],
    });
    let err = dag.eval(1).unwrap_err();
    assert!(err.contains("profundidade"), "erro: {err}");
}

#[test]
fn cadeia_profunda_limite_de_profundidade() {
    // Cadeias extremas precisam de stack maior que o default de thread de
    // teste (2 MiB): sobe para 64 MiB para provar o limite lógico do grafo.
    std::thread::Builder::new()
        .stack_size(64 * 1024 * 1024)
        .spawn(|| {
            let mut dag = DagEvaluator::default();
            dag.insert(cube(0, [1.0, 1.0, 1.0]));
            for i in 1..=dag_core::MAX_GRAPH_DEPTH as u64 + 2 {
                dag.insert(translate(i, i - 1, [0.1, 0.0, 0.0]));
            }
            let leaf = dag_core::MAX_GRAPH_DEPTH as u64 + 2;
            assert!(dag.eval(leaf).is_err(), "além do limite deve falhar");
            assert!(dag.eval(9_990).is_ok(), "dentro do limite deve avaliar");
        })
        .unwrap()
        .join()
        .unwrap();
}

#[test]
fn remove_e_undo_restauram_no() {
    let mut dag = DagEvaluator::default();
    dag.insert(cube(1, [1.0, 1.0, 1.0]));
    let removed = dag.remove(1).unwrap();
    assert_eq!(removed.id, 1);
    assert!(dag.eval(1).is_err());
    assert!(dag.undo());
    assert!(dag.eval(1).is_ok());
}

#[test]
fn snapshot_rejeita_schema_e_referencias_invalidas() {
    assert!(DagEvaluator::from_deterministic_json(
        r#"{"schema_version": 2, "nodes": {}}"#
    )
    .is_err());

    let bad = serde_json::json!({
        "schema_version": 1,
        "nodes": { "2": { "id": 2, "op": {"Translate": {"offset": [0.0,0.0,0.0]}}, "inputs": [9] } }
    });
    assert!(DagEvaluator::from_deterministic_json(&bad.to_string()).is_err());
}

#[test]
fn comando_upsert_carrega_estado_anterior() {
    let mut dag = DagEvaluator::default();
    dag.insert(cube(1, [1.0, 1.0, 1.0]));
    dag.insert(cube(1, [2.0, 2.0, 2.0]));
    match dag.undo_stack_snapshot().first() {
        Some(DagCommand::UpsertNode { before: None, .. }) => {}
        other => panic!("primeiro comando deve ser criação (before=None): {other:?}"),
    }
    match dag.undo_stack_snapshot().last() {
        Some(DagCommand::UpsertNode { before: Some(prev), .. }) if prev.op == NodeOp::PrimitiveCube { scale: [1.0, 1.0, 1.0] } => {}
        other => panic!("segundo comando deve carregar before exato: {other:?}"),
    }
}
