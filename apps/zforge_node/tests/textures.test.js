// ZFORGE 3D — Testes: materiais PBR + texturas (PNG, baker)
import test from 'node:test';
import assert from 'node:assert/strict';
import { encodePNG, decodePNG } from '../src/texture/png.js';
import { bakeSet } from '../src/texture/baker.js';
import { PRESETS, listPresets, resolveMaterial, hexToRGB } from '../src/materials/pbr.js';

test('PNG: encode/decode roundtrip pixel a pixel', () => {
  const S = 16;
  const rgba = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) {
    rgba[i * 4] = (i * 7) % 256;
    rgba[i * 4 + 1] = (i * 13) % 256;
    rgba[i * 4 + 2] = (i * 29) % 256;
    rgba[i * 4 + 3] = 255;
  }
  const png = encodePNG(S, S, rgba);
  assert.equal(png.readUInt32BE(0), 0x89504e47);
  const back = decodePNG(png);
  assert.equal(back.width, S);
  assert.equal(back.height, S);
  assert.deepEqual(Buffer.from(back.rgba), Buffer.from(rgba));
});

test('PNG: rejects tamanho inconsistente', () => {
  assert.throws(() => encodePNG(4, 4, new Uint8Array(10)), /esperados/);
});

test('bakeSet: produz 3 PNGs válidos com convenção ORM', () => {
  const set = bakeSet({ preset: 'gold' }, { size: 32, seed: 3 });
  assert.equal(set.size, 32);
  for (const key of ['baseColor', 'normal', 'orm']) {
    const img = decodePNG(set[key]);
    assert.equal(img.width, 32);
    assert.equal(img.height, 32);
  }
  // ouro: B (metallic) ~255; R (AO) <= 255; G (roughness) baixo (~rough .18)
  const orm = decodePNG(set.orm);
  let metalMax = 0, roughSum = 0;
  for (let i = 0; i < orm.width * orm.height; i++) {
    metalMax = Math.max(metalMax, orm.rgba[i * 4 + 2]);
    roughSum += orm.rgba[i * 4 + 1];
  }
  assert.equal(metalMax, 255, 'metallic do gold deveria ser 1.0');
  const roughMean = roughSum / (orm.width * orm.height) / 255;
  assert.ok(roughMean < 0.35, `roughness medio do gold ${roughMean}`);
});

test('bakeSet: determinístico (mesma seed, mesmos bytes)', () => {
  const a = bakeSet({ preset: 'moss' }, { size: 32, seed: 11 });
  const b = bakeSet({ preset: 'moss' }, { size: 32, seed: 11 });
  assert.deepEqual(a.baseColor, b.baseColor);
  assert.deepEqual(a.normal, b.normal);
  const c = bakeSet({ preset: 'moss' }, { size: 32, seed: 12 });
  assert.notDeepEqual(a.baseColor, c.baseColor, 'seed diferente deveria variar');
});

test('bakeSet: normal map centrado (B alto)', () => {
  const set = bakeSet({ preset: 'stone' }, { size: 32 });
  const n = decodePNG(set.normal);
  let bSum = 0;
  for (let i = 0; i < n.width * n.height; i++) bSum += n.rgba[i * 4 + 2];
  assert.ok(bSum / (n.width * n.height) > 200, 'canal B do normal map deveria dominar');
});

test('presets: catálogo completo e em faixa', () => {
  const list = listPresets();
  assert.ok(list.length >= 15);
  for (const p of list) {
    assert.ok(p.metallic >= 0 && p.metallic <= 1);
    assert.ok(p.roughness >= 0 && p.roughness <= 1);
  }
  for (const key of ['moss', 'acid', 'obsidian', 'vine', 'swampRoot', 'gold', 'iron']) {
    assert.ok(PRESETS[key], `preset ${key} ausente`);
  }
});

test('resolveMaterial: preset + override e inline', () => {
  const m = resolveMaterial({ preset: 'acid', roughness: 0.15 });
  assert.equal(m.metallic, PRESETS.acid.metallic);
  assert.equal(m.roughness, 0.15);
  assert.deepEqual(m.emissive, hexToRGB(PRESETS.acid.emissive));
  const inline = resolveMaterial({ baseColor: '#102030', metallic: 0.5 });
  assert.deepEqual(inline.baseColor, hexToRGB('#102030'));
  assert.throws(() => resolveMaterial({ preset: 'naoexiste' }), /desconhecido/);
});
