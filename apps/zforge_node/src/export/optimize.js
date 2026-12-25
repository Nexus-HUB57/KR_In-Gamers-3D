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
// Próxima onda (estado da arte 2026, cf. docs/estado-da-arte-2026.md §6):
// vertex FETCH reorder — remap de vértices em ordem de primeira referência
// (o padrão do meshopt optimizeVertexFetch) SOBRE os índices pós-Tipsify.
// O ganho é duplo: a primeira busca de cada vértice fica sequencial no
// buffer (amiga de prefetcher) e as re-buscas ficam agrupadas. Defesas:
// accessors de atributos com byteStride (interleaved) ou bufferView
// COMPARTILHADO entre accessors não são remapeados (nunca corromper
// layouts compartilhados); gate anti-regressão pela localidade média.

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

// ---------------------------------------------------------------------------
// Próxima onda — vertex FETCH reorder (remap de vértices pós-Tipsify)
// ---------------------------------------------------------------------------

/** Valor sentinel do remap (vértice ainda não referenciado). */
const UNMAPPED = 0xffffffff;

/**
 * Remap first-use: o novo índice de cada vértice é a ordem da sua PRIMEIRA
 * referência no stream de índices (determinístico; o padrão do meshopt
 * optimizeVertexFetch). Referências a vértices nunca usados preservam o
 * sentinel — chamador decide (aqui: usar `used` como novo vertexCount).
 * @returns {{ remap: Uint32Array, newIndices: Uint32Array, used: number }}
 */
export function firstUseRemap(indices, vertexCount = 0) {
  const n = vertexCount || (indices.length ? Math.max(...indices) + 1 : 0);
  const remap = new Uint32Array(n).fill(UNMAPPED);
  const newIndices = new Uint32Array(indices.length);
  let next = 0;
  for (let i = 0; i < indices.length; i++) {
    const v = indices[i];
    if (remap[v] === UNMAPPED) remap[v] = next++;
    newIndices[i] = remap[v];
  }
  // INVERSA (new -> old): quem reescreve o buffer de atributos precisa dela
  // (a nova posição k recebe o vértice ANTIGO oldFromNew[k] — usar remap[k]
  // diretamente corromperia a geometria em permutações não-triviais).
  const oldFromNew = new Uint32Array(n).fill(UNMAPPED);
  for (let v = 0; v < n; v++) {
    if (remap[v] !== UNMAPPED) oldFromNew[remap[v]] = v;
  }
  return { remap, newIndices, used: next, oldFromNew };
}

/**
 * Localidade de fetch (INVARIANTE sob renomeação de vértices): distância
 * média (em passos do stream) entre referências CONSECUTIVAS do mesmo
 * vértice. Menor = re-buscas mais próximas; mede a coalescência do
 * Tipsify e não muda com o remap (servem p/ relatório, não p/ gate).
 */
export function meanRefGap(indices) {
  const last = new Map();
  let total = 0, pairs = 0;
  for (let i = 0; i < indices.length; i++) {
    const v = indices[i];
    if (last.has(v)) { total += i - last.get(v); pairs++; }
    last.set(v, i);
  }
  return pairs ? total / pairs : 0;
}

/** Drift de fetch (métrica secundária de relatório): média de |posição da
 * 1ª referência − id do vértice| — o lead-time de prefetch necessário. */
export function firstUseScatter(indices) {
  const first = new Map();
  for (let i = 0; i < indices.length; i++) {
    const v = indices[i];
    if (!first.has(v)) first.set(v, i);
  }
  let total = 0;
  for (const [v, p] of first) total += Math.abs(p - v);
  return first.size ? total / first.size : 0;
}

