//! Fase 3 (`apps/zforge_node/knowledge/rag-retrieval-optimization.md`):
//! ANN/HNSW SÓ acima de ~50 mil vetores.
//!
//! Na escala da Forge (centenas a poucos milhares de vetores) a varredura
//! exata de cosseno é rápida e tem recall de 100% — ANN é complexidade sem
//! retorno. O gate `SearchMode::for_scale` codifica exatamente isso:
//! `BruteForce` abaixo do limite, `Hnsw` acima (~50–100k na prescrição).
//!
//! Parâmetros validados pela prescrição: m=16, ef_construct=100,
//! ef_search 64–128 (Qdrant indexing docs). Implementação incremental
//! (Malkov & Yashunin, 2018) em zero dependências, com construção
//! DETERMINÍSTICA: níveis atribuídos por hash do id + seed (sem RNG global),
//! vizinhanças selecionadas por ordenação estável (dist, índice) — a mesma
//! árvore de entrada produz o mesmo grafo byte-a-byte, mantendo o contrato
//! Git-friendly do núcleo.
//!
//! Distância = 1 − cosseno (minimizar distância ≡ maximizar cosseno).

use serde::Serialize;

/// Limite de escala que ativa o índice ANN (~50 mil vetores, prescrição).
pub const HNSW_MIN_VECTORS: usize = 50_000;

/// Conexões por nó nas camadas superiores (prescrição: m=16).
pub const HNSW_M: usize = 16;
/// Conexões por nó na camada 0 (padrão da literatura: m × 2).
pub const HNSW_M0: usize = 32;
/// Amplitude da busca durante a construção (prescrição: ef_construct=100).
pub const HNSW_EF_CONSTRUCT: usize = 100;
/// Amplitude da busca na consulta (prescrição: ef_search 64–128).
pub const HNSW_EF_SEARCH: usize = 64;

/// Teto de nível para conter memória em entradas patológicas.
const HNSW_MAX_LEVEL: i32 = 24;

/// Modo de busca do canal denso conforme a escala do corpus.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SearchMode {
    /// Varredura exata de cosseno — recall 100%, default abaixo de ~50k.
    BruteForce,
    /// Grafo HNSW aproximado — só compensa acima de ~50k vetores.
    Hnsw,
}

impl SearchMode {
    /// Gate de escala da prescrição: HNSW apenas acima de HNSW_MIN_VECTORS.
    pub fn for_scale(n_vectors: usize) -> Self {
        if n_vectors >= HNSW_MIN_VECTORS {
            SearchMode::Hnsw
        } else {
            SearchMode::BruteForce
        }
    }
}

/// Parâmetros do grafo HNSW (defaults = prescrição; overridáveis para
/// experimentação e testes em escala menor).
#[derive(Clone, Debug)]
pub struct HnswParams {
    pub m: usize,
    pub m0: usize,
    pub ef_construct: usize,
    pub ef_search: usize,
    pub seed: u64,
}

impl Default for HnswParams {
    fn default() -> Self {
        Self {
            m: HNSW_M,
            m0: HNSW_M0,
            ef_construct: HNSW_EF_CONSTRUCT,
            ef_search: HNSW_EF_SEARCH,
            seed: 0x6b72_5f69_6e5f_6761, // "kr_in_ga" — semente fixa do repo
        }
    }
}

#[derive(Clone, Debug, Serialize)]
struct GraphSnapshot {
    ids: Vec<String>,
    levels: Vec<i32>,
    graph: Vec<Vec<Vec<u32>>>,
}

/// Índice ANN HNSW determinístico sobre vetores f32 (cosseno).
///
/// Construção incremental: cada nó entra com nível desenhado por hash
/// determinístico; a descida greedy busca o ponto de entrada por camada e a
/// busca por amplitude (ef) coleta candidatos, que passam pela heurística de
/// diversidade (Algorithm 4 do paper) com complemento de conectividade.
pub struct HnswIndex {
    pub params: HnswParams,
    ids: Vec<String>,
    vectors: Vec<Vec<f32>>,
    norms: Vec<f32>,
    levels: Vec<i32>,
    /// graph[nó][camada] -> vizinhos (ordem de inserção).
    graph: Vec<Vec<Vec<u32>>>,
    entry: Option<u32>,
    entry_level: i32,
}

