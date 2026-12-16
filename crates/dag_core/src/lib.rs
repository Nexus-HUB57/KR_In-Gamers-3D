//! # dag_core — Kernel geométrico + grafo procedural não destrutivo do Forge3D
//!
//! Camada 1 do blueprint (`blueprint/01-kernel-geometrico.md` e
//! `blueprint/02-grafo-procedural-dag.md`):
//!
//! - **MeshSoA** — layout de memória orientado a dados (Structure of Arrays):
//!   `positions`, `normals` e `uvs` são vetores independentes, prontos para
//!   upload direto a bufferViews glTF separadas (sem intercalar vértices).
//! - **DagEvaluator** — avaliador de nós com cache por hash determinístico
//!   (FNV-1a 64 bits, sem dependências externas). O hash mistura `id` + bytes
//!   da operação + hash das entradas, portanto a invalidação é incremental:
//!   só reavalia o caminho afetado da edição.
//! - **Undo/Redo** — cada edição passa por um `DagCommand` reversível
//!   (`before`/`after` exatos), o que garante stack ilimitado sem snapshots.
//! - **Serialização determinística** — `BTreeMap<u64, DagNode>` (ordem de
//!   chaves garantida) gera sempre os mesmos bytes em qualquer máquina:
//!   diffs limpos em Git e bisect confiável.
//!
//! Constantes públicas `FNV_OFFSET_BASIS`/`FNV_PRIME` são usadas também pelo
//! `glb_export` para checksums de round-trip.

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};

/// Profundidade máxima aceita ao avaliar/recalcular assinaturas.
/// Protege o avaliador contra ciclos malformados (grafo -> deve ser DAG).
pub const MAX_GRAPH_DEPTH: usize = 10_000;

/// Offset basis do FNV-1a 64 bits.
pub const FNV_OFFSET_BASIS: u64 = 0xcbf_29ce4_8422_2325;
/// Primo do FNV-1a 64 bits.
pub const FNV_PRIME: u64 = 0x0000_0100_0000_01b3;

/// Malha em Structure of Arrays — um vetor por atributo por vértice.
///
/// Invariante: `positions`, `normals` e `uvs` têm sempre o mesmo comprimento;
/// `indices` referencia posições nesses vetores.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct MeshSoA {
    pub positions: Vec<[f32; 3]>,
    pub normals: Vec<[f32; 3]>,
    pub uvs: Vec<[f32; 2]>,
    pub indices: Vec<u32>,
}

impl MeshSoA {
    /// Cubo unitário com pivô **na base** (convenção de asset do pipeline:
    /// `Object -> Set Origin -> Origin to 3D Cursor` no chão do objeto),
    /// 1 unidade = 1 metro.
    pub fn unit_cube() -> Self {
        let p = [
            [-0.5, 0.0, 0.5],
            [0.5, 0.0, 0.5],
            [0.5, 1.0, 0.5],
            [-0.5, 1.0, 0.5],
            [-0.5, 0.0, -0.5],
            [0.5, 0.0, -0.5],
            [0.5, 1.0, -0.5],
            [-0.5, 1.0, -0.5],
        ];
        let indices = vec![
            0, 1, 2, 0, 2, 3, // frente (+Z)
            5, 4, 7, 5, 7, 6, // trás (-Z)
            4, 0, 3, 4, 3, 7, // esquerda (-X)
            1, 5, 6, 1, 6, 2, // direita (+X)
            3, 2, 6, 3, 6, 7, // topo (+Y)
            4, 5, 1, 4, 1, 0, // base (Y = 0)
        ];
        Self {
            positions: p.to_vec(),
            normals: vec![[0.0, 1.0, 0.0]; p.len()],
            uvs: vec![[0.0, 0.0]; p.len()],
            indices,
        }
    }

    /// Número de triângulos (lista de índices / 3).
    pub fn tri_count(&self) -> usize {
        self.indices.len() / 3
    }

