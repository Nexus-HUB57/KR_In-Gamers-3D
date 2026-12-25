// ZFORGE 3D — Exportador glTF 2.0 binário / GLB (ZGK/export)
// O ponte de interoperabilidade: Unity 2022+, UE5, Godot 4, three.js, Sketchfab
// importam GLB nativamente. Accessors com min/max, alignment 4 bytes, anims.
// Texturas PBR (PNG do baker) podem ser embutidas (baseColor / ORM / normal).

import { quatFromEulerXYZ, quatNorm } from '../core/math.js';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const VERSION = '0.1.0';

const TYPE_FLOAT = 5126, TYPE_UBYTE = 5121, TYPE_USHORT = 5123, TYPE_UINT = 5125;
const TARGET_VERTEX = 34962, TARGET_INDEX = 34963;

class BinWriter {
  constructor() {
    this.parts = [];
    this.length = 0;
  }
  /** Grava bytes (alinhados a 4) e devolve { byteOffset, byteLength }. */
  add(typedArray, target) {
    const bytes = typedArray instanceof Uint8Array
      ? typedArray
      : new Uint8Array(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
    const pad = (4 - (this.length % 4)) % 4;
    if (pad > 0) { this.parts.push(new Uint8Array(pad)); this.length += pad; }
    const view = { byteOffset: this.length, byteLength: bytes.length, ...(target ? { target } : {}) };
    this.parts.push(bytes);
    this.length += bytes.length;
    return view;
  }
  buffer() {
    const out = new Uint8Array(this.length + ((4 - (this.length % 4)) % 4));
    let o = 0;
    for (const p of this.parts) { out.set(p, o); o += p.length; }
    return out;
  }
}

/**
 * Converte uma cena compilada em GLB.
 * scene = {
 *   name, nodes: [{ id, name, parentId, position, rotationEuler, scale, meshIndex }],
 *   meshes: [{ name, mesh }], materials: [MaterialPBR],
 *   anims: [{ name, duration, channels: [{ nodeId, times, quats }] }]
 * }
 * @param {object} opts { embedTextures: boolean, texDir: string }
 */
export function sceneToGLB(scene, { embedTextures = true, texDir = '.' } = {}) {
  const bin = new BinWriter();
  const json = {
    asset: { version: '2.0', generator: `ZFORGE 3D ${VERSION}`, copyright: scene.copyright || 'gcodegames / zu-ai' },
    scene: 0,
    scenes: [{ name: scene.name || 'scene', nodes: [] }],
    nodes: [],
    meshes: [],
    materials: [],
    accessors: [],
    bufferViews: [],
    buffers: [],
  };
  let hasImages = false;

  const addView = (arr, target) => {
    const v = bin.add(arr, target);
    json.bufferViews.push({ buffer: 0, byteOffset: v.byteOffset, byteLength: v.byteLength, ...(target ? { target } : {}) });
    return json.bufferViews.length - 1;
  };

  const addAccessor = (arr, componentType, count, type, minMax = null) => {
    const view = addView(arr, TARGET_VERTEX);
    const acc = { bufferView: view, componentType, count, type };
    if (minMax) { acc.min = minMax.min; acc.max = minMax.max; }
    json.accessors.push(acc);
    return json.accessors.length - 1;
  };

  // ---------- meshes ----------
  for (const entry of scene.meshes) {
    const m = entry.mesh;
    const posArr = new Float32Array(m.positions);
    const nrmArr = new Float32Array(m.normals);
    const uvArr = new Float32Array(m.uvs);
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < posArr.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        if (posArr[i + k] < min[k]) min[k] = posArr[i + k];
        if (posArr[i + k] > max[k]) max[k] = posArr[i + k];
      }
    }
    const posAcc = addAccessor(posArr, TYPE_FLOAT, m.vertexCount, 'VEC3', { min, max });
    const nrmAcc = nrmArr.length ? addAccessor(nrmArr, TYPE_FLOAT, m.vertexCount, 'VEC3') : null;
    const uvAcc = uvArr.length ? addAccessor(uvArr, TYPE_FLOAT, m.vertexCount, 'VEC2') : null;