fn hash64(bytes: &[u8]) -> u64 {
    // FNV-1a (mesma família do HashingEmbedder — sem deps externas).
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for &b in bytes {
        h ^= b as u64;
        h = h.wrapping_mul(0x0000_0100_0000_01b3);
    }
    h
}

fn splitmix64(mut x: u64) -> u64 {
    x = x.wrapping_add(0x9e37_79b9_7f4a_7c15);
    let mut z = x;
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    z ^ (z >> 31)
}

/// Nível determinístico: exponencial com média 1/ln(m), sem RNG global.
fn draw_level(id: &str, position: usize, seed: u64, m: usize) -> i32 {
    let h = hash64(id.as_bytes()) ^ seed ^ (position as u64).wrapping_mul(0x9e37_79b9);
    let u = ((splitmix64(h) >> 11) as f64) / ((1u64 << 53) as f64); // [0,1)
    let level = (-u.max(1e-12).ln() / (m as f64).ln()).floor() as i32;
    level.min(HNSW_MAX_LEVEL)
}

/// Chave de ordenação total para f32 NÃO-NEGATIVO (distância ≥ 0): a
/// representação em bits preserva a ordem IEEE-754 no mesmo sinal.
#[inline]
fn dist_key(d: f32) -> u32 {
    d.to_bits()
}

impl HnswIndex {
    /// Constrói o grafo inserindo os nós na ordem dada (determinismo).
    pub fn build(ids: Vec<String>, vectors: Vec<Vec<f32>>, params: HnswParams) -> Self {
        assert_eq!(ids.len(), vectors.len(), "ids e vetores devem parear 1:1");
        let n = ids.len();
        let mut idx = Self {
            params: HnswParams {
                m: params.m.max(2),
                m0: params.m0.max(params.m.max(2)),
                ef_construct: params.ef_construct.max(params.m.max(2)),
                ef_search: params.ef_search.max(1),
                seed: params.seed,
            },
            ids: Vec::with_capacity(n),
            vectors: Vec::with_capacity(n),
            norms: Vec::with_capacity(n),
            levels: Vec::with_capacity(n),
            graph: Vec::with_capacity(n),
            entry: None,
            entry_level: -1,
        };
        for (i, (id, v)) in ids.into_iter().zip(vectors.into_iter()).enumerate() {
            let level = draw_level(&id, i, idx.params.seed, idx.params.m);
            idx.insert_node(v, level);
            idx.ids.push(id);
            idx.levels.push(level);
        }
        idx
    }

    /// Snapshot serializável do grafo (prova de determinismo byte-a-byte).
    pub fn adjacency_snapshot(&self) -> String {
        serde_json::to_string(&GraphSnapshot {
            ids: self.ids.clone(),
            levels: self.levels.clone(),
            graph: self.graph.clone(),
        })
        .unwrap_or_default()
    }

    pub fn len(&self) -> usize {
        self.vectors.len()
    }

    pub fn is_empty(&self) -> bool {
        self.vectors.is_empty()
    }

    pub fn ids(&self) -> &[String] {
        &self.ids
    }

