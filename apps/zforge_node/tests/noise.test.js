// ZFORGE 3D — Testes: PRNG + ruído procedural
import test from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32, hashSeed, rngFromSeed } from '../src/core/prng.js';
import { valueNoise3, fbm3, valueNoise2Tile, fbm2Tile } from '../src/core/noise.js';

test('PRNG determinístico com a mesma seed', () => {
  const a = mulberry32(1234), b = mulberry32(1234);
  for (let i = 0; i < 100; i++) assert.equal(a(), b());
});

test('PRNG em [0,1) e uniforme-ish', () => {
  const r = mulberry32(42);
  let sum = 0, min = 1, max = 0;
  for (let i = 0; i < 10000; i++) {
    const v = r();
    assert.ok(v >= 0 && v < 1);
    sum += v; min = Math.min(min, v); max = Math.max(max, v);
  }
  const mean = sum / 10000;
  assert.ok(Math.abs(mean - 0.5) < 0.02, `media ${mean}`);
  assert.ok(min < 0.01 && max > 0.99);
});

test('hashSeed estável e sensível', () => {
  assert.equal(hashSeed('snaptrap'), hashSeed('snaptrap'));
  assert.notEqual(hashSeed('snaptrap'), hashSeed('snaptrap2'));
});

test('rngFromSeed aceita string e número', () => {
  const a = rngFromSeed('zforge'), b = rngFromSeed('zforge');
  assert.equal(a(), b());
  assert.ok(rngFromSeed(7)() >= 0);
});

test('valueNoise3 determinístico e em [0,1)', () => {
  const v1 = valueNoise3(1.3, 2.7, 0.5, 99);
  assert.equal(v1, valueNoise3(1.3, 2.7, 0.5, 99));
  assert.ok(v1 >= 0 && v1 < 1);
  assert.notEqual(v1, valueNoise3(1.31, 2.7, 0.5, 99));
});

test('fbm3 determinístico, faixa ~[0,1]', () => {
  for (let i = 0; i < 200; i++) {
    const x = i * 0.137, y = i * 0.291, z = i * 0.517;
    const v = fbm3(x, y, z, { octaves: 4, seed: 5 });
    assert.ok(v >= 0 && v <= 1.0001, `fbm fora de faixa: ${v}`);
    assert.equal(v, fbm3(x, y, z, { octaves: 4, seed: 5 }));
  }
});

test('ruído 2D tileável: x == x + period', () => {
  for (const period of [2, 4, 6]) {
    for (let i = 0; i < 20; i++) {
      const x = i * 0.31, y = i * 0.47;
      const a = valueNoise2Tile(x, y, period, 7);
      const b = valueNoise2Tile(x + period, y, period, 7);
      assert.ok(Math.abs(a - b) < 1e-9, `tiling quebrou no periodo ${period}, i=${i}: ${a} != ${b}`);
    }
  }
});

test('fbm2Tile também é tileável', () => {
  const a = fbm2Tile(1.7, 2.3, { period: 4, octaves: 4, seed: 3 });
  const b = fbm2Tile(1.7 + 4, 2.3 + 4, { period: 4, octaves: 4, seed: 3 });
  assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
});