    let maxIdx = 0;
    for (let i = 0; i < m.indices.length; i++) if (m.indices[i] > maxIdx) maxIdx = m.indices[i];
    let idxArr, idxType;
    if (maxIdx < 256) { idxArr = new Uint8Array(m.indices); idxType = TYPE_UBYTE; }
    else if (maxIdx < 65536) { idxArr = new Uint16Array(m.indices); idxType = TYPE_USHORT; }
    else { idxArr = new Uint32Array(m.indices); idxType = TYPE_UINT; }
    const idxAccView = addView(idxArr, TARGET_INDEX);
    json.accessors.push({ bufferView: idxAccView, componentType: idxType, count: m.indices.length, type: 'SCALAR' });
    const idxAcc = json.accessors.length - 1;

    const attributes = { POSITION: posAcc };
    if (nrmAcc !== null) attributes.NORMAL = nrmAcc;
    if (uvAcc !== null) attributes.TEXCOORD_0 = uvAcc;

    json.meshes.push({
      name: entry.name,
      primitives: [{
        attributes,
        indices: idxAcc,
        material: entry.materialIndex,
        mode: 4, // TRIANGLES
      }],
    });
  }
  // *nota: >65535 vértices usaria UNSIGNED_INT (5125); assets do ZFORGE são low-poly,
  // e 5125 entra no roadmap W3. Mantido explícito para validação.

  // ---------- materiais + texturas ----------
  for (const mat of scene.materials) {
    const out = {
      name: mat.name,
      pbrMetallicRoughness: {
        baseColorFactor: [mat.baseColor[0], mat.baseColor[1], mat.baseColor[2], mat.alpha],
      },
      doubleSided: !!mat.doubleSided,
    };
    let mr = { metallicFactor: mat.metallic, roughnessFactor: mat.roughness };
    if (mat.emissive && (mat.emissive[0] || mat.emissive[1] || mat.emissive[2])) {
      const s = mat.emissiveStrength ?? 1;
      out.emissiveFactor = [
        Math.min(1, mat.emissive[0] * s),
        Math.min(1, mat.emissive[1] * s),
        Math.min(1, mat.emissive[2] * s),
      ];
    }
    if (mat.alpha < 1) { out.alphaMode = 'BLEND'; }
    if (embedTextures && mat.maps) {
      const texIdx = {};
      for (const [slot, file] of Object.entries(mat.maps)) {
        if (!file) continue;
        let bytes;
        try { bytes = readFileSync(resolve(texDir, file)); } catch { continue; }
        if (bytes.readUInt32BE(0) !== 0x89504e47) continue; // só PNG
        const view = addView(new Uint8Array(bytes)); // sem target = imagem
        if (!hasImages) { json.images = []; json.textures = []; hasImages = true; }
        const imgIdx = json.images.push({ bufferView: view, mimeType: 'image/png' }) - 1;
        texIdx[slot] = json.textures.push({ source: imgIdx }) - 1;
      }
      if (texIdx.orm !== undefined) {
        mr = { metallicFactor: 1.0, roughnessFactor: 1.0 }; // fatores vêm do map ORM
        out.pbrMetallicRoughness.metallicRoughnessTexture = { index: texIdx.orm };
        out.occlusionTexture = { index: texIdx.orm, strength: mat.occlusionStrength ?? 1 };
      }
      if (texIdx.baseColor !== undefined) {
        out.pbrMetallicRoughness.baseColorTexture = { index: texIdx.baseColor };
      }
      if (texIdx.normal !== undefined) {
        out.normalTexture = { index: texIdx.normal, scale: mat.normalScale ?? 1 };
      }
    }
    out.pbrMetallicRoughness.metallicFactor = mr.metallicFactor;
    out.pbrMetallicRoughness.roughnessFactor = mr.roughnessFactor;
    json.materials.push(out);
  }

  // ---------- nós (hierarquia TRS; pais antes de filhos — garantia do compilador) ----------
  const idToGltf = new Map();
  const childrenOf = new Map();
  for (const node of scene.nodes) {
    const g = { name: node.name };
    if (node.position.some((v) => v !== 0)) g.translation = [...node.position];
    const q = quatNorm(quatFromEulerXYZ(node.rotationEuler[0], node.rotationEuler[1], node.rotationEuler[2]));
    if (q[0] || q[1] || q[2] || q[3] < 1) g.rotation = q;
    if (node.scale.some((v) => v !== 1)) g.scale = [...node.scale];
    if (node.meshIndex !== null && node.meshIndex !== undefined) g.mesh = node.meshIndex;
    const idx = json.nodes.push(g) - 1;
    idToGltf.set(node.id, idx);
    if (node.parentId) {
      const p = node.parentId;
      if (!childrenOf.has(p)) childrenOf.set(p, []);
      childrenOf.get(p).push(idx);
    } else {
      json.scenes[0].nodes.push(idx);
    }
  }
  for (const [parentId, kids] of childrenOf) {
    const pIdx = idToGltf.get(parentId);
    if (pIdx !== undefined) json.nodes[pIdx].children = kids;
  }

  // ---------- animações ----------
  if (scene.anims && scene.anims.length) {
    json.animations = [];
    for (const anim of scene.anims) {
      const samplers = [];
      const channels = [];
      for (const ch of anim.channels) {
        const times = new Float32Array(ch.times);
        const inputAcc = json.accessors.push({
          bufferView: addView(times, TARGET_VERTEX),
          componentType: TYPE_FLOAT, count: times.length, type: 'SCALAR',
          min: [Math.min(...ch.times)], max: [Math.max(...ch.times)],
        }) - 1;
        const quats = new Float32Array(ch.quats.flat());
        const outputAcc = json.accessors.push({
          bufferView: addView(quats, TARGET_VERTEX),
          componentType: TYPE_FLOAT, count: ch.quats.length, type: 'VEC4',
        }) - 1;
        const sIdx = samplers.push({ input: inputAcc, output: outputAcc, interpolation: 'LINEAR' }) - 1;
        channels.push({ sampler: sIdx, target: { node: idToGltf.get(ch.nodeId), path: 'rotation' } });
      }
      json.animations.push({ name: anim.name, samplers, channels });
    }
  }

  // ---------- montagem do contêiner GLB ----------
  const binBuf = bin.buffer();
  json.buffers = [{ byteLength: binBuf.byteLength }];

  let jsonStr = JSON.stringify(json);
  // Padding do chunk JSON a múltiplo de 4 (glTF 2.0, § JSON chunk) — tem que
  // ser por BYTES UTF-8 (com acentos, bytes > chars; pad por chars deixava o
  // chunk BIN começando em offset não alinhado — bug latente corrigido na
  // onda 2026 ao ler POSITION via Float32Array).
  let jsonBuf = Buffer.from(jsonStr, 'utf8');
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
  if (jsonPad > 0) jsonBuf = Buffer.from(jsonStr + ' '.repeat(jsonPad), 'utf8');

  const total = 12 + 8 + jsonBuf.length + 8 + binBuf.byteLength;
  const glb = Buffer.alloc(total);
  let o = 0;
  glb.writeUInt32LE(0x46546c67, o); o += 4; // 'glTF'
  glb.writeUInt32LE(2, o); o += 4;
  glb.writeUInt32LE(total, o); o += 4;
  glb.writeUInt32LE(jsonBuf.length, o); o += 4;
  glb.writeUInt32LE(0x4e4f534a, o); o += 4; // 'JSON'
  jsonBuf.copy(glb, o); o += jsonBuf.length;
  glb.writeUInt32LE(binBuf.byteLength, o); o += 4;
  glb.writeUInt32LE(0x004e4942, o); o += 4; // 'BIN\0'
  glb.set(binBuf, o);
  return glb;
}