    /// Insere um nó na ordem dada: vetor+camadas primeiro (o grafo do nó
    /// precisa existir para o `link`), depois conexões por camada.
    fn insert_node(&mut self, v: Vec<f32>, level: i32) {
        let node = self.vectors.len() as u32;
        let norm: f32 = v.iter().map(|x| x * x).sum::<f32>().sqrt();
        // clone local para o slice de consulta: evita emprestar self.vectors
        // enquanto self.graph é mutado pelo link (borrows disjuntos).
        let q = v.clone();
        self.vectors.push(v);
        self.norms.push(norm.max(1e-12));
        self.graph.push(vec![Vec::new(); (level + 1).max(1) as usize]);

        if let Some(entry) = self.entry {
            let entry_level = self.entry_level;
            let mut ep = entry;
            let qn: &[f32] = q.as_slice();
            // descida greedy das camadas superiores até level+1
            for lc in ((level + 1)..=entry_level).rev() {
                ep = self.greedy_step(qn, ep, lc as usize);
            }
            // inserção por camada até 0 com busca por amplitude
            for lc in (0..=entry_level.min(level)).rev() {
                let ef = self.params.ef_construct.max(self.params.m);
                let eps = [ep];
                let cands = self.search_layer(qn, &eps, ef, lc as usize);
                if cands.is_empty() {
                    continue;
                }
                let m_eff = self.m_eff(lc as usize);
                let selected = self.select_neighbors(&cands, m_eff);
                for (d, nb) in selected.iter().copied() {
                    self.link(node, nb, lc as usize, d, m_eff);
                }
                ep = cands[0].1;
            }
            if level > entry_level {
                self.entry = Some(node);
                self.entry_level = level;
            }
        } else {
            self.entry = Some(node);
            self.entry_level = level;
        }
    }

    fn m_eff(&self, layer: usize) -> usize {
        if layer == 0 {
            self.params.m0
        } else {
            self.params.m
        }
    }

    /// 1 − cosseno entre o vetor armazenado `idx` e `q`.
    #[inline]
    fn distance(&self, idx: u32, q: &[f32], q_norm: f32) -> f32 {
        let i = idx as usize;
        let v = &self.vectors[i];
        let dot: f32 = q
            .iter()
            .zip(v.iter())
            .map(|(a, b)| a * b)
            .take(v.len().min(q.len()))
            .sum();
        let cos = dot / (q_norm * self.norms[i]);
        (1.0 - cos.clamp(-1.0, 1.0)).max(0.0)
    }

    fn pairwise(&self, a: u32, b: u32) -> f32 {
        let i = a as usize;
        let j = b as usize;
        let dot: f32 = self.vectors[i]
            .iter()
            .zip(self.vectors[j].iter())
            .map(|(x, y)| x * y)
            .sum();
        (1.0 - (dot / (self.norms[i] * self.norms[j])).clamp(-1.0, 1.0)).max(0.0)
    }

    /// Um passo greedy: move para o vizinho mais próximo se melhorar.
    fn greedy_step(&self, q: &[f32], ep: u32, layer: usize) -> u32 {
        let q_norm: f32 = q.iter().map(|x| x * x).sum::<f32>().sqrt().max(1e-12);
        let mut best = ep;
        let mut best_d = self.distance(ep, q, q_norm);
        loop {
            let mut improved = false;
            for &nb in &self.graph[best as usize][layer] {
                let d = self.distance(nb, q, q_norm);
                if d < best_d {
                    best = nb;
                    best_d = d;
                    improved = true;
                }
            }
            if !improved {
                return best;
            }
        }
    }

    /// Busca por amplitude (ef) numa camada — Algorithm 2 do paper.
    fn search_layer(&self, q: &[f32], eps: &[u32], ef: usize, layer: usize) -> Vec<(f32, u32)> {
        let q_norm: f32 = q.iter().map(|x| x * x).sum::<f32>().sqrt().max(1e-12);
        let mut visited = std::collections::HashSet::with_capacity(ef * 4);
        // candidatos: min-heap por (dist_bits, idx); resultados: max-heap.
        let mut cands: std::collections::BinaryHeap<std::cmp::Reverse<(u32, u32)>> =
            std::collections::BinaryHeap::new();
        let mut results: std::collections::BinaryHeap<(u32, u32)> =
            std::collections::BinaryHeap::new();
        for &e in eps {
            if visited.insert(e) {
                let d = self.distance(e, q, q_norm);
                cands.push(std::cmp::Reverse((dist_key(d), e)));
                results.push((dist_key(d), e));
            }
        }
        while let Some(std::cmp::Reverse((dk, c))) = cands.pop() {
            if let Some(&(wk, _)) = results.peek() {
                if results.len() >= ef && dk > wk {
                    break;
                }
            }
            for &nb in &self.graph[c as usize][layer] {
                if visited.insert(nb) {
                    let d = self.distance(nb, q, q_norm);
                    let worst = results.peek().map(|&(wk, _)| wk);
                    if results.len() < ef || worst.map(|w| dist_key(d) < w).unwrap_or(true) {
                        cands.push(std::cmp::Reverse((dist_key(d), nb)));
                        results.push((dist_key(d), nb));
                        if results.len() > ef {
                            results.pop();
                        }
                    }
                }
            }
        }
        let mut out: Vec<(f32, u32)> = results
            .into_iter()
            .map(|(k, idx)| (f32::from_bits(k), idx))
            .collect();
        out.sort_by(|a, b| {
            a.0.partial_cmp(&b.0)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then(a.1.cmp(&b.1))
        });
        out
    }

