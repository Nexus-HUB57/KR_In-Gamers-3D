// ZFORGE 3D — Importador/inspetor GLB (ZGK/import)
// Lê o que exporta (round-trip) e valida assets de terceiros (glTF 2.0).
// Cobertura: POSITION/NORMAL/TEXCOORD_0, índices, materiais, nós, animações.

export function parseGLB(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  if (buf.length < 20) throw new Error('GLB muito curto');
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('assinatura glTF ausente');
  const version = buf.readUInt32LE(4);
  const total = buf.readUInt32LE(8);
  const jsonLen = buf.readUInt32LE(12);
  if (buf.readUInt32LE(16) !== 0x4e4f534a) throw new Error('chunk JSON ausente');
  const json = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen));
  let bin = Buffer.alloc(0);
  const binOff = 20 + jsonLen;
  if (binOff + 8 <= buf.length && buf.readUInt32LE(binOff + 4) === 0x004e4942) {
    const binLen = buf.readUInt32LE(binOff);
    bin = buf.subarray(binOff + 8, binOff + 8 + binLen);
  }
  return { version, total, json, bin };
}

const NUM_COMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const TYPED = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array };

export function readAccessor(g, accIdx) {
  const acc = g.json.accessors[accIdx];
  if (!acc) throw new Error(`accessor ${accIdx} ausente`);
  const view = g.json.bufferViews[acc.bufferView];
  const Typed = TYPED[acc.componentType];
  if (!Typed) throw new Error(`componentType ${acc.componentType} não suportado`);
  const nComp = NUM_COMP[acc.type] ?? 0;
  const base = (view.byteOffset || 0) + (acc.byteOffset || 0);
  const out = [];
  for (let i = 0; i < acc.count; i++) {
    for (let k = 0; k < nComp; k++) {
      const off = base + (i * nComp + k) * Typed.BYTES_PER_ELEMENT;
      out.push(new Typed(g.bin.buffer, g.bin.byteOffset + off, 1)[0]);
    }
  }
  return out;
}

/** Estatísticas de validação do asset. */
export function inspectGLB(buffer) {
  const g = parseGLB(buffer);
  const { json } = g;
  let verts = 0, tris = 0;
  const meshStats = [];
  for (const mesh of json.meshes || []) {
    for (const prim of mesh.primitives || []) {
      const v = json.accessors[prim.attributes.POSITION]?.count ?? 0;
      const t = prim.indices !== undefined ? json.accessors[prim.indices].count / 3 : v / 3;
      verts += v; tris += t | 0;
      meshStats.push({ name: mesh.name, verts: v, tris: t | 0, material: prim.material ?? null });
    }
  }
  const animations = (json.animations || []).map((a) => {
    let duration = 0;
    for (const s of a.samplers || []) {
      const acc = json.accessors[s.input];
      if (acc?.max) duration = Math.max(duration, acc.max[0]);
    }
    return { name: a.name, channels: (a.channels || []).length, duration: +duration.toFixed(3) };
  });
  // profundidade da árvore de nós
  let depth = 0;
  const walk = (idx, d) => {
    depth = Math.max(depth, d);
    for (const c of json.nodes[idx]?.children || []) walk(c, d + 1);
  };
  for (const s of json.scenes || []) for (const n of s.nodes || []) walk(n, 1);
  return {
    generator: json.asset?.generator || '?',
    version: g.version,
    bytes: g.total,
    meshes: meshStats.length,
    verts,
    tris,
    materials: (json.materials || []).length,
    textures: (json.textures || []).length,
    images: (json.images || []).length,
    nodes: (json.nodes || []).length,
    nodeTreeDepth: depth,
    animations,
    meshStats,
  };
}
