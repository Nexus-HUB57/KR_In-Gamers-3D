// ZFORGE 3D — Testes: QA nativa de GLB (validador estrutural + otimizador Tipsify)
import test from 'node:test';
import assert from 'node:assert/strict';
import { compileSpecToGLB } from '../src/spec/compiler.js';
import { validateGLB } from '../src/import/validate.js';
import { optimizeGLB, simulateACMR, tipsify, DEFAULT_CACHE_SIZE } from '../src/export/optimize.js';
import { parseGLB, readAccessor } from '../src/import/gltf.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const snaptrap = JSON.parse(readFileSync(fileURLToPath(new URL('../examples/snaptrap.spec.json', import.meta.url)), 'utf8'));

test('simulateACMR: pior caso 3.0 sem cache, reuso reduz misses', () => {
  // índices em ordem pior-caso: cada tri usa 3 vértices novos
  const worst = [];
  for (let i = 0; i < 30; i++) worst.push(i, i + 30, i + 60);
  const acmrWorst = simulateACMR(Uint32Array.from(worst), 32);
  assert.equal(Math.round(acmrWorst * 1000) / 1000, 3.0);
  // tris que reutilizam o mesmo vértice têm ACMR ≤ 1 (3 misses, 3 tris)
  const reuse = Uint32Array.from([0, 1, 2, 0, 1, 2, 0, 1, 2]);
  assert.ok(simulateACMR(reuse, 32) <= 1.0);
});

/** Malha-cadeia (tri i usa i, i+1, i+2 — ACMR ótimo ≈ 1.0) emitida por
 * classes de resíduo: vizinhos de cadeia ficam separados por `stride`
 * tris — com stride > cacheSize, todo vértice reusado já foi evitado →
 * ACMR de entrada = 3.0 e Tipsify deve recuperar ~1.0. */
function chainMeshScattered(nTris = 1600, stride = 40) {
  const order = [];
  for (let r = 0; r < stride; r++) {
    for (let i = r; i < nTris; i += stride) order.push(i);
  }
  const idx = new Uint32Array(nTris * 3);
  order.forEach((t, o) => { idx[o * 3] = t; idx[o * 3 + 1] = t + 1; idx[o * 3 + 2] = t + 2; });
  return idx;
}

test('tipsify: mesma multiset de índices e ACMR melhora na malha-cadeia espalhada', () => {
  const idx = chainMeshScattered();
  const out = tipsify(idx, DEFAULT_CACHE_SIZE);
  assert.equal(out.length, idx.length);
  const sumA = [...idx].sort((a, b) => a - b).join(',');
  const sumB = [...out].sort((a, b) => a - b).join(',');
  assert.equal(sumA, sumB, 'tipsify só reordena — multiset preservada');
  const before = simulateACMR(idx, DEFAULT_CACHE_SIZE);
  const after = simulateACMR(out, DEFAULT_CACHE_SIZE);
  assert.ok(before > 2.5, `entrada deveria ser quase pior caso: ${before}`);
  assert.ok(after < before - 0.5, `ACMR ${before} -> ${after} deveria melhorar muito`);
});

test('validateGLB: asset nativo (snaptrap) é válido, com stats completos', () => {
  const glb = compileSpecToGLB(snaptrap, {}).glb;
  const r = validateGLB(glb);
  assert.equal(r.valid, true, `erros: ${JSON.stringify(r.errors)}`);
  assert.deepEqual(r.warnings, []);
  assert.ok(r.stats.tris > 0);
  assert.ok(r.stats.meshes >= 1);
  assert.ok(r.stats.binBytes > 0);
});

test('validateGLB: contêiner corrompido é rejeitado com erro claro', () => {
  const glb = compileSpecToGLB(snaptrap, {}).glb;
  const buf = Buffer.from(glb);
  buf.writeUInt32LE(0x12345678, 0);
  const r = validateGLB(buf);
  assert.equal(r.valid, false);
  assert.ok(r.errors[0].includes('contêiner'));
});