/**
 * Desperdício de fetch STREAMING (a métrica do gate — sensível à ordem do
 * buffer): simula um consumidor que lê o vertex buffer linearmente e conta
 *, a cada posição do stream, os vértices já carregados mas ainda não
 * referenciados (maxIdSoFar + 1 − distintosSoFar). Sob ordem first-use, o
 * id máximo já referenciado É a contagem de distintos → desperdício = 0
 * EXATO; com ids arbitrários, o desperdício explode a O(n·tris). É o
 * ganho estrito do remap first-use (padrão meshopt optimizeVertexFetch).
 */
export function streamFetchWaste(indices) {
  let maxId = -1;
  const distinct = new Set();
  let waste = 0;
  for (let i = 0; i < indices.length; i++) {
    const v = indices[i];
    distinct.add(v);
    if (v > maxId) maxId = v;
    waste += maxId + 1 - distinct.size;
  }
  return waste;
}

const NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const ATYP = {
  5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array,
  5125: Uint32Array, 5126: Float32Array,
};
const ASIZE = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };

/** Refcount de bufferViews por accessor — defesa contra layouts compartilhados. */
function bufferViewRefCount(json) {
  const rc = new Map();
  for (const a of json.accessors ?? []) {
    if (a.bufferView !== undefined) rc.set(a.bufferView, (rc.get(a.bufferView) ?? 0) + 1);
  }
  return rc;
}

/**
 * Otimiza um GLB com vertex FETCH reorder IN-PLACE (sem alterar tamanho):
 * para cada primitiva elegível, remapeia os vértices em ordem de primeira
 * referência sobre o stream de índices JÁ otimizado pelo Tipsify (a função
 * aplica as duas ondas na ordem correta: cache pós-transform → fetch),
 * reescrevendo os accessors de atributos (POSITION/NORMAL/TEXCOORD_0/...)
 * na nova ordem. Defesas absolutas: primitiva sem índices, modo ≠ 4,
 * atributo com byteStride (interleaved), bufferView compartilhado entre
 * accessors, count ≠ vertexCount — qualquer uma desqualifica o remap da
 * primitiva (índices continuam elegíveis ao Tipsify). Gate anti-regressão:
 * o remap só é aplicado se a localidade média melhorar estritamente.
 * @param {Buffer|Uint8Array} buffer GLB de entrada
 * @param {object} opts { vertexCacheSize = 32, vertexFetch = true }
 * @returns {{ glb: Buffer, report: { ...acmr, fetch: [...], primitivesFetchRemapped } }}
 */
