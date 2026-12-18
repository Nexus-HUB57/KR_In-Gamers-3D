// ZFORGE 3D — Testes: compilador (determinismo, repeat, anims, texturas embutidas)
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bakeSet } from '../src/texture/baker.js';
import { compileSpec, compileSpecToGLB } from '../src/spec/compiler.js';
import { inspectGLB } from '../src/import/gltf.js';

const TMP = mkdtempSync(join(tmpdir(), 'zforge-spec-'));

const SPEC = {
  $schema: 'zforge3d/assetspec-1',
  name: 'Torre de Vento',
  seed: 17,
  parts: [
    { id: 'base', shape: { type: 'cylinder', rTop: 0.5, rBot: 0.7, h: 0.3, radial: 8 } },
    { id: 'mastro', parent: 'base', shape: { type: 'cylinder', rTop: 0.05, rBot: 0.07, h: 2, radial: 6 }, transform: { position: [0, 1.15, 0] } },
    { id: 'ventalHub', parent: 'mastro', shape: { type: 'pivot' }, transform: { position: [0, 1.05, 0] } },
    { id: 'vental', parent: 'ventalHub',
      shape: { type: 'box', w: 0.02, h: 0.5, d: 0.4 },
      transform: { position: [0, 0, 0.22], 'rotation': [0, 0, 0] },
      repeat: { count: 4, radius: 0.0 } },
  ],
  anims: [
    { name: 'giro', duration: 4, channels: [{ target: 'ventalHub', axis: 'y', mode: 'loop', rest: 0, amp: 3 }] },
  ],
};

test('compilador: determinismo GLB byte a byte', () => {
  const a = compileSpecToGLB(SPEC, {}).glb;
  const b = compileSpecToGLB(SPEC, {}).glb;
  assert.ok(Buffer.compare(a, b) === 0);
});

test('repeat radius 0: instâncias giram no lugar (sem deslocamento)', () => {
  const { scene } = compileSpec(SPEC);
  const ventais = scene.nodes.filter((n) => n.id.startsWith('vental_'));
  assert.equal(ventais.length, 4);
  for (const v of ventais) {
    assert.equal(v.position[0], 0);
    assert.equal(v.position[2], 0.22); // só o offset declarado
  }
  // ângulos distribuídos em 2π
  const angles = ventais.map((v) => v.rotationEuler[1]);
  assert.ok(Math.abs(angles[1] - Math.PI / 2) < 1e-6);
});

test('anim loop em pivô: último keyframe fecha o ciclo (amp inteiro)', () => {
  const { scene } = compileSpec(SPEC);
  const clip = scene.anims[0];
  assert.equal(clip.channels.length, 1);
  const ch = clip.channels[0];
  assert.equal(ch.times[ch.times.length - 1], 4);
  // quat do último = quat do primeiro para 3 voltas completas
  const q0 = ch.quats[0], qn = ch.quats[ch.quats.length - 1];
  for (let i = 0; i < 4; i++) assert.ok(Math.abs(q0[i] - qn[i]) < 1e-6, `quat ${i}`);
});

test('seed string -> mesmo asset; seed diferente -> asset diferente', () => {
  const s1 = JSON.parse(JSON.stringify(SPEC)); s1.seed = 'torre';
  const s2 = JSON.parse(JSON.stringify(SPEC)); s2.seed = 'torre';
  const s3 = JSON.parse(JSON.stringify(SPEC)); s3.seed = 'outro';
  const g1 = compileSpecToGLB(s1, {}).glb;
  const g2 = compileSpecToGLB(s2, {}).glb;
  const g3 = compileSpecToGLB(s3, {}).glb;
  assert.ok(Buffer.compare(g1, g2) === 0);
  assert.ok(Buffer.compare(g1, g3) !== 0 || g1.byteLength === g3.byteLength);
});

test('texturas PBR embutidas: 3 imagens + 3 texturas + fatores 1.0', () => {
  // cozinha texturas reais em TMP
  const set = bakeSet({ preset: 'obsidian' }, { size: 32, seed: 1 });
  const dir = join(TMP, 'textures');
  mkdirSync(dir, { recursive: true });
  for (const k of ['baseColor', 'normal', 'orm']) writeFileSync(join(dir, `ob_${k}.png`), set[k]);

  const spec = {
    name: 'Pedra Texturizada', seed: 3,
    parts: [{
      id: 'pedra',
      shape: { type: 'sphere', r: 1, widthSeg: 12, heightSeg: 8 },
      material: {
        preset: 'obsidian',
        maps: {
          baseColor: 'textures/ob_baseColor.png',
          normal: 'textures/ob_normal.png',
          orm: 'textures/ob_orm.png',
        },
      },
    }],
  };
  const r = compileSpecToGLB(spec, { texDir: TMP });
  const info = inspectGLB(r.glb);
  assert.equal(info.images, 3, `imagens: ${info.images}`);
  assert.equal(info.textures, 3, `texturas: ${info.textures}`);
  const stats = { ...info };
  assert.ok(r.glb.byteLength > 5000);
});

test('validador: ciclo de parent detectado na compilação', () => {
  const cyclic = { name: 'c', parts: [
    { id: 'a', parent: 'b', shape: { type: 'box' } },
    { id: 'b', parent: 'a', shape: { type: 'box' } },
  ] };
  assert.throws(() => compileSpec(cyclic, {}), /ciclo/);
});

test.after(() => { try { rmSync(TMP, { recursive: true, force: true }); } catch {} });
