// Camada Agentic SDK · geometria procedural nativa (gerativa, zero vendor)
// Malhas determinísticas a partir de prompt/seed: icosfera subdividida com
// deslocamento radial (simetria bilateral para humanoides), composta com
// primitivas (membros, cabeça, rodas, torre). Mesma seed ⇒ mesma malha byte
// a byte — auditável e reproduzível. Nenhuma chamada de rede em todo o módulo.

import { hashSeed, mulberry32 } from './channels.mjs';

export const ARCHETYPES = ['humanoid', 'creature', 'prop', 'vehicle', 'building'];

const KEYWORDS = {
  humanoid: ['humanoid', 'personagem', 'character', 'guerreiro', 'soldado', 'humano', 'human', 'warrior', 'biped', 'boneco', 'heroi', 'herói', 'hero', 'player', 'npc', 'avatar'],
  creature: ['criatura', 'creature', 'monstro', 'monster', 'animal', 'fauna', 'dragao', 'dragão', 'dragon', 'besta', 'beast', 'inseto', 'insect', 'quadruped', 'fox', 'raposa', 'lobo', 'wolf', 'gato', 'cat', 'cachorro', 'dog', 'passaro', 'pássaro', 'bird', 'urso', 'bear', 'coelho', 'rabbit'],
  vehicle: ['veiculo', 'veículo', 'vehicle', 'navio', 'ship', 'nave', 'spaceship', 'carro', 'car', 'tanque', 'tank', 'mecha', 'hummer'],
  building: ['construcao', 'construção', 'building', 'casa', 'house', 'torre', 'tower', 'fortaleza', 'fortress', 'templo', 'temple', 'cidade', 'city'],
};

export function detectArchetype(prompt = '') {
  // casamento por palavra inteira (evita falso positivo: 'cartoon' contém 'car')
  const words = String(prompt)
    .toLowerCase()
    .split(/[^a-zà-öø-ÿ0-9]+/)
    .filter(Boolean);
  for (const archetype of ARCHETYPES) {
    const kws = KEYWORDS[archetype];
    if (kws && words.some((w) => kws.includes(w))) return archetype;
  }
  return 'prop';
}

const TAU = Math.PI * 2;
const T = (1 + Math.sqrt(5)) / 2;

