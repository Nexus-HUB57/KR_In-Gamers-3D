// ZFORGE 3D — Stack de modificadores (ZGK/modifiers)
// Pipeline não destrutivo declarativo: cada modificador opera sobre a malha
// produzida pelo anterior (o spec guarda a sequência, a malha é derivada).

import { fbm3 } from '../core/noise.js';
import { weld } from '../core/mesh.js';

/** Deslocamento por FBM ao longo da normal (padrão) ou em XYZ. */
export function displace(mesh, { amp = 0.1, freq = 1, octaves = 4, seed = 0, mode = 'normal' } = {}) {
  const p = mesh.positions, n = mesh.normals;
  for (let i = 0; i < p.length; i += 3) {
    const nx = fbm3(p[i] * freq, p[i + 1] * freq, p[i + 2] * freq + 13.7, { octaves, seed });
    const d = (nx - 0.5) * 2 * amp; // centrado em zero
    if (mode === 'xyz') {
      const dy = fbm3(p[i] * freq + 71.3, p[i + 1] * freq, p[i + 2] * freq, { octaves, seed });
      const dz = fbm3(p[i] * freq, p[i + 1] * freq + 37.1, p[i + 2] * freq, { octaves, seed });
      p[i] += (dy - 0.5) * 2 * amp;
      p[i + 1] += d;
      p[i + 2] += (dz - 0.5) * 2 * amp;
    } else {
      p[i] += n[i] * d;
      p[i + 1] += n[i + 1] * d;
      p[i + 2] += n[i + 2] * d;
    }
  }
  mesh.recalcNormals();
  return mesh;
}

/** Torção progressiva ao longo de Y (ângulo total topo->base). */
export function twist(mesh, { angle = 1 } = {}) {
  const b = mesh.computeBounds();
  const sizeY = Math.max(1e-6, b.size[1]);
  const p = mesh.positions;
  for (let i = 0; i < p.length; i += 3) {
    const t = (p[i + 1] - b.center[1]) / sizeY; // -0.5..0.5
    const a = angle * t, c = Math.cos(a), s = Math.sin(a);
    const x = p[i], z = p[i + 2];
    p[i] = x * c - z * s;
    p[i + 2] = x * s + z * c;
  }
  mesh.recalcNormals();
  return mesh;
}

/** Afunilamento: escala XZ variando com a altura (factor>0 alarga o topo). */
export function taper(mesh, { factor = 0.2 } = {}) {
  const b = mesh.computeBounds();
  const sizeY = Math.max(1e-6, b.size[1]);
  const p = mesh.positions;
  for (let i = 0; i < p.length; i += 3) {
    const t = (p[i + 1] - b.center[1]) / sizeY;
    const s = 1 + factor * t;
    p[i] *= s;
    p[i + 2] *= s;
  }
  mesh.recalcNormals();
  return mesh;
}

/** Espelha e mescla (eixo 'x' | 'y' | 'z'), corrigindo o winding. */
export function mirror(mesh, { axis = 'x', doWeld = true } = {}) {
  const k = { x: 0, y: 1, z: 2 }[axis];
  if (k === undefined) throw new Error(`mirror: eixo inválido '${axis}'`);
  const copy = mesh.clone();
  const p = copy.positions;
  for (let i = k; i < p.length; i += 3) p[i] = -p[i];
  // espelho inverte orientação: troca b/c em cada triângulo
  for (let t = 0; t < copy.indices.length; t += 3) {
    const tmp = copy.indices[t + 1]; copy.indices[t + 1] = copy.indices[t + 2]; copy.indices[t + 2] = tmp;
  }
  copy.recalcNormals();
  mesh.merge(copy);
  if (doWeld) weld(mesh, 1e-4);
  return mesh;
}