    /// Heurística de diversidade (Algorithm 4) + complemento de
    /// conectividade: mantém vizinhos que não são "cobertos" por um já
    /// selecionado, completando com os mais próximos restantes.
    fn select_neighbors(&self, cands: &[(f32, u32)], m: usize) -> Vec<(f32, u32)> {
        let mut selected: Vec<(f32, u32)> = Vec::with_capacity(m);
        for &(d, idx) in cands {
            if selected.len() >= m {
                break;
            }
            let mut good = true;
            for &(_, s) in &selected {
                if self.pairwise(idx, s) < d {
                    good = false;
                    break;
                }
            }
            if good {
                selected.push((d, idx));
            }
        }
        if selected.len() < m {
            let chosen: std::collections::HashSet<u32> =
                selected.iter().map(|&(_, i)| i).collect();
            for &(d, idx) in cands {
                if selected.len() >= m {
                    break;
                }
                if !chosen.contains(&idx) {
                    selected.push((d, idx));
                }
            }
        }
        selected
    }

    /// Liga `a`↔`b` na camada, podando a vizinhança de `b` se exceder m_eff.
    fn link(&mut self, a: u32, b: u32, layer: usize, d_ab: f32, m_eff: usize) {
        self.graph[a as usize][layer].push(b);
        self.graph[b as usize][layer].push(a);
        let neighbors = &self.graph[b as usize][layer];
        if neighbors.len() <= m_eff {
            return;
        }
        // recandidatura determinística: distâncias de b para cada vizinho
        let mut cands: Vec<(f32, u32)> = neighbors
            .iter()
            .map(|&nb| (self.pairwise(b, nb), nb))
            .collect();
        cands.sort_by(|x, y| {
            x.0.partial_cmp(&y.0)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then(x.1.cmp(&y.1))
        });
        let kept = self.select_neighbors(&cands, m_eff);
        let kept_idx: Vec<u32> = kept.into_iter().map(|(_, i)| i).collect();
        let removed: Vec<u32> = self.graph[b as usize][layer]
            .iter()
            .copied()
            .filter(|nb| !kept_idx.contains(nb))
            .collect();
        self.graph[b as usize][layer] = kept_idx;
        for nb in removed {
            self.graph[nb as usize][layer].retain(|&x| x != b);
        }
        let _ = d_ab; // distância já embutida nas recandidaturas
    }

    /// Consulta top-k aproximada: descida greedy até a camada 1 e busca por
    /// amplitude (ef_search) na camada 0. Retorna (índice, distância) em
    /// ordem ascendente com desempate determinístico por índice.
    pub fn search(&self, q: &[f32], k: usize) -> Vec<(usize, f32)> {
        if self.vectors.is_empty() || k == 0 {
            return Vec::new();
        }
        let mut ep = self.entry.unwrap_or(0);
        for lc in (1..=self.entry_level).rev() {
            ep = self.greedy_step(q, ep, lc as usize);
        }
        let ef = self.params.ef_search.max(k);
        let hits = self.search_layer(q, &[ep], ef, 0);
        hits.into_iter()
            .take(k.max(1))
            .map(|(d, idx)| (idx as usize, d))
            .collect()
    }
}
