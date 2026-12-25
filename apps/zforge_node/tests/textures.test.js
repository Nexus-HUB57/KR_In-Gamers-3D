// ZFORGE 3D — Testes: materiais PBR + texturas (PNG, baker, cascade PBR)
import test from 'node:test';
import assert from 'node:assert/strict';
import { encodePNG, decodePNG } from '../src/texture/png.js';
import { bakeSet, f0FromIor } from '../src/texture/baker.js';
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

// ---------------------------------------------------------------------------
// Fase D — cascade PBR (albedo primeiro, MR condicionado, anti-ambiguidade)
// ---------------------------------------------------------------------------

test('f0FromIor: Schlick do KHR_materials_ior (1,5 → 0,04)', () => {
  assert.equal(f0FromIor(1.5), 0.04);
  assert.equal(f0FromIor(2.0), 0.1111);
  assert.throws(() => f0FromIor(0.5), /ior/);
});

test('cascade: albedo puro (idêntico ao bake padrão) e meta com ordem/F0', () => {
  const plain = bakeSet({ preset: 'iron' }, { size: 32, seed: 5 });
  const cascade = bakeSet({ preset: 'iron' }, { size: 32, seed: 5, cascade: true });
  // pureza do albedo ("remove lighting"): mesmo bytes do bake não-cascade
  assert.deepEqual(plain.baseColor, cascade.baseColor);
  assert.equal(cascade.cascade.enabled, true);
  assert.equal(cascade.cascade.f0Dielectric, 0.04);
  assert.deepEqual(cascade.cascade.order, ['albedo', 'normal', 'orm(condicionado ao albedo)']);
  assert.equal(cascade.cascade.albedoPure, true);
});

test('cascade: metalContrast=0 mantém ORM.B uniforme; >0 varia por texel', () => {
  const mat = resolveMaterial({ preset: 'iron' });
  const flat = decodePNG(bakeSet({ preset: 'iron' }, { size: 32, seed: 7, cascade: true, metalContrast: 0 }).orm);
  const bsFlat = new Set();
  for (let i = 0; i < flat.width * flat.height; i++) bsFlat.add(flat.rgba[i * 4 + 2]);
  assert.equal(bsFlat.size, 1, 'metalContrast=0 deveria dar peso metálico uniforme');
  assert.equal([...bsFlat][0], Math.round(mat.metallic * 255));

  const worn = decodePNG(bakeSet({ preset: 'iron' }, { size: 32, seed: 7, cascade: true, metalContrast: 0.5 }).orm);
  const bsWorn = new Set();
  for (let i = 0; i < worn.width * worn.height; i++) bsWorn.add(worn.rgba[i * 4 + 2]);
  assert.ok(bsWorn.size > 1, 'metalContrast>0 deveria variar o peso metálico por texel');
});

test('cascade: roughness condicionada ao albedo difere do bake plano e é determinística', () => {
  const plain = decodePNG(bakeSet({ preset: 'stone' }, { size: 32, seed: 9 }).orm);
  const casc = decodePNG(bakeSet({ preset: 'stone' }, { size: 32, seed: 9, cascade: true }).orm);
  let sumPlain = 0, sumCasc = 0;
  const n = plain.width * plain.height;
  for (let i = 0; i < n; i++) { sumPlain += plain.rgba[i * 4 + 1]; sumCasc += casc.rgba[i * 4 + 1]; }
  assert.notEqual(sumPlain, sumCasc, 'lumContrast deveria deslocar a roughness média');
  const again = decodePNG(bakeSet({ preset: 'stone' }, { size: 32, seed: 9, cascade: true }).orm);
  assert.deepEqual(Buffer.from(casc.rgba), Buffer.from(again.rgba));
});

test('cascade: parâmetros fora da faixa são rejeitados', () => {
  assert.throws(() => bakeSet({ preset: 'moss' }, { size: 32, cascade: true, ior: 0.5 }), /ior/);
  assert.throws(() => bakeSet({ preset: 'moss' }, { size: 32, cascade: true, metalContrast: 1.5 }), /metalContrast/);
  assert.throws(() => bakeSet({ preset: 'moss' }, { size: 32, cascade: true, lumContrast: -1 }), /lumContrast/);
});

// ---------------------------------------------------------------------------
// Próxima onda — cascade PBR POR PARTES (MVPainter: segmentação condiciona o MR)
// ---------------------------------------------------------------------------
import { bakeParts, hashPartId } from '../src/texture/baker.js';

test('hashPartId: FNV-1a determinístico, sensível ao partId', () => {
  assert.equal(hashPartId('hull'), hashPartId('hull'));
  assert.notEqual(hashPartId('hull'), hashPartId('turret'));
  assert.equal(typeof hashPartId(42), 'number');
});

test('bakeParts: cascade por parte com seed determinística por partId', () => {
  const parts = [
    { partId: 'hull', preset: 'gold' },
    { partId: 'turret', preset: 'gold' },
  ];
  const r1 = bakeParts(parts, { size: 32, seedBase: 7 });
  const r2 = bakeParts(parts, { size: 32, seedBase: 7 });
  assert.equal(r1.parts.length, 2);
  assert.equal(r1.report.parts, 2);
  // mesmos partIds + seedBase → mesmos seeds E mesmos bytes (determinismo)
  for (let i = 0; i < 2; i++) {
    assert.equal(r1.parts[i].seedUsed, r2.parts[i].seedUsed);
    assert.equal(r1.parts[i].seedUsed, (7 + hashPartId(parts[i].partId)) >>> 0);
    assert.deepEqual(Buffer.from(r1.parts[i].set.baseColor), Buffer.from(r2.parts[i].set.baseColor));
    assert.equal(r1.parts[i].set.cascade.partAware, true);
    assert.equal(r1.parts[i].set.cascade.partId, parts[i].partId);
  }
  // partes distintas → seeds distintas → texturas distintas (mesmo preset)
  assert.notEqual(r1.parts[0].seedUsed, r1.parts[1].seedUsed);
  assert.notDeepEqual(Buffer.from(r1.parts[0].set.baseColor), Buffer.from(r1.parts[1].set.baseColor));
});

test('bakeParts: overrides por parte condicionam o MR ANTES da cascata (ReMeDi por parte)', () => {
  const base = bakeParts([{ partId: 'a', preset: 'gold' }], { size: 32 });
  const mod = bakeParts([{ partId: 'a', preset: 'gold', overrides: { roughness: 1.0 } }], { size: 32 });
  // mesmo partId, mesmo seed — mas o override muda o material → bytes divergem
  assert.equal(base.parts[0].seedUsed, mod.parts[0].seedUsed);
  assert.notDeepEqual(Buffer.from(base.parts[0].set.orm), Buffer.from(mod.parts[0].set.orm));
  // cascata continua ativa nas duas
  assert.equal(mod.parts[0].set.cascade.enabled, true);
});

test('bakeParts: rejeita lista vazia e parte sem partId', () => {
  assert.throws(() => bakeParts([], {}), /não vazia/);
  assert.throws(() => bakeParts([{ preset: 'gold' }], {}), /partId/);
  assert.throws(() => bakeParts([{ partId: '', preset: 'gold' }], {}), /partId/);
});