function normalize(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function add(a, b) {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
function scale(v, s) {
  return [v[0] * s, v[1] * s, v[2] * s];
}

// Icosahedron canônico (12 verts CCW outward, 20 faces)
const BASE_VERTS = [
  [-1, T, 0], [1, T, 0], [-1, -T, 0], [1, -T, 0],
  [0, -1, T], [0, 1, T], [0, -1, -T], [0, 1, -T],
  [T, 0, -1], [T, 0, 1], [-T, 0, -1], [-T, 0, 1],
].map(([x, y, z]) => normalize([x, y, z]));

const BASE_FACES = [
  [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
  [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
  [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
  [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
];

// icosfera por subdivisão de midpoint (topologia fechada: V−E+F = 2)
export function icosphere(subdiv = 2) {
  if (!Number.isInteger(subdiv) || subdiv < 0 || subdiv > 5) {
    throw new RangeError('subdiv deve ser inteiro 0..5');
  }
  let verts = BASE_VERTS.map((v) => [...v]);
  let faces = BASE_FACES.map((f) => [...f]);
  for (let s = 0; s < subdiv; s++) {
    const cache = new Map();
    const mid = (a, b) => {
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      if (cache.has(key)) return cache.get(key);
      const va = verts[a];
      const vb = verts[b];
      const m = normalize([(va[0] + vb[0]) / 2, (va[1] + vb[1]) / 2, (va[2] + vb[2]) / 2]);
      verts.push(m);
      cache.set(key, verts.length - 1);
      return verts.length - 1;
    };
    faces = faces.flatMap(([a, b, c]) => {
      const ab = mid(a, b);
      const bc = mid(b, c);
      const ca = mid(c, a);
      return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]];
    });
  }
  return { verts, faces };
}

// cilindro orientado em `direction`, tampado — membros, rodas, torres
export function cylinder({ radiusTop = 1, radiusBottom = 1, height = 1, segments = 8, center = [0, 0, 0], direction = [0, 1, 0] } = {}) {
  const w = normalize(direction);
  const ref = Math.abs(w[1]) < 0.99 ? [0, 1, 0] : [1, 0, 0];
  const u = normalize(cross(ref, w));
  const v = cross(w, u);
  const verts = [];
  const faces = [];
  const top = add(center, scale(w, height / 2));
  const bottom = add(center, scale(w, -height / 2));
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * TAU;
    const cu = Math.cos(a);
    const cv = Math.sin(a);
    verts.push(add(top, add(scale(u, cu * radiusTop), scale(v, cv * radiusTop))));
    verts.push(add(bottom, add(scale(u, cu * radiusBottom), scale(v, cv * radiusBottom))));
  }
  for (let i = 0; i < segments; i++) {
    const j = (i + 1) % segments;
    const t0 = i * 2;
    const b0 = i * 2 + 1;
    const t1 = j * 2;
    const b1 = j * 2 + 1;
    faces.push([t0, t1, b0], [b0, t1, b1]);
  }
  const topCenter = verts.length;
  verts.push(top);
  const bottomCenter = verts.length;
  verts.push(bottom);
  for (let i = 0; i < segments; i++) {
    const j = (i + 1) % segments;
    faces.push([topCenter, j * 2, i * 2]);
    faces.push([bottomCenter, i * 2 + 1, j * 2 + 1]);
  }
  return { verts, faces };
}

export function box({ size = [1, 1, 1], center = [0, 0, 0] } = {}) {
  const s = scale(size, 0.5);
  const c = center;
  const verts = [
    [c[0] - s[0], c[1] - s[1], c[2] - s[2]], [c[0] + s[0], c[1] - s[1], c[2] - s[2]],
    [c[0] + s[0], c[1] + s[1], c[2] - s[2]], [c[0] - s[0], c[1] + s[1], c[2] - s[2]],
    [c[0] - s[0], c[1] - s[1], c[2] + s[2]], [c[0] + s[0], c[1] - s[1], c[2] + s[2]],
    [c[0] + s[0], c[1] + s[1], c[2] + s[2]], [c[0] - s[0], c[1] + s[1], c[2] + s[2]],
  ];
  const faces = [
    [0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4],
    [3, 2, 6], [3, 6, 7], [0, 7, 3], [0, 4, 7], [1, 2, 6], [1, 6, 5],
  ];
  return { verts, faces };
}

export function sphere({ radius = 1, center = [0, 0, 0], subdiv = 1 } = {}) {
  const { verts, faces } = icosphere(subdiv);
  return { verts: verts.map((v) => add(center, scale(v, radius))), faces };
}

function mergeParts(parts) {
  const positions = [];
  const indices = [];
  for (const part of parts) {
    const base = positions.length / 3;
    for (const v of part.verts) positions.push(v[0], v[1], v[2]);
    for (const f of part.faces) indices.push(f[0] + base, f[1] + base, f[2] + base);
  }
  return { positions, indices };
}

// Malha procedural determinística: prompt → arquétipo → composição nativa.
// humanoide ⇒ simetria bilateral (deslocamento espelhado em |x|) + membros/cabeça.
export function generateMesh({ prompt = '', seed, detail = 'medium', radius = 1 } = {}) {
  const archetype = detectArchetype(prompt);
  const s = (Number.isFinite(seed) ? seed >>> 0 : 0) || hashSeed(`${prompt}|${archetype}|${detail}`);
  const rng = mulberry32(s);
  const subdiv = { low: 1, medium: 2, high: 3 }[detail] ?? 2;
  const { verts, faces } = icosphere(subdiv);
  const amp = { humanoid: 0.16, creature: 0.3, prop: 0.12, vehicle: 0.07, building: 0.04 }[archetype];
  const stretchY = { humanoid: 1.25, creature: 1.0, prop: 1.0, vehicle: 0.6, building: 1.6 }[archetype];
  const freq = 2.2 + rng() * 0.8;
  const ph = [rng() * TAU, rng() * TAU, rng() * TAU];
  const body = { verts: [], faces };
  for (const [x, y, z] of verts) {
    const mx = archetype === 'humanoid' ? Math.abs(x) : x; // simetria bilateral
    const d =
      1 +
      amp * (0.5 * Math.sin(freq * mx + ph[0]) + 0.3 * Math.sin(freq * 2.1 * y + ph[1]) + 0.2 * Math.sin(freq * 2.9 * z + ph[2]));
    body.verts.push([x * d * radius, y * d * radius * stretchY, z * d * radius]);
  }
  const parts = [body];
  if (archetype === 'humanoid') {
    const top = radius * stretchY;
    for (const side of [1, -1]) {
      parts.push(cylinder({ radiusTop: 0.07 * radius, radiusBottom: 0.05 * radius, height: 0.9 * radius, segments: 6, center: [side * 0.62 * radius, 0.55 * radius, 0], direction: [0, -1, 0] }));
      parts.push(cylinder({ radiusTop: 0.09 * radius, radiusBottom: 0.07 * radius, height: 0.75 * radius, segments: 6, center: [side * 0.22 * radius, -1.35 * radius, 0], direction: [0, -1, 0] }));
    }
    parts.push(sphere({ radius: 0.28 * radius, center: [0, top + 0.32 * radius, 0], subdiv: 1 }));
  } else if (archetype === 'creature') {
    for (const sx of [1, -1]) {
      for (const sz of [1, -1]) {
        parts.push(cylinder({ radiusTop: 0.08 * radius, radiusBottom: 0.06 * radius, height: 0.6 * radius, segments: 6, center: [sx * 0.5 * radius, -1.1 * radius, sz * 0.5 * radius], direction: [0, -1, 0] }));
      }
    }
    parts.push(cylinder({ radiusTop: 0.1 * radius, radiusBottom: 0.03 * radius, height: 0.8 * radius, segments: 6, center: [0, 0.2 * radius, -radius], direction: [0, 0.3, -1] }));
  } else if (archetype === 'vehicle') {
    parts.push(box({ size: [2.0 * radius, 0.5 * radius, 1.0 * radius], center: [0, 0, 0] }));
    for (const sx of [1, -1]) {
      for (const sz of [1, -1]) {
        parts.push(cylinder({ radiusTop: 0.3 * radius, radiusBottom: 0.3 * radius, height: 0.14 * radius, segments: 10, center: [sx * 0.8 * radius, -0.35 * radius, sz * 0.55 * radius], direction: [0, 0, 1] }));
      }
    }
  } else if (archetype === 'building') {
    parts.push(box({ size: [1.6 * radius, 0.4 * radius, 1.6 * radius], center: [0, -1.3 * radius * stretchY, 0] }));
    parts.push(cylinder({ radiusTop: 0.04 * radius, radiusBottom: 0.12 * radius, height: 0.9 * radius, segments: 6, center: [0, 1.9 * radius * stretchY, 0], direction: [0, 1, 0] }));
  }
  const merged = mergeParts(parts);
  return {
    ...merged,
    archetype,
    seed: s,
    detail,
    partsCount: parts.length,
    vertices: merged.positions.length / 3,
    triangles: merged.indices.length / 3,
  };
}

// normais suaves por vértice (acúmulo das normais de face, normalizado)
export function vertexNormals(positions, indices) {
  const n = new Array(positions.length).fill(0);
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] * 3;
    const b = indices[t + 1] * 3;
    const c = indices[t + 2] * 3;
    const e1 = [positions[b] - positions[a], positions[b + 1] - positions[a + 1], positions[b + 2] - positions[a + 2]];
    const e2 = [positions[c] - positions[a], positions[c + 1] - positions[a + 1], positions[c + 2] - positions[a + 2]];
    const f = cross(e1, e2);
    for (const o of [a, b, c]) {
      n[o] += f[0];
      n[o + 1] += f[1];
      n[o + 2] += f[2];
    }
  }
  const out = new Array(n.length);
  for (let i = 0; i < n.length; i += 3) {
    const nl = normalize([n[i], n[i + 1], n[i + 2]]);
    out[i] = nl[0];
    out[i + 1] = nl[1];
    out[i + 2] = nl[2];
  }
  return out;
}

// retopologia nativa: fusão por grade (quantização) + descarte de degenerados
export function decimate(positions, indices, cellSize = 0.12) {
  if (!(cellSize > 0)) throw new RangeError('cellSize deve ser > 0');
  const map = new Map();
  const out = [];
  const remap = new Array(positions.length / 3);
  for (let i = 0; i < positions.length; i += 3) {
    const key = `${Math.round(positions[i] / cellSize)}|${Math.round(positions[i + 1] / cellSize)}|${Math.round(positions[i + 2] / cellSize)}`;
    if (!map.has(key)) {
      map.set(key, out.length / 3);
      out.push(positions[i], positions[i + 1], positions[i + 2]);
    }
    remap[i / 3] = map.get(key);
  }
  const idx = [];
  let dropped = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const a = remap[indices[t]];
    const b = remap[indices[t + 1]];
    const c = remap[indices[t + 2]];
    if (a === b || b === c || a === c) {
      dropped++;
      continue;
    }
    idx.push(a, b, c);
  }
  return {
    positions: out,
    indices: idx,
    vertices: out.length / 3,
    triangles: idx.length / 3,
    dropped,
  };
}

export function bounds(positions) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      if (positions[i + k] < min[k]) min[k] = positions[i + k];
      if (positions[i + k] > max[k]) max[k] = positions[i + k];
    }
  }
  const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  const center = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  return { min, max, size, center };
}
