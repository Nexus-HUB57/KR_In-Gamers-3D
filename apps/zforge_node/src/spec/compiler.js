// ZFORGE 3D — Compilador AssetSpec -> cena -> GLB (ZBRAIN/compiler)
// Determinístico: mesma spec + mesma seed => bytes idênticos de GLB.
// Pipeline: validar -> expandir repeats -> malhas (primitiva+modificadores)
//           -> materiais -> hierarquia de nós -> anims -> exportar.

import { validateSpec } from './schema.js';
import * as prim from '../geometry/primitives.js';
import { applyModifiers } from '../geometry/modifiers.js';
import { resolveMaterial } from '../materials/pbr.js';
import { buildClipChannels } from '../anim/articulation.js';
import { sceneToGLB, VERSION } from '../export/gltf.js';
import { hashSeed } from '../core/prng.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname as dirnameOf } from 'node:path';

const D = (v, fallback) => (v === undefined ? fallback : v);

/** Instancia a malha da part (primitiva + stack de modificadores). */
function buildMesh(part, globalSeed) {
  const s = part.shape ?? { type: 'pivot' };
  const partSeed = globalSeed + hashSeed(part.id);
  let mesh;
  switch (s.type) {
    case 'pivot': return null;
    case 'plane': mesh = prim.plane({ w: s.w, d: s.d, seg: s.seg }); break;
    case 'box': mesh = prim.box({ w: s.w, h: s.h, d: s.d }); break;
    case 'sphere': mesh = prim.uvSphere({ r: s.r, widthSeg: s.widthSeg, heightSeg: s.heightSeg }); break;
    case 'cylinder':
      mesh = prim.cylinder({
        rTop: s.rTop, rBot: s.rBot, h: s.h, radial: s.radial,
        capTop: s.capTop, capBot: s.capBot,
      });
      break;
    case 'cone': mesh = prim.cone({ r: s.r, h: s.h, radial: s.radial }); break;
    case 'capsule': mesh = prim.capsule({ r: s.r, h: s.h, radial: s.radial, rings: s.rings }); break;
    case 'torus': mesh = prim.torus({ r: s.r, tube: s.tube, radialSeg: s.radialSeg, tubeSeg: s.tubeSeg }); break;
    case 'lathe': mesh = prim.lathe({ profile: s.profile, radial: s.radial }); break;
    default: throw new Error(`shape desconhecido: '${s.type}'`);
  }
  if (part.modifiers && part.modifiers.length) {
    applyModifiers(mesh, part.modifiers.map((m) =>
      m.type === 'displace' ? { ...m, seed: (m.seed ?? 0) + partSeed } : m));
  }
  return mesh;
}

/** Expande parts com `repeat` em N instâncias posicionadas em anel. */
function expandParts(parts) {
  const out = [];
  for (const p of parts) {
    if (!p.repeat) { out.push({ ...p, instanceId: p.id }); continue; }
    const n = Math.max(1, p.repeat.count | 0);
    const radius = D(p.repeat.radius, 0);
    const start = D(p.repeat.start, 0);
    for (let i = 0; i < n; i++) {
      const a = start + (i / n) * Math.PI * 2;
      const t = p.transform ?? {};
      const pos = [...D(t.position, [0, 0, 0])];
      pos[0] += Math.cos(a) * radius;
      pos[2] += Math.sin(a) * radius;
      const rot = [...D(t.rotation, [0, 0, 0])];
      rot[1] += a;
      out.push({
        ...p,
        id: n === 1 ? p.id : `${p.id}_${i}`,
        instanceId: p.id,
        transform: { ...t, position: pos, rotation: rot },
      });
    }
  }
  return out;
}

/**
 * Compila o spec em cena intermediária.
 * @returns {{ scene, stats }}
 */
