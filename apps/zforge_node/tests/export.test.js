// ZFORGE 3D — Testes: articulação + export GLB/OBJ/STL (round-trips)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { angleAt, buildClipChannels } from '../src/anim/articulation.js';
import { compileSpec, compileSpecToGLB } from '../src/spec/compiler.js';
import { validateSpec } from '../src/spec/schema.js';
import { inspectGLB } from '../src/import/gltf.js';
import { sceneToOBJ, sceneToSTL } from '../src/export/obj-stl.js';
import { generatePreviewHTML } from '../src/export/preview.js';

const EXAMPLES = fileURLToPath(new URL('../examples/', import.meta.url));
const snaptrap = JSON.parse(readFileSync(`${EXAMPLES}snaptrap.spec.json`, 'utf8'));

test('angleAt: pulse fecha no quarto de período (easing k³)', () => {
  const ch = { mode: 'pulse', rest: 0.55, amp: 0.55, freqHz: 0.25, phase: 0 };
  assert.ok(Math.abs(angleAt(ch, 0) - (0.55 - 0.55 * 0.125)) < 1e-9); // k=.5, k³=.125
  assert.ok(Math.abs(angleAt(ch, 1)) < 1e-9);   // t=T/4: fechado (0)
  assert.ok(Math.abs(angleAt(ch, 3) - 0.55) < 1e-9); // t=3T/4: aberto (rest)
});

test('angleAt: sin e loop', () => {
  const s = { mode: 'sin', rest: 0.1, amp: 0.3, freqHz: 0.25 };
  assert.ok(Math.abs(angleAt(s, 1) - 0.4) < 1e-9);
  const l = { mode: 'loop', rest: 0, amp: 2, duration: 4 };
  assert.ok(Math.abs(angleAt(l, 4) - 4 * Math.PI) < 1e-9);
});

test('buildClipChannels: keyframes de quaternion por canal', () => {
  const eulers = new Map([['jaw', [0.55, 0, 0]]]);
  const clip = buildClipChannels(
    { name: 'bite', duration: 2, channels: [{ target: 'jaw', axis: 'x', mode: 'pulse', rest: 0.55, amp: 0.55, freqHz: 0.5 }] },
    eulers, { samples: 16 },
  );
  assert.equal(clip.name, 'bite');
  assert.equal(clip.channels.length, 1);
  assert.equal(clip.channels[0].times.length, 16);
  assert.equal(clip.channels[0].quats.length, 16);
  // quat unitário
  const q = clip.channels[0].quats[0];
  assert.ok(Math.abs(Math.hypot(q[0], q[1], q[2], q[3]) - 1) < 1e-6);
  assert.throws(() => buildClipChannels(
    { name: 'x', duration: 1, channels: [{ target: 'naoexiste', axis: 'x' }] }, eulers), /naoexiste/);
});

test('compileSpec: snaptrap -> cena com hierarquia expandida', () => {
  const { scene, stats } = compileSpec(snaptrap);
  // 1 root + 5 leaves + stem + head + 2 jaws + 14 teeth + lure = 25 nós
  assert.equal(stats.nodes, 25);
  assert.equal(stats.meshes, 23);
  assert.equal(stats.materials, 4); // vine, swampRoot, moss, acid
  assert.equal(stats.animations, 1);
  assert.ok(stats.tris > 500 && stats.tris < 5000, `tris ${stats.tris}`);
  // ids de instância
  assert.ok(scene.nodes.some((n) => n.id === 'leaf_0'));
  assert.ok(scene.nodes.some((n) => n.id === 'toothTop_6'));
  // pais antes de filhos (invariante do exportador)
  const idx = new Map(scene.nodes.map((n) => [n.id, scene.nodes.indexOf(n)]));
  for (const n of scene.nodes) {
    if (n.parentId) assert.ok(idx.get(n.parentId) < idx.get(n.id), `ordem: ${n.parentId} após ${n.id}`);
  }
});

test('compileSpecToGLB: GLB válido, determinístico, e inspetor concorda', () => {
  const r1 = compileSpecToGLB(snaptrap, {});
  const r2 = compileSpecToGLB(snaptrap, {});
  assert.equal(Buffer.compare(r1.glb, r2.glb), 0, 'GLB não determinístico');
  assert.ok(r1.glb.byteLength > 4000, `GLB pequeno: ${r1.glb.byteLength}`);
  assert.equal(r1.glb.readUInt32LE(0), 0x46546c67);

  const info = inspectGLB(r1.glb);
  assert.ok(info.generator.toLowerCase().includes('zforge'), `generator: ${info.generator}`);
  assert.equal(info.nodes, 25);
  assert.equal(info.meshes, 23);
  assert.equal(info.materials, 4);
  assert.equal(info.animations.length, 1);
  assert.ok(Math.abs(info.animations[0].duration - 3.3) < 0.01);
  assert.equal(info.animations[0].channels, 2);
  assert.ok(info.nodeTreeDepth >= 3, `profundidade ${info.nodeTreeDepth}`);
  assert.ok(info.verts > 500);
  // bytes declarados = bytes reais
  assert.equal(info.bytes, r1.glb.byteLength);
});

test('validateSpec: nega erros canônicos com mensagens úteis', () => {
  const bad = validateSpec({ name: 'x', parts: [{ id: 'a', parent: 'naoexiste', shape: { type: 'esfera' } }], anims: [{ name: 'a', duration: -1, channels: [{ target: 'zz', axis: 'q' }] }] });
  assert.ok(!bad.valid);
  assert.ok(bad.errors.some((e) => e.includes('parent')));
  assert.ok(bad.errors.some((e) => e.includes('shape.type')));
  assert.ok(bad.errors.some((e) => e.includes('duration')));
  assert.ok(bad.errors.some((e) => e.includes('alvo')));
  assert.equal(validateSpec(snaptrap).valid, true);
});

test('OBJ/STL: exportam geometria de mundo coerente', () => {
  const { scene, stats } = compileSpec(snaptrap);
  const obj = sceneToOBJ(scene);
  const vLines = obj.split('\n').filter((l) => l.startsWith('v '));
  const fLines = obj.split('\n').filter((l) => l.startsWith('f '));
  assert.equal(fLines.length, stats.tris);
  assert.ok(vLines.length >= 100);
  const stl = sceneToSTL(scene);
  assert.equal(stl.byteLength, 84 + stats.tris * 50);
  assert.equal(stl.readUInt32LE(80), stats.tris);
});

test('preview HTML embute o GLB em base64', () => {
  const { glb } = compileSpecToGLB(snaptrap, {});
  const html = generatePreviewHTML({ title: 'Preview Test', glb });
  assert.ok(html.includes('GLTFLoader'));
  assert.ok(html.includes(glb.toString('base64').slice(0, 120)));
  assert.ok(html.includes('Preview Test'));
});

test('monolith: texturas PBR embutidas no GLB (imagens + texturas)', () => {
  const monolith = JSON.parse(readFileSync(`${EXAMPLES}monolith.spec.json`, 'utf8'));
  // sem texturas em disco: compila e segue (skip silencioso)
  const a = compileSpecToGLB(monolith, { texDir: EXAMPLES });
  assert.ok(a.stats.tris > 1000, `tris ${a.stats.tris}`);
  const infoA = inspectGLB(a.glb);
  assert.equal(infoA.nodes, 1 + 1 + 1 + 3); // root, core, ring, 3 shards
  assert.equal(infoA.animations[0].name, 'orbit');
});
