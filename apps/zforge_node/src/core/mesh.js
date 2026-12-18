// ZFORGE 3D — Malha (ZGK/mesh)
// Representação indexada: positions/normals/uvs planos + indices.
// Nenhuma dependência externa — o kernel conversa direto com float arrays.

import { quatFromEulerXYZ, quatRotateVec, quatNorm, vNorm, vCross, vDot } from './math.js';

export class Mesh {
  constructor(name = 'mesh') {
    this.name = name;
    this.positions = []; // [x,y,z, ...]
    this.normals = [];
    this.uvs = [];      // [u,v, ...]
    this.indices = [];
  }

  get vertexCount() { return this.positions.length / 3; }
  get triCount() { return this.indices.length / 3; }

  addVertex(px, py, pz, nx = 0, ny = 1, nz = 0, u = 0, v = 0) {
    this.positions.push(px, py, pz);
    this.normals.push(nx, ny, nz);
    this.uvs.push(u, v);
    return this.vertexCount - 1;
  }

  addTri(a, b, c) { this.indices.push(a, b, c); }

  addQuad(a, b, c, d) { this.addTri(a, b, c); this.addTri(a, c, d); }

  /** Transformação TRS assada na malha: escala -> rotação -> translação. */
  transform({ position = [0, 0, 0], rotation = [0, 0, 0], scale = [1, 1, 1] } = {}) {
    const q = quatNorm(quatFromEulerXYZ(rotation[0], rotation[1], rotation[2]));
    const p = this.positions;
    for (let i = 0; i < p.length; i += 3) {
      let x = p[i] * scale[0], y = p[i + 1] * scale[1], z = p[i + 2] * scale[2];
      const r = quatRotateVec(q, [x, y, z]);
      p[i] = r[0] + position[0];
      p[i + 1] = r[1] + position[1];
      p[i + 2] = r[2] + position[2];
    }
    // Normais: apenas rotacionadas (assume escala aproximadamente uniforme).
    const n = this.normals;
    for (let i = 0; i < n.length; i += 3) {
      const r = quatRotateVec(q, [n[i], n[i + 1], n[i + 2]]);
      n[i] = r[0]; n[i + 1] = r[1]; n[i + 2] = r[2];
    }
    return this;
  }

  /** Recalcula normais por acumulação ponderada por área de face. */
  recalcNormals() {
    const n = this.normals;
    n.length = 0;
    for (let i = 0; i < this.positions.length; i += 3) n.push(0, 0, 0);
    const idx = this.indices, p = this.positions;
    const e1 = [0, 0, 0], e2 = [0, 0, 0], fn = [0, 0, 0];
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
      // fn = (B-A) x (C-A) — área x 2 já embutida
      e1[0] = p[b] - p[a]; e1[1] = p[b + 1] - p[a + 1]; e1[2] = p[b + 2] - p[a + 2];
      e2[0] = p[c] - p[a]; e2[1] = p[c + 1] - p[a + 1]; e2[2] = p[c + 2] - p[a + 2];
      fn[0] = e1[1] * e2[2] - e1[2] * e2[1];
      fn[1] = e1[2] * e2[0] - e1[0] * e2[2];
      fn[2] = e1[0] * e2[1] - e1[1] * e2[0];
      for (const vi of [a, b, c]) {
        n[vi] += fn[0]; n[vi + 1] += fn[1]; n[vi + 2] += fn[2];
      }
    }
    for (let i = 0; i < n.length; i += 3) {
      const nn = vNorm([n[i], n[i + 1], n[i + 2]]);
      n[i] = nn[0]; n[i + 1] = nn[1]; n[i + 2] = nn[2];
    }
    return this;
  }

  computeBounds() {
    const p = this.positions;
    if (p.length === 0) return { min: [0, 0, 0], max: [0, 0, 0], center: [0, 0, 0], size: [0, 0, 0] };
    const min = [p[0], p[1], p[2]], max = [p[0], p[1], p[2]];
    for (let i = 0; i < p.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        if (p[i + k] < min[k]) min[k] = p[i + k];
        if (p[i + k] > max[k]) max[k] = p[i + k];
      }
    }
    return {
      min, max,
      center: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
      size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
    };
  }

  /** Anexa outra malha (com offset de índices). */
  merge(other) {
    const off = this.vertexCount;
    for (let i = 0; i < other.positions.length; i++) this.positions.push(other.positions[i]);
    for (let i = 0; i < other.normals.length; i++) this.normals.push(other.normals[i]);
    for (let i = 0; i < other.uvs.length; i++) this.uvs.push(other.uvs[i]);
    for (let i = 0; i < other.indices.length; i++) this.indices.push(other.indices[i] + off);
    return this;
  }

  clone() {
    const m = new Mesh(this.name);
    m.positions = [...this.positions];
    m.normals = [...this.normals];
    m.uvs = [...this.uvs];
    m.indices = [...this.indices];
    return m;
  }

  hash() {
    // assinatura determinística leve (p/ testes dourados)
    let h = 2166136261;
    const mix = (arr) => {
      for (let i = 0; i < arr.length; i++) {
        h ^= Math.round(arr[i] * 1e4) + 1e4; // quantização 1e-4
        h = Math.imul(h, 16777619);
      }
    };
    mix(this.positions);
    for (let i = 0; i < this.indices.length; i++) {
      h ^= this.indices[i] + 1;
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16);
  }
}

/** Solda vértices coincidentes (quantização epsilon) e remapeia índices. */
export function weld(mesh, epsilon = 1e-4) {
  const q = 1 / epsilon;
  const map = new Map();
  const remap = new Int32Array(mesh.vertexCount);
  const newPos = [], newNor = [], newUV = [];
  for (let v = 0; v < mesh.vertexCount; v++) {
    const key = `${Math.round(mesh.positions[v * 3] * q)},${Math.round(mesh.positions[v * 3 + 1] * q)},${Math.round(mesh.positions[v * 3 + 2] * q)}`;
    let idx = map.get(key);
    if (idx === undefined) {
      idx = newPos.length / 3;
      map.set(key, idx);
      newPos.push(mesh.positions[v * 3], mesh.positions[v * 3 + 1], mesh.positions[v * 3 + 2]);
      newNor.push(mesh.normals[v * 3], mesh.normals[v * 3 + 1], mesh.normals[v * 3 + 2]);
      newUV.push(mesh.uvs[v * 2], mesh.uvs[v * 2 + 1]);
    }
    remap[v] = idx;
  }
  mesh.positions = newPos;
  mesh.normals = newNor;
  mesh.uvs = newUV;
  mesh.indices = mesh.indices.map((i) => remap[i]);
  return mesh;
}
