// ZFORGE 3D — ANN/HNSW (Fase 3) — SÓ acima de ~50 mil vetores
// Prescrição `knowledge/rag-retrieval-optimization.md`: "com centenas a
// poucos milhares de vetores, a varredura exata de cosseno é rápida e tem
// recall de 100% — ANN (HNSW com m=16, ef_construct=100, ef_search 64–128)
// só compensa acima de ~50–100 mil vetores". O gate `SearchMode.forScale`
// codifica exatamente isso: varredura exata abaixo do limite, HNSW acima.
//
// Implementação incremental (Malkov & Yashunin, 2018) com construção
// DETERMINÍSTICA: níveis atribuídos por hash do id + seed (sem RNG global),
// vizinhanças selecionadas por ordenação estável (dist, índice) — a mesma
// árvore de entrada produz o mesmo grafo byte-a-byte, espelhando
// rag_kernel::ann (crates/rag_kernel) e mantendo o contrato Git-friendly.
//
// Distância = 1 − cosseno (minimizar distância ≡ maximizar cosseno).

/** Limite de escala que ativa o índice ANN (~50 mil vetores, prescrição). */
export const HNSW_MIN_VECTORS = 50_000;

/** Conexões por nó nas camadas superiores (prescrição: m=16). */
export const HNSW_M = 16;
/** Conexões por nó na camada 0 (padrão da literatura: m × 2). */
export const HNSW_M0 = 32;
/** Amplitude da busca durante a construção (prescrição: ef_construct=100). */
export const HNSW_EF_CONSTRUCT = 100;
/** Amplitude da busca na consulta (prescrição: ef_search 64–128). */
export const HNSW_EF_SEARCH = 64;

/** Teto de nível para conter memória em entradas patológicas. */
const HNSW_MAX_LEVEL = 24;

/** Semente fixa do repo ("kr_in_ga") — níveis determinísticos. */
const HNSW_SEED = 0x6b725f696e5f6761n;

/** Modo de busca do canal denso conforme a escala do corpus. */
export const SearchMode = Object.freeze({
  BruteForce: 'bruteforce',
  Hnsw: 'hnsw',
  /** Gate de escala da prescrição: HNSW apenas acima de HNSW_MIN_VECTORS. */
  forScale(n) {
    return n >= HNSW_MIN_VECTORS ? 'hnsw' : 'bruteforce';
  },
});

// --- hashing determinístico (mesma família do embedder — zero deps) -------

function fnv1a64(bytes) {
  let h = 0xcbf29ce484222325n;
  const P = 0x100000001b3n;
  const M = 0xffffffffffffffffn;
  for (const b of bytes) {
    h ^= BigInt(b);
    h = (h * P) & M;
  }
  return h;
}

function splitmix64(x) {
  const M = 0xffffffffffffffffn;
  x = (x + 0x9e3779b97f4a7c15n) & M;
  let z = x;
  z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & M;
  z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & M;
  return z ^ (z >> 31n);
}

/** Nível determinístico: exponencial com média 1/ln(m), sem RNG global. */
function drawLevel(id, position, seed, m) {
  let h = fnv1a64(Buffer.from(String(id), 'utf8'));
  h ^= seed;
  h ^= BigInt(position) * 0x9e3779b9n;
  const u = Number((splitmix64(h) >> 11n) & ((1n << 53n) - 1n)) / 2 ** 53; // [0,1)
  return Math.min(Math.floor(-Math.log(Math.max(u, 1e-12)) / Math.log(m)), HNSW_MAX_LEVEL);
}

function normOf(v) {
  let n = 0;
  for (const x of v) n += x * x;
  return Math.sqrt(n) || 1e-12;
}

