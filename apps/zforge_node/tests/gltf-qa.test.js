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