export function compileSpec(spec, { texDir = '.' } = {}) {
  const check = validateSpec(spec);
  if (!check.valid) {
    const err = new Error('AssetSpec inválida: ' + check.errors.join(' | '));
    err.specErrors = check.errors;
    throw err;
  }
  const globalSeed = typeof spec.seed === 'string' ? hashSeed(spec.seed) : (spec.seed >>> 0);

  const parts = expandParts(spec.parts);

  // ordenação topológica (pais antes de filhos) — o exportador depende disso
  const byId = new Map(parts.map((p) => [p.id, p]));
  const ordered = [];
  const visiting = new Set();
  const visit = (p) => {
    if (visiting.has(p.id)) throw new Error(`ciclo de parent em '${p.id}'`);
    if (ordered.some((o) => o.id === p.id)) return;
    visiting.add(p.id);
    if (p.parent && byId.has(p.parent)) visit(byId.get(p.parent));
    visiting.delete(p.id);
    ordered.push(p);
  };
  parts.forEach(visit);

  // malhas + materiais (dedupe por chave canônica)
  const meshes = [];
  const materials = [];
  const matIndexByKey = new Map();
  const eulers = new Map();

  for (const p of ordered) {
    const t = p.transform ?? {};
    const position = [...D(t.position, [0, 0, 0])];
    const rotationEuler = [...D(t.rotation, [0, 0, 0])];
    const scale = [...D(t.scale, [1, 1, 1])];
    eulers.set(p.id, rotationEuler);

    const mesh = buildMesh(p, globalSeed);
    if (mesh) mesh.name = p.id;

    let materialIndex = null;
    if (p.material) {
      const mat = resolveMaterial(p.material);
      mat.maps = p.material.maps ?? null;
      const key = JSON.stringify([mat.name, mat.baseColor, mat.metallic, mat.roughness, mat.maps]);
      if (!matIndexByKey.has(key)) {
        matIndexByKey.set(key, materials.length);
        materials.push(mat);
      }
      materialIndex = matIndexByKey.get(key);
    } else if (mesh) {
      // material padrão neutro (glTF exige material p/ visual previsível)
      const mat = resolveMaterial({ name: 'default' });
      const key = '__default__';
      if (!matIndexByKey.has(key)) { matIndexByKey.set(key, materials.length); materials.push(mat); }
      materialIndex = matIndexByKey.get(key);
    }

    meshes.push({
      nodeId: p.id,
      entry: mesh ? { name: p.id, mesh, materialIndex } : null,
    });
  }

  // nós: mescla malhas por id (parts com shape -> meshIndex; pivôs -> null)
  const meshEntries = meshes.filter((m) => m.entry).map((m) => m.entry);
  const meshIndexByNode = new Map();
  let cursor = 0;
  for (const m of meshes) {
    if (m.entry) { meshIndexByNode.set(m.nodeId, cursor); cursor++; }
  }

  const nodes = ordered.map((p) => {
    const t = p.transform ?? {};
    return {
      id: p.id,
      name: p.id,
      parentId: p.parent && byId.has(p.parent) ? p.parent : null,
      position: [...D(t.position, [0, 0, 0])],
      rotationEuler: [...D(t.rotation, [0, 0, 0])],
      scale: [...D(t.scale, [1, 1, 1])],
      meshIndex: meshIndexByNode.has(p.id) ? meshIndexByNode.get(p.id) : null,
    };
  });

  // animações (alvos podem ser id base p/ parts repetidas: aplica a TODAS as instâncias)
  const anims = [];
  for (const clip of spec.anims ?? []) {
    const expanded = [];
    for (const ch of clip.channels) {
      const targets = parts.filter((p) => p.id === ch.target || (p.instanceId === ch.target && p.id !== ch.target));
      if (targets.length === 0) { expanded.push(ch); continue; }
      for (const tgt of targets) expanded.push({ ...ch, target: tgt.id });
    }
    anims.push(buildClipChannels({ ...clip, channels: expanded }, eulers, { samples: D(clip.samples, 48) }));
  }

  const scene = {
    name: spec.name,
    copyright: spec.author ? `${spec.author} — ZFORGE 3D ${VERSION}` : undefined,
    nodes,
    meshes: meshEntries,
    materials,
    anims,
  };

  let tris = 0, verts = 0;
  for (const e of meshEntries) { tris += e.mesh.triCount; verts += e.mesh.vertexCount; }

  const stats = {
    generator: `zforge3d ${VERSION}`,
    nodes: nodes.length,
    meshes: meshEntries.length,
    materials: materials.length,
    animations: anims.length,
    tris,
    verts,
  };
  return { scene, stats };
}

/** Compila e escreve o GLB em disco. */
export function compileSpecToGLB(spec, { out, embedTextures = true, texDir = '.' } = {}) {
  const { scene, stats } = compileSpec(spec, { texDir });
  const glb = sceneToGLB(scene, { embedTextures, texDir });
  if (out) {
    mkdirSync(dirnameOf(out), { recursive: true });
    writeFileSync(out, glb);
  }
  stats.bytes = glb.byteLength;
  stats.path = out;
  return { glb, scene, stats };
}