export function optimizeVertexFetchGLB(buffer, { vertexCacheSize = DEFAULT_CACHE_SIZE, vertexFetch = true } = {}) {
  if (!Number.isInteger(vertexCacheSize) || vertexCacheSize < 3 || vertexCacheSize > 256) {
    throw new RangeError('vertexCacheSize precisa ser inteiro em [3, 256]');
  }
  const src = Buffer.from(buffer);
  const g = parseGLB(src);
  const { json, bin } = g;

  const report = {
    primitivesConsidered: 0,
    primitivesOptimized: 0,
    primitivesFetchRemapped: 0,
    vertexCacheSize,
    vertexFetch,
    bytesBefore: g.total,
    bytesAfter: g.total,
    acmr: [],
    fetch: [],
  };

  const viewRC = bufferViewRefCount(json);

  for (const mesh of json.meshes ?? []) {
    for (const prim of mesh.primitives ?? []) {
      if (prim.indices === undefined || (prim.mode ?? 4) !== 4) continue;
      const acc = (json.accessors ?? [])[prim.indices];
      if (!acc || acc.bufferView === undefined) continue;
      const view = (json.bufferViews ?? [])[acc.bufferView];
      if (!view || view.byteStride) continue;
      const Typed = IDX_TYPED[acc.componentType];
      if (!Typed || !acc.count) continue;
      report.primitivesConsidered++;

      const start = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0);
      const n = acc.count;
      const current = new Typed(bin.buffer, bin.byteOffset + start, n);
      const vertexCount = (json.accessors ?? [])[prim.attributes?.POSITION]?.count ?? 0;
      if (!vertexCount) continue;

      // ---- Onda 1: cache pós-transform (Tipsify, gate ACMR estrito) ----
      const before = simulateACMR(current, vertexCacheSize);
      const reordered = tipsify(current, vertexCacheSize);
      const after = simulateACMR(reordered, vertexCacheSize);
      let indexStream = current; // default: stream atual
      if (after < before - MIN_GAIN) {
        const back = new Typed(bin.buffer, bin.byteOffset + start, n);
        for (let i = 0; i < n; i++) back[i] = reordered[i];
        indexStream = reordered;
        report.primitivesOptimized++;
        report.acmr.push({
          mesh: mesh.name ?? '?',
          before: +before.toFixed(4),
          after: +after.toFixed(4),
          gain: +(before - after).toFixed(4),
        });
      }

      // ---- Onda 2: fetch (remap first-use sobre o stream final) ----
      if (!vertexFetch) continue;
      const attrs = Object.entries(prim.attributes ?? {});
      const eligible = attrs.length > 0 && attrs.every(([_, ai]) => {
        const a = (json.accessors ?? [])[ai];
        if (!a || a.bufferView === undefined) return false;
        if (a.byteStride || ((json.bufferViews ?? [])[a.bufferView] ?? {}).byteStride) return false;
        if ((viewRC.get(a.bufferView) ?? 0) !== 1) return false; // compartilhado → não mexe
        if (a.count !== vertexCount) return false;
        return a.bufferView !== acc.bufferView; // atributo nunca é o próprio índice
      });
      if (!eligible) continue;

      const { remap, newIndices, used, oldFromNew } = firstUseRemap(indexStream, vertexCount);
      // Gate anti-regressão pelo DESPERDÍCIO streaming (sensível à ordem do
      // buffer): o remap só vale se reduzir estritamente o desperdício de
      // fetch. meanRefGap é invariante sob renomeação e NÃO entra no gate.
      const wasteBefore = streamFetchWaste(indexStream);
      const wasteAfter = streamFetchWaste(newIndices);
      if (used !== vertexCount || !(wasteAfter < wasteBefore)) continue; // gate estrito

      // reescreve índices remapeados in-place
      const backIdx = new Typed(bin.buffer, bin.byteOffset + start, n);
      for (let i = 0; i < n; i++) backIdx[i] = newIndices[i];

      // reescreve cada atributo na nova ordem (blocos por vértice, tight-packed)
      for (const [_, ai] of attrs) {
        const a = (json.accessors ?? [])[ai];
        const av = (json.bufferViews ?? [])[a.bufferView];
        const Cmp = ATYP[a.componentType];
        if (!Cmp) continue;
        const c = NCOMP[a.type] ?? 1;
        const esz = ASIZE[a.componentType] * c;
        const aStart = (av.byteOffset ?? 0) + (a.byteOffset ?? 0);
        const srcView = new Uint8Array(bin.buffer, bin.byteOffset + aStart, a.count * esz);
        const copy = new Uint8Array(srcView); // snapshot antes de sobrescrever
        for (let v = 0; v < vertexCount; v++) {
          const from = oldFromNew[v] * esz; // a posição nova v recebe o vértice ANTIGO oldFromNew[v]
          srcView.set(copy.subarray(from, from + esz), v * esz);
        }
      }

      report.primitivesFetchRemapped++;
      report.fetch.push({
        mesh: mesh.name ?? '?',
        vertices: vertexCount,
        fetchWasteBefore: wasteBefore,
        fetchWasteAfter: wasteAfter, // 0 por construção sob ordem first-use
        prefetchLead: +firstUseScatter(newIndices).toFixed(3),
        meanRefGap: +meanRefGap(newIndices).toFixed(3), // invariante sob renomeação
      });
    }
  }

  return { glb: Buffer.from(src), report };
}