/** Índice ANN HNSW determinístico sobre vetores f32 (cosseno). */
export class HnswIndex {
  /**
   * @param {string[]} ids ids na ordem de inserção (determinismo)
   * @param {number[][]} vectors vetores pareados 1:1 com ids
   * @param {{m?: number, m0?: number, efConstruct?: number, efSearch?: number, seed?: bigint}} params
   */
  constructor(ids, vectors, params = {}) {
    if (ids.length !== vectors.length) {
      throw new Error('HnswIndex: ids e vetores devem parear 1:1');
    }
    const p = params ?? {};
    this.m = Math.max(2, p.m ?? HNSW_M);
    this.m0 = Math.max(this.m, p.m0 ?? HNSW_M0);
    this.efConstruct = Math.max(this.m, p.efConstruct ?? HNSW_EF_CONSTRUCT);
    this.efSearch = Math.max(1, p.efSearch ?? HNSW_EF_SEARCH);
    this.seed = p.seed ?? HNSW_SEED;
    this.ids = [];
    this.vecs = [];
    this.norms = [];
    this.levels = [];
    this.graph = []; // graph[nó][camada] -> vizinhos (ordem de inserção)
    this.entry = -1;
    this.entryLevel = -1;
    ids.forEach((id, i) => this._insert(id, vectors[i]));
  }

  get size() { return this.vecs.length; }

  /** Snapshot serializável do grafo (prova de determinismo byte-a-byte). */
  adjacencySnapshot() {
    return JSON.stringify({ ids: this.ids, levels: this.levels, graph: this.graph });
  }

  /** Insere um nó na ordem dada: vetor+camadas primeiro, depois links. */
  _insert(id, v) {
    const node = this.vecs.length;
    const level = drawLevel(id, node, this.seed, this.m);
    this.ids.push(id);
    this.vecs.push(v);
    this.norms.push(normOf(v));
    this.levels.push(level);
    this.graph.push(Array.from({ length: Math.max(level + 1, 1) }, () => []));

    if (this.entry < 0) {
      this.entry = node;
      this.entryLevel = level;
      return;
    }
    const qNorm = normOf(v);
    let ep = this.entry;
    // descida greedy das camadas superiores até level+1
    for (let lc = this.entryLevel; lc > level; lc--) ep = this._greedy(v, qNorm, ep, lc);
    // inserção por camada até 0 com busca por amplitude
    for (let lc = Math.min(this.entryLevel, level); lc >= 0; lc--) {
      const cands = this._searchLayer(v, qNorm, [ep], Math.max(this.efConstruct, this.m), lc);
      if (!cands.length) continue;
      const mEff = lc === 0 ? this.m0 : this.m;
      for (const [d, nb] of this._selectNeighbors(cands, mEff)) this._link(node, nb, lc, mEff);
      ep = cands[0][1];
    }
    if (level > this.entryLevel) {
      this.entry = node;
      this.entryLevel = level;
    }
  }

  /** 1 − cosseno entre o vetor armazenado `idx` e `q`. */
  _dist(idx, q, qNorm) {
    const v = this.vecs[idx];
    let dot = 0;
    const n = Math.min(v.length, q.length);
    for (let i = 0; i < n; i++) dot += q[i] * v[i];
    return Math.max(0, 1 - Math.max(-1, Math.min(1, dot / (qNorm * this.norms[idx]))));
  }

  _pairwise(a, b) {
    const va = this.vecs[a], vb = this.vecs[b];
    let dot = 0;
    for (let i = 0; i < Math.min(va.length, vb.length); i++) dot += va[i] * vb[i];
    return Math.max(0, 1 - Math.max(-1, Math.min(1, dot / (this.norms[a] * this.norms[b]))));
  }

  /** Um passo greedy: move para o vizinho mais próximo se melhorar. */
  _greedy(q, qNorm, ep, layer) {
    let best = ep;
    let bestD = this._dist(ep, q, qNorm);
    for (;;) {
      let improved = false;
      for (const nb of this.graph[best][layer]) {
        const d = this._dist(nb, q, qNorm);
        if (d < bestD) { best = nb; bestD = d; improved = true; }
      }
      if (!improved) return best;
    }
  }