test('validateGLB: POSITION sem min/max e contagem/índice divergente viram ERRO', () => {
  const glb = compileSpecToGLB(snaptrap, {}).glb;
  const g = parseGLB(glb);
  // corrompe o JSON: POSITION sem min/max e count menor que o indexado —
  // dispara regra 13 (min/max), regra 16 (contagem divergente) e range de índices
  const prim = g.json.meshes[0].primitives[0];
  const posIdx = prim.attributes.POSITION;
  delete g.json.accessors[posIdx].min;
  delete g.json.accessors[posIdx].max;
  g.json.accessors[posIdx].count = 1;
  // remonta o GLB manualmente (mesmo layout do exportador)
  const jsonStr = JSON.stringify(g.json);
  const pad = (4 - (jsonStr.length % 4)) % 4;
  const jsonBuf = Buffer.from(jsonStr + ' '.repeat(pad), 'utf8');
  const total = 12 + 8 + jsonBuf.length + 8 + g.bin.length;
  const out = Buffer.alloc(total);
  let o = 0;
  out.writeUInt32LE(0x46546c67, o); o += 4;
  out.writeUInt32LE(2, o); o += 4;
  out.writeUInt32LE(total, o); o += 4;
  out.writeUInt32LE(jsonBuf.length, o); o += 4;
  out.writeUInt32LE(0x4e4f534a, o); o += 4;
  jsonBuf.copy(out, o); o += jsonBuf.length;
  out.writeUInt32LE(g.bin.length, o); o += 4;
  out.writeUInt32LE(0x004e4942, o); o += 4;
  g.bin.copy(out, o);

  const r = validateGLB(out);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.includes('min/max')), `sem erro de min/max: ${JSON.stringify(r.errors)}`);
  assert.ok(r.errors.some((e) => e.includes('regra 16')), `sem erro de regra 16: ${JSON.stringify(r.errors)}`);
});

test('optimizeGLB: aplica Tipsify só quando ACMR melhora, saída permanece válida', () => {
  const glb = compileSpecToGLB(snaptrap, {}).glb;
  const { glb: out, report } = optimizeGLB(glb, {});
  assert.equal(out.length, glb.length, 'tamanho in-place deve ser preservado');
  assert.equal(report.bytesAfter, report.bytesBefore);
  assert.ok(report.primitivesConsidered > 0);
  for (const e of report.acmr) {
    assert.ok(e.after < e.before, `ACMR não melhorou em ${e.mesh}: ${e.before} -> ${e.after}`);
  }
  // validade pós-otimização
  const v = validateGLB(out);
  assert.equal(v.valid, true, `saída inválida: ${JSON.stringify(v.errors)}`);
  // contadores idênticos ao original
  const before = parseGLB(glb);
  const after = parseGLB(out);
  const trisOf = (g) => {
    const prim = g.json.meshes[0].primitives[0];
    return readAccessor(g, prim.indices).length;
  };
  assert.equal(trisOf(before), trisOf(after));
  // determinismo: rodar duas vezes produz bytes iguais
  const twice = optimizeGLB(glb, {});
  assert.deepEqual([...out], [...twice.glb]);
});

test('optimizeGLB: vertexCacheSize fora da faixa é rejeitado', () => {
  const glb = compileSpecToGLB(snaptrap, {}).glb;
  assert.throws(() => optimizeGLB(glb, { vertexCacheSize: 1 }), /vertexCacheSize/);
  assert.throws(() => optimizeGLB(glb, { vertexCacheSize: 512 }), /vertexCacheSize/);
});

// ---------------------------------------------------------------------------
// Próxima onda — vertex FETCH reorder (remap first-use pós-Tipsify)
// ---------------------------------------------------------------------------
import { firstUseRemap, meanRefGap, firstUseScatter, streamFetchWaste, optimizeVertexFetchGLB } from '../src/export/optimize.js';

test('firstUseRemap: mapeamento first-use correto e 1ªs referências MONOTÔNICAS', () => {
  const idx = Uint32Array.from([7, 3, 7, 3, 5, 3]); // 7 primeiro → 7 vira 0
  const { remap, newIndices, used } = firstUseRemap(idx, 8);
  assert.equal(used, 3); // 7, 3, 5 referenciados
  assert.deepEqual([...newIndices], [0, 1, 0, 1, 2, 1]);
  assert.equal(remap[7], 0); assert.equal(remap[3], 1); assert.equal(remap[5], 2);
  assert.equal(remap[0], UNMAPPED_CHECK); // vértice não referenciado fica sentinel
  // invariantes reais: 1ªs referências MONOTÔNICAS (ordem do buffer = ordem
  // da 1ª referência) e posições não-idênticas (a 1ª ref do novo id k cai
  // onde o uso acontece, não em k — o drift residual é o lead-time de prefetch)
  const firstPos = new Map();
  newIndices.forEach((v, i) => { if (!firstPos.has(v)) firstPos.set(v, i); });
  const order = [...firstPos.entries()].sort((a, b) => a[1] - b[1]).map((e) => e[0]);
  assert.deepEqual(order, [...order].sort((a, b) => a - b), '1ªs referências em ordem crescente de id');
  assert.equal(firstUseScatter(newIndices) < firstUseScatter(idx), true);
});
const UNMAPPED_CHECK = 0xffffffff;

