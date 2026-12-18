// ZFORGE 3D — Exportadores OBJ e STL (world-baked) + preview HTML
// OBJ: texto universal (Blender/Maya leem, mas aqui é só um subproduto).
// STL: binário, padrão impressão 3D.
// Ambos "assam" a hierarquia em coordenadas de mundo.

import { quatFromEulerXYZ, quatNorm, quatMul, quatRotateVec } from '../core/math.js';

/** Calcula TRS de mundo de cada nó (pais primeiro — ordem garantida pelo compilador). */
export function worldTransforms(scene) {
  const world = new Map();
  for (const node of scene.nodes) {
    const parent = node.parentId ? world.get(node.parentId) : null;
    const lp = node.position, ls = node.scale;
    const lq = quatNorm(quatFromEulerXYZ(node.rotationEuler[0], node.rotationEuler[1], node.rotationEuler[2]));
    if (!parent) {
      world.set(node.id, { position: [...lp], quat: lq, scale: [...ls] });
      continue;
    }
    const scaled = [lp[0] * parent.scale[0], lp[1] * parent.scale[1], lp[2] * parent.scale[2]];
    const rotated = quatRotateVec(parent.quat, scaled);
    world.set(node.id, {
      position: [
        parent.position[0] + rotated[0],
        parent.position[1] + rotated[1],
        parent.position[2] + rotated[2],
      ],
      quat: quatNorm(quatMul(parent.quat, lq)),
      scale: [parent.scale[0] * ls[0], parent.scale[1] * ls[1], parent.scale[2] * ls[2]],
    });
  }
  return world;
}

/** OBJ 1:1 (v/vt/vn/f) com transforms de mundo assados. */
export function sceneToOBJ(scene) {
  const world = worldTransforms(scene);
  const out = [`# ZFORGE 3D ${'0.1.0'} — ${scene.name}`, '# units: meters'];
  let vOff = 1, tOff = 1, nOff = 1;
  for (const entry of scene.meshes) {
    const node = scene.nodes.find((n) => n.meshIndex === scene.meshes.indexOf(entry));
    if (!node) continue;
    const w = world.get(node.id);
    const q = w.quat, s = w.scale, p = w.position;
    const m = entry.mesh;
    const first = out.length;
    for (let i = 0; i < m.positions.length; i += 3) {
      const v = quatRotateVec(q, [m.positions[i] * s[0], m.positions[i + 1] * s[1], m.positions[i + 2] * s[2]]);
      out.push(`v ${(v[0] + p[0]).toFixed(5)} ${(v[1] + p[1]).toFixed(5)} ${(v[2] + p[2]).toFixed(5)}`);
    }
    for (let i = 0; i < m.uvs.length; i += 2) out.push(`vt ${m.uvs[i].toFixed(5)} ${m.uvs[i + 1].toFixed(5)}`);
    for (let i = 0; i < m.normals.length; i += 3) {
      const n = quatRotateVec(q, [m.normals[i], m.normals[i + 1], m.normals[i + 2]]);
      out.push(`vn ${n[0].toFixed(5)} ${n[1].toFixed(5)} ${n[2].toFixed(5)}`);
    }
    for (let t = 0; t < m.indices.length; t += 3) {
      const a = m.indices[t] + vOff, b = m.indices[t + 1] + vOff, c = m.indices[t + 2] + vOff;
      out.push(`f ${a}/${a}/${a} ${b}/${b}/${b} ${c}/${c}/${c}`);
    }
    out.splice(first, 0, `o ${entry.name}`);
    vOff += m.vertexCount; tOff += m.vertexCount; nOff += m.vertexCount;
  }
  return out.join('\n') + '\n';
}

/** STL binário (triângulos em coordenadas de mundo). */
export function sceneToSTL(scene) {
  const world = worldTransforms(scene);
  const tris = [];
  for (const entry of scene.meshes) {
    const meshIdx = scene.meshes.indexOf(entry);
    const node = scene.nodes.find((n) => n.meshIndex === meshIdx);
    if (!node) continue;
    const w = world.get(node.id);
    const m = entry.mesh;
    for (let t = 0; t < m.indices.length; t += 3) {
      const tri = [m.indices[t], m.indices[t + 1], m.indices[t + 2]].map((vi) => {
        const v = quatRotateVec(w.quat, [
          m.positions[vi * 3] * w.scale[0],
          m.positions[vi * 3 + 1] * w.scale[1],
          m.positions[vi * 3 + 2] * w.scale[2],
        ]);
        return [v[0] + w.position[0], v[1] + w.position[1], v[2] + w.position[2]];
      });
      tris.push(tri);
    }
  }
  const buf = Buffer.alloc(84 + tris.length * 50);
  buf.write('ZFORGE 3D binary STL — gcodegames/zu-ai', 0, 'ascii');
  buf.writeUInt32LE(tris.length, 80);
  let o = 84;
  for (const [a, b, c] of tris) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1;
    n = n.map((x) => x / l);
    for (let k = 0; k < 3; k++) buf.writeFloatLE(n[k], o + k * 4);
    for (const p of [a, b, c]) {
      for (let k = 0; k < 3; k++) buf.writeFloatLE(p[k], o + k * 4);
      o += 12;
    }
    buf.writeUInt16LE(0, o); o += 2;
  }
  return buf;
}