  /** Busca por amplitude (ef) numa camada — Algorithm 2 do paper.
   * Retorna [[dist, nó]] em ordem ascendente (desempate por índice). */
  _searchLayer(q, qNorm, eps, ef, layer) {
    const visited = new Set(eps);
    const cands = [];   // candidatos abertos (min por dist sai primeiro)
    const results = []; // amplitude ef (max por dist sai primeiro)
    for (const e of eps) {
      const d = this._dist(e, q, qNorm);
      cands.push([d, e]);
      results.push([d, e]);
    }
    const worstIdx = (arr) => {
      let wi = 0;
      for (let i = 1; i < arr.length; i++) {
        if (arr[i][0] > arr[wi][0] || (arr[i][0] === arr[wi][0] && arr[i][1] > arr[wi][1])) wi = i;
      }
      return wi;
    };
    while (cands.length) {
      // pop do candidato mais próximo (menor dist, desempate por índice)
      let mi = 0;
      for (let i = 1; i < cands.length; i++) {
        if (cands[i][0] < cands[mi][0] || (cands[i][0] === cands[mi][0] && cands[i][1] < cands[mi][1])) mi = i;
      }
      const [dk, popped] = cands.splice(mi, 1)[0];
      const wi = worstIdx(results);
      if (results.length >= ef && dk > results[wi][0]) break;
      // expansão: vizinhos do candidato mais próximo nesta camada
      for (const nb of this.graph[popped][layer]) {
        if (visited.has(nb)) continue;
        visited.add(nb);
        const d = this._dist(nb, q, qNorm);
        if (results.length < ef || d < results[worstIdx(results)][0]) {
          cands.push([d, nb]);
          results.push([d, nb]);
          if (results.length > ef) results.splice(worstIdx(results), 1);
        }
      }
    }
    return results.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  }

  /** Heurística de diversidade (Algorithm 4) + complemento de
   * conectividade: mantém vizinhos que não são "cobertos" por um já
   * selecionado, completando com os mais próximos restantes. */
  _selectNeighbors(cands, m) {
    const selected = [];
    for (const [d, idx] of cands) {
      if (selected.length >= m) break;
      let good = true;
      for (const [, s] of selected) {
        if (this._pairwise(idx, s) < d) { good = false; break; }
      }
      if (good) selected.push([d, idx]);
    }
    if (selected.length < m) {
      const chosen = new Set(selected.map(([, i]) => i));
      for (const [d, idx] of cands) {
        if (selected.length >= m) break;
        if (!chosen.has(idx)) selected.push([d, idx]);
      }
    }
    return selected;
  }

  /** Liga a↔b na camada, podando a vizinhança de b se exceder mEff. */
  _link(a, b, layer, mEff) {
    this.graph[a][layer].push(b);
    this.graph[b][layer].push(a);
    if (this.graph[b][layer].length <= mEff) return;
    const cands = this.graph[b][layer]
      .map((nb) => [this._pairwise(b, nb), nb])
      .sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    const kept = this._selectNeighbors(cands, mEff).map(([, i]) => i);
    const keptSet = new Set(kept);
    const removed = this.graph[b][layer].filter((nb) => !keptSet.has(nb));
    this.graph[b][layer] = kept;
    for (const nb of removed) {
      const lst = this.graph[nb][layer];
      const i = lst.indexOf(b);
      if (i >= 0) lst.splice(i, 1);
    }
  }

  /** Consulta top-k aproximada: descida greedy até a camada 1 e busca por
   * amplitude (ef_search) na camada 0. Retorna [[índice, distância]] em
   * ordem ascendente com desempate determinístico por índice (paridade com
   * HnswIndex::search do rag_kernel). */
  search(q, k) {
    if (!this.vecs.length || !k) return [];
    const qNorm = normOf(q);
    let ep = this.entry;
    for (let lc = this.entryLevel; lc >= 1; lc--) ep = this._greedy(q, qNorm, ep, lc);
    const hits = this._searchLayer(q, qNorm, [ep], Math.max(this.efSearch, k | 0), 0);
    return hits.slice(0, Math.max(1, k | 0)).map(([d, idx]) => [idx, d]);
  }
}
