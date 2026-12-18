// ZFORGE 3D — Testes: primitivas (contagens, limites, winding)
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  plane, box, uvSphere, cylinder, cone, capsule, torus, lathe, fixWinding,
} from '../src/geometry/primitives.js';
import { Mesh } from '../src/core/mesh.js';

/** Volume assinado (teorema da divergência) — >0 = faces para fora. */
function signedVolume(mesh) {
  const { positions: p, indices: idx } = mesh;
  let v = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    v += (p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) -
      p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) +
      p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])) / 6;
  }
  return v;
}

test('box: 24 vértices, 12 triângulos, limites corretos', () => {
  const m = box({ w: 2, h: 3, d: 4 });
  assert.equal(m.vertexCount, 24);
  assert.equal(m.triCount, 12);
  const b = m.computeBounds();
  assert.deepEqual(b.min, [-1, -1.5, -2]);
  assert.deepEqual(b.max, [1, 1.5, 2]);
});

test('esfera: contagens UV e raio exato', () => {
  const m = uvSphere({ r: 0.5, widthSeg: 8, heightSeg: 4 });
  assert.equal(m.vertexCount, (8 + 1) * (4 + 1));
  assert.equal(m.triCount, 8 * 4 * 2);
  for (let i = 0; i < m.positions.length; i += 3) {
    const d = Math.hypot(m.positions[i], m.positions[i + 1], m.positions[i + 2]);
    assert.ok(Math.abs(d - 0.5) < 1e-6, `vertice fora do raio: ${d}`);
  }
});

test('esfera: normais apontam para fora', () => {
  const m = uvSphere({ r: 1, widthSeg: 12, heightSeg: 6 });
  let outward = 0;
  for (let i = 0; i < m.vertexCount; i++) {
    const dot = m.normals[i * 3] * m.positions[i * 3] +
      m.normals[i * 3 + 1] * m.positions[i * 3 + 1] +
      m.normals[i * 3 + 2] * m.positions[i * 3 + 2];
    if (dot > 0.9) outward++;
  }
  assert.ok(outward > m.vertexCount * 0.95, `apenas ${outward}/${m.vertexCount} normais para fora`);
});

test('cilindro: contagens com e sem tampas, volume positivo', () => {
  const m = cylinder({ rTop: 0.5, rBot: 0.5, h: 1, radial: 6, capTop: true, capBot: true });
  assert.equal(m.triCount, 6 * 2 + 6 + 6);
  assert.ok(signedVolume(m) > 0, 'cilindro com winding invertido');
  const open = cylinder({ radial: 6, capTop: false, capBot: false });
  assert.equal(open.triCount, 12);
});

test('cone: 1 + (n+1) + 1 + (n+1) vértices, volume positivo', () => {
  const m = cone({ r: 0.5, h: 1, radial: 6 });
  assert.equal(m.vertexCount, 1 + 7 + 1 + 7);
  assert.ok(signedVolume(m) > 0);
});

test('cápsula (lathe): sólido fechado com volume positivo', () => {
  const m = capsule({ r: 0.3, h: 1.2, radial: 10 });
  assert.ok(signedVolume(m) > 0, 'cápsula com winding invertido');
  const b = m.computeBounds();
  assert.ok(Math.abs(b.size[1] - 1.2) < 1e-6, `altura ${b.size[1]}`);
});

test('torus: contagens e volume positivo', () => {
  const m = torus({ r: 0.5, tube: 0.15, radialSeg: 10, tubeSeg: 6 });
  assert.equal(m.vertexCount, (10 + 1) * (6 + 1));
  assert.ok(signedVolume(m) > 0);
});

test('lathe: perfil de baixo para cima gera winding para fora (fixWinding)', () => {
  const m = lathe({ profile: [[0.2, -0.5], [0.5, 0], [0.2, 0.5]], radial: 8 });
  assert.ok(signedVolume(m) > 0);
  // perfil invertido também sai correto (auto-fix)
  const inv = lathe({ profile: [[0.2, 0.5], [0.5, 0], [0.2, -0.5]], radial: 8 });
  assert.ok(signedVolume(inv) > 0, 'fixWinding falhou no perfil invertido');
});

test('plane: CCW visto de cima (normal +Y)', () => {
  const m = plane({ w: 1, d: 1, seg: 2 });
  assert.equal(m.vertexCount, 9);
  assert.equal(m.triCount, 8);
  assert.ok(m.normals[1] > 0.99);
});

test('fixWinding inverte malha negativa', () => {
  const m = box({ w: 1, h: 1, d: 1 });
  const volBefore = signedVolume(m);
  for (let t = 0; t < m.indices.length; t += 3) {
    const tmp = m.indices[t + 1]; m.indices[t + 1] = m.indices[t + 2]; m.indices[t + 2] = tmp;
  }
  assert.ok(signedVolume(m) < 0);
  fixWinding(m);
  assert.ok(signedVolume(m) > 0);
  assert.equal(volBefore, signedVolume(m));
});

test('Mesh: merge, clone e hash determinístico', () => {
  const a = box({ w: 1, h: 1, d: 1 });
  const h1 = a.hash();
  assert.equal(a.hash(), h1);
  const c = a.clone();
  c.transform({ position: [5, 0, 0] });
  assert.equal(c.vertexCount, a.vertexCount);
  const m = new Mesh('m').merge(a).merge(c);
  assert.equal(m.triCount, a.triCount * 2);
  assert.notEqual(a.hash(), m.hash());
});
