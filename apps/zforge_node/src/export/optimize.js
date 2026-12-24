// ZFORGE 3D — Otimizador nativo de GLB (ZGK/optimize)
// Fase C do estado da arte 2026 (cf. docs/estado-da-arte-2026.md): a tool
// `zforge_optimize_gltf` nativa, zero dependências. Implementa a
// vertex cache optimization Tipsify (Sander et al. 2007 — a mesma família
// do meshoptimizer/meshopt) sobre os bufferViews de índices, IN-PLACE:
// mesmo tamanho, mesmo componentType, validade do arquivo preservada.
// Anti-regressão embutida: cada primitiva é simulada num cache FIFO
// (32 entradas, alvo da maioria dos GPUs pós-2006) ANTES e DEPOIS; a
// reordenação só é aplicada se o ACMR (average cache miss ratio) melhorar
// estritamente. Determinístico; nunca arquivo inválido silencioso.
//
// Nota de escopo: vertex FETCH reorder (remap de vértices) fica para a
// próxima onda — exige reescrita de accessors de atributos; o ganho do
// índice é o maior por linha de código (post-transform cache).

import { parseGLB } from '../import/gltf.js';

/** Cache FIFO padrão da indústria (32 entradas). */
export const DEFAULT_CACHE_SIZE = 32;
// ganho mínimo de ACMR p/ valer a reescrita (evita churn cosmético)
const MIN_GAIN = 0.0005;

/**
 * Simula o cache pós-transform (FIFO) e devolve o ACMR = misses/tris.
 * Menor é melhor; 3.0 = pior caso (cache zero em todos os vértices).
 */
export function simulateACMR(indices, cacheSize = DEFAULT_CACHE_SIZE) {
  const nTris = (indices.length / 3) | 0;
  if (!nTris) return 0;
  const cache = [];
  const inCache = new Set();
  let misses = 0;
  for (let t = 0; t < nTris; t++) {
    for (let k = 0; k < 3; k++) {
      const v = indices[t * 3 + k];
      if (!inCache.has(v)) {
        misses++;
        if (inCache.size >= cacheSize) inCache.delete(cache.shift());
        inCache.add(v);
        cache.push(v);
      }
    }
  }
  return misses / nTris;
}

/**
 * Tipsify (ordenamento por prioridade de recência no cache). Versão
 * determinística com cache FIFO explícito — para o acervo low-poly da
 * Forge o custo O(tris · cache · tris/vértice) é irrelevante; a garantia
 * de qualidade fica por conta do simulador ACMR no optimizeGLB (o resultado
 * só é aplicado se for estritamente melhor).
 * @returns {Uint32Array} novos índices
 */
export function tipsify(indices, cacheSize = DEFAULT_CACHE_SIZE) {
  const nTris = (indices.length / 3) | 0;
  const out = new Uint32Array(indices.length);
  if (!nTris) return out;

  const triOf = new Map(); // vértice -> lista de triângulos
  for (let t = 0; t < nTris; t++) {
    for (let k = 0; k < 3; k++) {
      const v = indices[t * 3 + k];
      if (!triOf.has(v)) triOf.set(v, []);
      triOf.get(v).push(t);
    }
  }

  const cache = [];
  const inCache = new Set();
  const pushCache = (v) => {
    if (inCache.has(v)) return; // FIFO: hit não reordena (modelo único com simulateACMR)
    if (inCache.size >= cacheSize) inCache.delete(cache.shift());
    inCache.add(v);
    cache.push(v);
  };
  // prioridade do triângulo = soma das recências dos vértices em cache
  // (0 = mais antigo, cacheSize-1 = mais recente; vértice fora do cache = 0)
  const priority = (t) => {
    let p = 0;
    for (let k = 0; k < 3; k++) {
      const v = indices[t * 3 + k];
      if (!inCache.has(v)) continue;
      p += cache.indexOf(v) + 1; // recenticidade
    }
    return p;
  };

  const emitted = new Uint8Array(nTris);
  let emittedCount = 0;
  let cursor = 0; // pulo linear p/ triângulos sem vértice em cache
  let o = 0;
  while (emittedCount < nTris) {
    let bestT = -1;
    let bestP = -1;
    for (const v of cache) {
      for (const t of triOf.get(v)) {
        if (emitted[t]) continue;
        const p = priority(t);
        if (p > bestP) { bestP = p; bestT = t; }
      }
    }
    if (bestT === -1) {
      while (cursor < nTris && emitted[cursor]) cursor++;
      if (cursor >= nTris) break; // rede de segurança (não deveria ocorrer)
      bestT = cursor;
    }
    out[o++] = indices[bestT * 3];
    out[o++] = indices[bestT * 3 + 1];
    out[o++] = indices[bestT * 3 + 2];
    emitted[bestT] = 1;
    emittedCount++;
    pushCache(indices[bestT * 3]);
    pushCache(indices[bestT * 3 + 1]);
    pushCache(indices[bestT * 3 + 2]);
  }
  return out;
}