test('fetch: waste streaming = 0 sob first-use (propriedade exata); remap zera stream permutado', () => {
  const idx = chainMeshScattered(); // resíduo 40 > cache 32
  const tips = tipsify(idx, DEFAULT_CACHE_SIZE);
  const { newIndices } = firstUseRemap(tips, 1600 + 2);
  // invariância (propriedade matemática): renomear não muda posições
  assert.equal(meanRefGap(newIndices), meanRefGap(tips));
  // propriedade first-use EXATA: desperdício streaming = 0 após o remap
  assert.equal(streamFetchWaste(newIndices), 0);
  // stream deliberadamente permutado (stride-7 nos ids): waste explode,
  // o remap zera — o ganho estrito que o gate exige
  const perm = new Uint32Array(1600 + 2);
  let next = 0;
  for (let r = 0; r < 7; r++) for (let v = r; v < 1600 + 2; v += 7) perm[v] = next++;
  const permuted = new Uint32Array(tips.length);
  for (let i = 0; i < tips.length; i++) permuted[i] = perm[tips[i]];
  const wastePermuted = streamFetchWaste(permuted);
  assert.ok(wastePermuted > 0, `permutado tem desperdício: ${wastePermuted}`);
  const { newIndices: fixed } = firstUseRemap(permuted, 1600 + 2);
  assert.equal(streamFetchWaste(fixed), 0);
  // drift de prefetch (métrica secundária) também cai na malha permutada
  assert.ok(firstUseScatter(fixed) < firstUseScatter(permuted));
});

/** GLB com vértices deliberadamente embaralhados (permutação determinística
 * stride-7) — reconstrói o contêiner com o mesmo layout do exportador. */
function shuffledGLB(glb0) {
  const g = parseGLB(glb0);
  const prim = g.json.meshes[0].primitives[0];
  const n = g.json.accessors[prim.attributes.POSITION].count;
  const perm = new Uint32Array(n); // old -> new
  let next = 0;
  for (let r = 0; r < 7; r++) for (let v = r; v < n; v += 7) perm[v] = next++;
  for (const key of Object.keys(prim.attributes)) {
    const a = g.json.accessors[prim.attributes[key]];
    const view = g.json.bufferViews[a.bufferView];
    const start = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const esz = Math.floor(view.byteLength / n);
    const src = new Uint8Array(g.bin.buffer, g.bin.byteOffset + start, n * esz);
    const snap = new Uint8Array(src);
    for (let v = 0; v < n; v++) src.set(snap.subarray(perm[v] * esz, perm[v] * esz + esz), v * esz);
  }
  const ia = g.json.accessors[prim.indices];
  const iview = g.json.bufferViews[ia.bufferView];
  const istart = (iview.byteOffset ?? 0) + (ia.byteOffset ?? 0);
  // respeita o componentType do exportador (5123 = Uint16 p/ low-poly)
  const IdxT = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array }[ia.componentType];
  const idx = new IdxT(g.bin.buffer, g.bin.byteOffset + istart, ia.count);
  for (let i = 0; i < ia.count; i++) idx[i] = perm[idx[i]];
  const jsonStr = JSON.stringify(g.json);
  // pad por BYTES (mesma regra do exportador — chunk JSON a múltiplo de 4)
  const byteLen = Buffer.byteLength(jsonStr, 'utf8');
  const pad = (4 - (byteLen % 4)) % 4;
  const jsonBuf = Buffer.from(jsonStr + ' '.repeat(pad), 'utf8');
  const total = 12 + 8 + jsonBuf.length + 8 + g.bin.length;
  const out = Buffer.alloc(total);
  let o = 0;
  out.writeUInt32LE(0x46546c67, o); o += 4;
  out.writeUInt32LE(2, o); o += 4;
  out.writeUInt32LE(total, o); o += 4;
  out.writeUInt32LE(jsonBuf.length, o); o += 4;
  out.writeUInt32LE(0x4e4f534a, o); o += 4;
  jsonBuf.copy(out, o); o += jsonBuf.length;
  out.writeUInt32LE(g.bin.length, o); o += 4;
  out.writeUInt32LE(0x004e4942, o); o += 4;
  g.bin.copy(out, o);
  return out;
}