    /// Caixa envolvente (min, max) ou `None` se vazia.
    pub fn bounds(&self) -> Option<([f32; 3], [f32; 3])> {
        let first = *self.positions.first()?;
        let (mut min_p, mut max_p) = (first, first);
        for p in &self.positions {
            for i in 0..3 {
                min_p[i] = min_p[i].min(p[i]);
                max_p[i] = max_p[i].max(p[i]);
            }
        }
        Some((min_p, max_p))
    }
}

/// Operação executável por um nó do DAG.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum NodeOp {
    /// Primitiva cubo com escala por eixo (metros).
    PrimitiveCube { scale: [f32; 3] },
    /// Translação aplicada à malha da primeira entrada.
    Translate { offset: [f32; 3] },
}

/// Nó do grafo procedural: id estável, operação e entradas (ids).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct DagNode {
    pub id: u64,
    pub op: NodeOp,
    pub inputs: Vec<u64>,
}

/// Comando reversível — a unidade de undo/redo.
///
/// `UpsertNode` guarda o estado `before` exato (`None` = criação, desfazer
/// remove); `RemoveNode` guarda o nó removido para restauração.
#[derive(Clone, Debug, PartialEq)]
pub enum DagCommand {
    UpsertNode {
        id: u64,
        before: Option<DagNode>,
        after: DagNode,
    },
    RemoveNode {
        id: u64,
        removed: DagNode,
    },
}

/// Snapshot serializável — BTreeMap garante ordem estável por chave.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
struct DagSnapshot {
    schema_version: u32,
    nodes: BTreeMap<u64, DagNode>,
}

/// Avaliador do grafo com cache por hash de parâmetros.
#[derive(Default)]
pub struct DagEvaluator {
    nodes: BTreeMap<u64, DagNode>,
    cache: HashMap<u64, (u64, MeshSoA)>,
    sig_memo: HashMap<u64, u64>,
    undo_stack: Vec<DagCommand>,
    redo_stack: Vec<DagCommand>,
}

impl DagEvaluator {
    pub fn new() -> Self {
        Self::default()
    }

    /// Insere/atualiza um nó (gravando comando de undo).
    pub fn insert(&mut self, node: DagNode) {
        let id = node.id;
        let before = self.nodes.get(&id).cloned();
        self.apply_and_record(DagCommand::UpsertNode {
            id,
            before,
            after: node,
        });
    }

    /// Remove um nó (gravando comando de undo). `None` se não existir.
    pub fn remove(&mut self, id: u64) -> Option<DagNode> {
        let removed = self.nodes.get(&id).cloned()?;
        self.apply_and_record(DagCommand::RemoveNode {
            id,
            removed: removed.clone(),
        });
        Some(removed)
    }

    fn apply_and_record(&mut self, cmd: DagCommand) {
        self.apply_forward(&cmd);
        self.undo_stack.push(cmd);
        self.redo_stack.clear();
    }

    fn apply_forward(&mut self, cmd: &DagCommand) {
        match cmd {
            DagCommand::UpsertNode { id, after, .. } => {
                self.nodes.insert(*id, after.clone());
            }
            DagCommand::RemoveNode { id, .. } => {
                self.nodes.remove(id);
            }
        }
        self.cache.clear();
        self.sig_memo.clear();
    }

    fn apply_backward(&mut self, cmd: &DagCommand) {
        match cmd {
            DagCommand::UpsertNode { id, before, .. } => match before {
                Some(prev) => {
                    self.nodes.insert(*id, prev.clone());
                }
                None => {
                    self.nodes.remove(id);
                }
            },
            DagCommand::RemoveNode { id, removed } => {
                self.nodes.insert(*id, removed.clone());
            }
        }
        self.cache.clear();
        self.sig_memo.clear();
    }

    /// Desfaz o último comando. `true` se havia o que desfazer.
    pub fn undo(&mut self) -> bool {
        let Some(cmd) = self.undo_stack.pop() else {
            return false;
        };
        self.apply_backward(&cmd);
        self.redo_stack.push(cmd);
        true
    }

    /// Refaz o último comando desfeito. `true` se havia o que refazer.
    pub fn redo(&mut self) -> bool {
        let Some(cmd) = self.redo_stack.pop() else {
            return false;
        };
        self.apply_forward(&cmd);
        self.undo_stack.push(cmd);
        true
    }

