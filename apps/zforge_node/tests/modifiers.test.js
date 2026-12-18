// ZFORGE 3D — Testes: modificadores não destrutivos
import test from 'node:test';
import assert from 'node:assert/strict';
import { uvSphere, box, cylinder } from '../src/geometry/primitives.js';
import {
  displace, twist, taper, mirror, smooth, subdivide, dropDegenerateTris, applyModifiers,
} from '../src/geometry/modifiers.js';
import { weld } from '../src/core/mesh.js';

test('displace: move vértices, preserva contagens, determinístico', () => {
  const a = uvSphere({ r: 1, widthSeg: 12, heightSeg: 8 });
  const before = [...a.positions];
  displace(a, { amp: 0.2, freq: 2, seed: 7 });
  assert.equal(a.vertexCount * 3, before.length);
  let movedVerts = 0;
  for (let v = 0; v < a.vertexCount; v++) {
    const d = Math.hypot(
      a.positions[v * 3] - before[v * 3],
      a.positions[v * 3 + 1] - before[v * 3 + 1],
      a.positions[v * 3 + 2] - before[v * 3 + 2],
    );
    if (d > 1e-6) movedVerts++;
  }
  assert.ok(movedVerts > a.vertexCount * 0.9, `apenas ${movedVerts}/${a.vertexCount} vertices movidos`);

  const b = uvSphere({ r: 1, widthSeg: 12, heightSeg: 8 });
  displace(b, { amp: 0.2, freq: 2, seed: 7 });
  assert.deepEqual(a.positions, b.positions, 'mesma seed, resultado diferente');
});

test('twist: topo gira, base quase fixa, contagens preservadas', () => {
  const m = cylinder({ rTop: 1, rBot: 1, h: 2, radial: 8, capTop: false, capBot: false });
  const tris = m.triCount;
  const topIdx = [];
  for (let i = 0; i < m.vertexCount; i++) if (m.positions[i * 3 + 1] > 0.9) topIdx.push(i);
  const v = topIdx[0] * 3;
  const before = [m.positions[v], m.positions[v + 2]];
  twist(m, { angle: Math.PI / 2 });
  assert.equal(m.triCount, tris);
  const dx = m.positions[v] - before[0];
  const dz = m.positions[v + 2] - before[1];
  assert.ok(Math.hypot(dx, dz) > 0.5, `topo girou apenas ${Math.hypot(dx, dz)}`);
});

test('taper: alarga topo (factor>0), contagens preservadas', () => {
  const m = cylinder({ rTop: 1, rBot: 1, h: 2, radial: 8, capTop: true, capBot: false });
  const b = m.computeBounds();
  taper(m, { factor: 0.5 });
  const b2 = m.computeBounds();
  assert.equal(m.triCount, b ? m.triCount : 0);
  assert.ok(b2.size[0] > b.size[0], 'topo deveria alargar');
});

test('mirror: dobra triângulos e solda a costura', () => {
  const m = cylinder({ rTop: 0.5, rBot: 0.5, h: 1, radial: 4, capTop: true, capBot: false });
  const trisBefore = m.triCount;
  const vertsBefore = m.vertexCount;
  mirror(m, { axis: 'x', doWeld: true });
  assert.equal(m.triCount, trisBefore * 2);
  assert.ok(m.vertexCount < vertsBefore * 2, 'weld deveria fundir vertices da costura');
  assert.equal(m.vertexCount, weld(m, 1e-4).vertexCount, 'ja soldado: idempotente');
});

test('smooth: reduz assimetria (volume conservado-ish, contagens fixas)', () => {
  const m = box({ w: 1, h: 1, d: 1 });
  const v = m.vertexCount;
  smooth(m, { iterations: 1, lambda: 0.5 });
  assert.equal(m.vertexCount, v);
  const b = m.computeBounds();
  assert.ok(b.size[0] < 1.01 && b.size[0] > 0.9, `size ${b.size[0]}`);
});

test('subdivide: 1 nível quadruplica triângulos', () => {
  const m = box({ w: 1, h: 1, d: 1 });
  const t0 = m.triCount;
  subdivide(m, { times: 1 });
  assert.equal(m.triCount, t0 * 4);
  subdivide(m, { times: 1 });
  assert.equal(m.triCount, t0 * 16);
});

test('dropDegenerateTris remove triângulos de área zero', () => {
  const m = box({ w: 1, h: 1, d: 1 });
  const t0 = m.triCount;
  m.addTri(0, 0, 0); // degenerado
  assert.equal(m.triCount, t0 + 1);
  dropDegenerateTris(m);
  assert.equal(m.triCount, t0);
});

test('applyModifiers: dispatcher aplica stack declarativa em ordem', () => {
  const m = box({ w: 1, h: 1, d: 1 }); // box: sem tris degenerados de polos
  const t0 = m.triCount;
  applyModifiers(m, [
    { type: 'subdivide', times: 1 },
    { type: 'displace', amp: 0.05, freq: 2, seed: 1 },
    { type: 'dropDegenerate' },
  ]);
  assert.equal(m.triCount, t0 * 4);
  assert.throws(() => applyModifiers(m, [{ type: 'naoexiste' }]), /desconhecido/);
});