test('optimizeVertexFetchGLB: remap in-place byte-preservado, triângulos/min-max/validade preservados', () => {
  const glbShuffled = shuffledGLB(compileSpecToGLB(snaptrap, {}).glb);
  const gS = parseGLB(glbShuffled);
  const pS = gS.json.meshes[0].primitives[0];
  assert.ok(streamFetchWaste(readAccessor(gS, pS.indices)) > 0, 'embaralhado tem desperdício de fetch');

  const b = optimizeVertexFetchGLB(glbShuffled, { vertexFetch: true });
  assert.equal(b.glb.length, glbShuffled.length, 'in-place: bytes preservados');
  assert.equal(b.report.bytesAfter, b.report.bytesBefore);
  assert.ok(b.report.primitivesFetchRemapped >= 1, `fetch remapped: ${b.report.primitivesFetchRemapped}`);
  for (const f of b.report.fetch) {
    assert.ok(f.fetchWasteAfter < f.fetchWasteBefore, `waste ${f.fetchWasteBefore} -> ${f.fetchWasteAfter}`);
    assert.equal(f.fetchWasteAfter, 0, 'ordem first-use zera o desperdício');
    assert.ok(f.vertices > 0);
  }
  // geometria idêntica: os ids mudam com o remap, então a igualdade tem que
  // ser SEMÂNTICA — multiset de triângulos por VALORES de POSITION (ordem
  // dos vértices preservada dentro de cada triângulo pelas duas ondas)
  const g0 = parseGLB(glbShuffled); const g1 = parseGLB(b.glb);
  assert.equal(g0.json.meshes.length, g1.json.meshes.length);
  for (let m = 0; m < g0.json.meshes.length; m++) {
    const p0 = g0.json.meshes[m].primitives[0]; const p1 = g1.json.meshes[m].primitives[0];
    const tri0 = readAccessor(g0, p0.indices); const tri1 = readAccessor(g1, p1.indices);
    const pos0 = readAccessor(g0, p0.attributes.POSITION); // flat [x,y,z, x,y,z, ...]
    const pos1 = readAccessor(g1, p1.attributes.POSITION);
    const key = (t, pos, v) => `${pos[v * 3]},${pos[v * 3 + 1]},${pos[v * 3 + 2]}`;
    const canon = (t, pos) => {
      const tris = [];
      for (let i = 0; i < t.length; i += 3) {
        tris.push([key(t, pos, t[i]), key(t, pos, t[i + 1]), key(t, pos, t[i + 2])].join('|'));
      }
      return tris.sort().join(',');
    };
    assert.equal(canon(tri0, pos0), canon(tri1, pos1), 'mesmos triângulos por GEOMETRIA (valores de POSITION)');
    // POSITION min/max estáveis (mesmo conjunto de vértices, nova ordem)
    const a0 = g0.json.accessors[p0.attributes.POSITION]; const a1 = g1.json.accessors[p1.attributes.POSITION];
    assert.deepEqual(a1.min, a0.min); assert.deepEqual(a1.max, a0.max);
    assert.equal(a1.count, a0.count);
  }
  // validador estrutural continua aprovando o resultado
  assert.equal(validateGLB(b.glb).valid, true);
});

test('optimizeVertexFetchGLB: vertexFetch=false desliga a onda 2 (comportamento Fase C puro)', () => {
  const glb0 = compileSpecToGLB(snaptrap, {}).glb;
  const b = optimizeVertexFetchGLB(glb0, { vertexFetch: false });
  assert.equal(b.report.primitivesFetchRemapped, 0);
  assert.deepEqual(b.report.fetch, []);
  assert.equal(b.glb.length, glb0.length);
});