    pub fn can_undo(&self) -> bool {
        !self.undo_stack.is_empty()
    }

    pub fn can_redo(&self) -> bool {
        !self.redo_stack.is_empty()
    }

    /// Snapshot dos comandos de undo (telemetria/testes).
    pub fn undo_stack_snapshot(&self) -> &[DagCommand] {
        &self.undo_stack
    }

    /// Número de nós no grafo.
    pub fn node_count(&self) -> usize {
        self.nodes.len()
    }

    /// Referência a um nó por id.
    pub fn node(&self, id: u64) -> Option<&DagNode> {
        self.nodes.get(&id)
    }

    /// Avalia um nó para `MeshSoA`, usando o cache quando a assinatura
    /// determinística não mudou.
    pub fn eval(&mut self, id: u64) -> Result<MeshSoA, String> {
        self.eval_inner(id, 0)
    }

    fn eval_inner(&mut self, id: u64, depth: usize) -> Result<MeshSoA, String> {
        if depth > MAX_GRAPH_DEPTH {
            return Err(format!(
                "profundidade do grafo excede {MAX_GRAPH_DEPTH} (ciclo malformado?)"
            ));
        }
        let sig = self.compute_signature(id, depth)?;
        if let Some((cached_sig, mesh)) = self.cache.get(&id) {
            if *cached_sig == sig {
                return Ok(mesh.clone());
            }
        }

        let node = self.nodes.get(&id).ok_or("Nó ausente no DAG")?;
        let op = node.op.clone();
        let inputs = node.inputs.clone();

        let mesh = match op {
            NodeOp::PrimitiveCube { scale } => {
                let mut m = MeshSoA::unit_cube();
                for pos in &mut m.positions {
                    pos[0] *= scale[0];
                    pos[1] *= scale[1];
                    pos[2] *= scale[2];
                }
                m
            }
            NodeOp::Translate { offset } => {
                let first = *inputs.first().ok_or("Translate requer 1 entrada")?;
                let mut m = self.eval_inner(first, depth + 1)?;
                for pos in &mut m.positions {
                    pos[0] += offset[0];
                    pos[1] += offset[1];
                    pos[2] += offset[2];
                }
                m
            }
        };

        self.cache.insert(id, (sig, mesh.clone()));
        Ok(mesh)
    }

    /// Serialização determinística em JSON pretty (mesmos bytes em qualquer
    /// máquina — ideal para diff em Git e para o teste de round-trip).
    pub fn to_deterministic_json(&self) -> Result<String, String> {
        let snap = DagSnapshot {
            schema_version: 1,
            nodes: self.nodes.clone(),
        };
        serde_json::to_string_pretty(&snap).map_err(|e| e.to_string())
    }

    /// Carrega um snapshot JSON, validando `schema_version` e referências de
    /// entrada (todo `input` precisa apontar para um nó existente).
    pub fn from_deterministic_json(json: &str) -> Result<Self, String> {
        let snap: DagSnapshot = serde_json::from_str(json).map_err(|e| e.to_string())?;
        if snap.schema_version != 1 {
            return Err(format!(
                "schema_version não suportada: {}",
                snap.schema_version
            ));
        }
        for node in snap.nodes.values() {
            for &inp in &node.inputs {
                if !snap.nodes.contains_key(&inp) {
                    return Err(format!(
                        "nó {} referencia entrada inexistente {}",
                        node.id, inp
                    ));
                }
            }
        }
        Ok(Self {
            nodes: snap.nodes,
            cache: HashMap::new(),
            sig_memo: HashMap::new(),
            undo_stack: Vec::new(),
            redo_stack: Vec::new(),
        })
    }