/** Suavização de Laplace (iters iterações, fator lambda em [0,1]). */
export function smooth(mesh, { iterations = 1, lambda = 0.5 } = {}) {
  const nV = mesh.vertexCount;
  for (let it = 0; it < Math.max(1, iterations | 0); it++) {
    const adj = Array.from({ length: nV }, () => new Set());
    const idx = mesh.indices;
    for (let t = 0; t < idx.length; t += 3) {
      adj[idx[t]].add(idx[t + 1]); adj[idx[t]].add(idx[t + 2]);
      adj[idx[t + 1]].add(idx[t]); adj[idx[t + 1]].add(idx[t + 2]);
      adj[idx[t + 2]].add(idx[t]); adj[idx[t + 2]].add(idx[t + 1]);
    }
    const p = mesh.positions;
    const np = new Float64Array(p.length);
    for (let v = 0; v < nV; v++) {
      const neighbors = [...adj[v]];
      if (neighbors.length === 0) {
        np[v * 3] = p[v * 3]; np[v * 3 + 1] = p[v * 3 + 1]; np[v * 3 + 2] = p[v * 3 + 2];
        continue;
      }
      let ax = 0, ay = 0, az = 0;
      for (const u of neighbors) { ax += p[u * 3]; ay += p[u * 3 + 1]; az += p[u * 3 + 2]; }
      ax /= neighbors.length; ay /= neighbors.length; az /= neighbors.length;
      np[v * 3] = p[v * 3] + (ax - p[v * 3]) * lambda;
      np[v * 3 + 1] = p[v * 3 + 1] + (ay - p[v * 3 + 1]) * lambda;
      np[v * 3 + 2] = p[v * 3 + 2] + (az - p[v * 3 + 2]) * lambda;
    }
    mesh.positions = Array.from(np);
  }
  mesh.recalcNormals();
  return mesh;
}

/** Subdivisão linear: cada triângulo vira 4 (midpoints) — densifica p/ displace. */
export function subdivide(mesh, { times = 1 } = {}) {
  for (let r = 0; r < Math.max(1, times | 0); r++) {
    const cache = new Map();
    const mid = (a, b) => {
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      let m = cache.get(key);
      if (m !== undefined) return m;
      const p = mesh.positions, n = mesh.normals, uv = mesh.uvs;
      const vi = mesh.addVertex(
        (p[a * 3] + p[b * 3]) / 2, (p[a * 3 + 1] + p[b * 3 + 1]) / 2, (p[a * 3 + 2] + p[b * 3 + 2]) / 2,
        (n[a * 3] + n[b * 3]) / 2, (n[a * 3 + 1] + n[b * 3 + 1]) / 2, (n[a * 3 + 2] + n[b * 3 + 2]) / 2,
        (uv[a * 2] + uv[b * 2]) / 2, (uv[a * 2 + 1] + uv[b * 2 + 1]) / 2,
      );
      cache.set(key, vi);
      return vi;
    };
    const old = [...mesh.indices];
    mesh.indices = [];
    for (let t = 0; t < old.length; t += 3) {
      const a = old[t], b = old[t + 1], c = old[t + 2];
      const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
      mesh.addTri(a, ab, ca);
      mesh.addTri(ab, b, bc);
      mesh.addTri(ca, bc, c);
      mesh.addTri(ab, bc, ca);
    }
  }
  return mesh;
}

/** Remove triângulos de área ~0 (artefatos de polos/lathe). */
export function dropDegenerateTris(mesh, eps = 1e-10) {
  const p = mesh.positions, idx = mesh.indices;
  const out = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * cx + cy * cy + cz * cz > eps * eps) out.push(idx[t], idx[t + 1], idx[t + 2]);
  }
  mesh.indices = out;
  return mesh;
}

/** Dispatcher do AssetSpec: aplica a lista de modificadores declarada. */
export function applyModifiers(mesh, list = []) {
  for (const mod of list || []) {
    const { type, ...params } = mod;
    switch (type) {
      case 'displace': displace(mesh, params); break;
      case 'twist': twist(mesh, params); break;
      case 'taper': taper(mesh, params); break;
      case 'mirror': mirror(mesh, params); break;
      case 'smooth': smooth(mesh, params); break;
      case 'subdivide': subdivide(mesh, params); break;
      case 'weld': weld(mesh, params.epsilon ?? 1e-4); break;
      case 'dropDegenerate': dropDegenerateTris(mesh, params.eps); break;
      default: throw new Error(`modificador desconhecido: '${type}'`);
    }
  }
  return mesh;
}