const IDX_TYPED = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array };

/**
 * Otimiza um GLB (vertex cache Tipsify) SEM alterar tamanho/layout.
 * @param {Buffer|Uint8Array} buffer GLB de entrada
 * @param {object} opts { vertexCacheSize = 32 }
 * @returns {{ glb: Buffer, report: {
 *   primitivesConsidered, primitivesOptimized, vertexCacheSize,
 *   bytesBefore, bytesAfter, acmr: [{mesh, before, after, gain}] }}}
 */
export function optimizeGLB(buffer, { vertexCacheSize = DEFAULT_CACHE_SIZE } = {}) {
  if (!Number.isInteger(vertexCacheSize) || vertexCacheSize < 3 || vertexCacheSize > 256) {
    throw new RangeError('vertexCacheSize precisa ser inteiro em [3, 256]');
  }
  const src = Buffer.from(buffer); // cópia própria — o caller nunca é mutado
  const g = parseGLB(src);
  const { json, bin } = g;

  const report = {
    primitivesConsidered: 0,
    primitivesOptimized: 0,
    vertexCacheSize,
    bytesBefore: g.total,
    bytesAfter: g.total,
    acmr: [],
  };

  for (const mesh of json.meshes ?? []) {
    for (const prim of mesh.primitives ?? []) {
      if (prim.indices === undefined || (prim.mode ?? 4) !== 4) continue;
      const acc = (json.accessors ?? [])[prim.indices];
      if (!acc || acc.bufferView === undefined) continue;
      const view = (json.bufferViews ?? [])[acc.bufferView];
      if (!view || view.byteStride) continue; // byteStride em índices não é válido, mas defesa extra
      const Typed = IDX_TYPED[acc.componentType];
      if (!Typed || !acc.count) continue;
      report.primitivesConsidered++;

      const start = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0);
      const n = acc.count;
      const current = new Typed(bin.buffer, bin.byteOffset + start, n);
      const vertexCount = (json.accessors ?? [])[prim.attributes?.POSITION]?.count ?? 0;
      if (!vertexCount) continue;

      const before = simulateACMR(current, vertexCacheSize);
      const reordered = tipsify(current, vertexCacheSize);
      const after = simulateACMR(reordered, vertexCacheSize);
      if (after < before - MIN_GAIN) {
        const back = new Typed(bin.buffer, bin.byteOffset + start, n);
        for (let i = 0; i < n; i++) back[i] = reordered[i];
        report.primitivesOptimized++;
        report.acmr.push({
          mesh: mesh.name ?? '?',
          before: +before.toFixed(4),
          after: +after.toFixed(4),
          gain: +(before - after).toFixed(4),
        });
      }
      // sem ganho estrito: in-place preservado (determinismo e zero churn)
    }
  }

  return { glb: Buffer.from(src), report };
}