    /// Assinatura determinística: FNV-1a sobre id + bytes da op + assinatura
    /// das entradas (invalidação incremental: mudança a montante propaga).
    ///
    /// Memoizada por nó e invalidada a cada comando (edição/undo/redo).
    /// O percurso é pós-ordem com **pilha explícita em heap** — ciclos
    /// malformados falham no limite `MAX_GRAPH_DEPTH` com erro de contrato,
    /// nunca com estouro de stack.
    fn compute_signature(&mut self, id: u64, depth: usize) -> Result<u64, String> {
        enum Frame {
            Enter { id: u64, depth: usize },
            Mix {
                id: u64,
                depth: usize,
                hash: u64,
                inputs: Vec<u64>,
                next: usize,
            },
        }
        fn mix_u64(hash: &mut u64, value: u64) {
            for b in value.to_le_bytes() {
                *hash ^= b as u64;
                *hash = hash.wrapping_mul(FNV_PRIME);
            }
        }
        fn hash_node_header(node: &DagNode) -> u64 {
            let mut hash = FNV_OFFSET_BASIS;
            let mut mix = |bytes: &[u8]| {
                for &b in bytes {
                    hash ^= b as u64;
                    hash = hash.wrapping_mul(FNV_PRIME);
                }
            };
            mix(&node.id.to_le_bytes());
            match node.op {
                NodeOp::PrimitiveCube { scale } => {
                    mix(b"cube");
                    for v in scale {
                        mix(&v.to_le_bytes());
                    }
                }
                NodeOp::Translate { offset } => {
                    mix(b"translate");
                    for v in offset {
                        mix(&v.to_le_bytes());
                    }
                }
            }
            hash
        }

        let mut stack = vec![Frame::Enter { id, depth }];
        while let Some(frame) = stack.last_mut() {
            match frame {
                Frame::Enter { id, depth } => {
                    let (eid, edepth) = (*id, *depth);
                    if edepth > MAX_GRAPH_DEPTH {
                        return Err(format!(
                            "profundidade do grafo excede {MAX_GRAPH_DEPTH} (ciclo malformado?)"
                        ));
                    }
                    if let Some(&s) = self.sig_memo.get(&eid) {
                        stack.pop();
                        return Ok(s);
                    }
                    let node = self
                        .nodes
                        .get(&eid)
                        .ok_or("Nó ausente no DAG")?
                        .clone();
                    stack.pop();
                    stack.push(Frame::Mix {
                        id: eid,
                        depth: edepth,
                        hash: hash_node_header(&node),
                        inputs: node.inputs,
                        next: 0,
                    });
                }
                Frame::Mix {
                    id,
                    depth,
                    hash,
                    inputs,
                    next,
                } => {
                    if *next == inputs.len() {
                        let (fid, fhash) = (*id, *hash);
                        self.sig_memo.insert(fid, fhash);
                        stack.pop();
                        return Ok(fhash);
                    }
                    let child = inputs[*next];
                    if let Some(&child_sig) = self.sig_memo.get(&child) {
                        mix_u64(hash, child_sig);
                        *next += 1;
                    } else {
                        let child_depth = *depth + 1;
                        stack.push(Frame::Enter {
                            id: child,
                            depth: child_depth,
                        });
                    }
                }
            }
        }
        Err("Nó ausente no DAG".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unit_cube_topology_and_pivot_at_base() {
        let m = MeshSoA::unit_cube();
        assert_eq!(m.positions.len(), 8);
        assert_eq!(m.tri_count(), 12);
        let (min_p, max_p) = m.bounds().unwrap();
        assert_eq!(min_p, [-0.5, 0.0, -0.5]); // pivô na base: min_z == 0
        assert_eq!(max_p, [0.5, 1.0, 0.5]);
    }

    #[test]
    fn eval_cube_scale_then_translate() {
        let mut dag = DagEvaluator::default();
        dag.insert(DagNode {
            id: 1,
            op: NodeOp::PrimitiveCube {
                scale: [2.0, 3.0, 4.0],
            },
            inputs: vec![],
        });
        dag.insert(DagNode {
            id: 2,
            op: NodeOp::Translate {
                offset: [1.0, 2.0, -0.5],
            },
            inputs: vec![1],
        });
        let m = dag.eval(2).unwrap();
        // cube escala [2,3,4]: vértice base (-0.5,0,0.5)*escala=(-1,0,2); +offset(1,2,-0.5)=(0,2,1.5)
        assert_eq!(m.positions[0], [0.0, 2.0, 1.5]);
    }
}
