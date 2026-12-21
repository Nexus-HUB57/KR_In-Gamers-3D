// Camada Agentic SDK · exportador glTF 2.0 nativo
// Empacota posições/normais/índices/skin (JOINTS_0+WEIGHTS_0)/animações/câmera
// num buffer base64 válido glTF 2.0 — abre em Blender, Godot, Unreal, three.js.
// Zero dependências: builder de buffer próprio com alinhamento de 4 bytes.

class BufferBuilder {
  constructor() {
    this.chunks = [];
    this.views = [];
    this.length = 0;
  }
  _push(buffer, target) {
    const pad = (4 - (this.length % 4)) % 4;
    if (pad) {
      this.chunks.push(Buffer.alloc(pad));
      this.length += pad;
    }
    const view = { buffer: 0, byteOffset: this.length, byteLength: buffer.length };
    if (target) view.target = target;
    this.chunks.push(buffer);
    this.length += buffer.length;
    this.views.push(view);
    return this.views.length - 1;
  }
  f32(values, target) {
    return this._push(Buffer.from(new Float32Array(values).buffer), target);
  }
  u16(values, target) {
    return this._push(Buffer.from(new Uint16Array(values).buffer), target);
  }
  u32(values, target) {
    return this._push(Buffer.from(new Uint32Array(values).buffer), target);
  }
  finish() {
    const pad = (4 - (this.length % 4)) % 4;
    if (pad) {
      this.chunks.push(Buffer.alloc(pad));
      this.length += pad;
    }
    const buffer = Buffer.concat(this.chunks);
    return { buffer, bufferViews: this.views, byteLength: buffer.length };
  }
}

const FLOAT = 5126;
const USHORT = 5123;
const UINT = 5125;

function accessor(bb, view, { componentType, count, type, min, max }) {
  const acc = { bufferView: view, componentType, count, type };
  if (min) acc.min = min;
  if (max) acc.max = max;
  return acc;
}

// Monta o documento glTF completo do asset gerado nativamente.
// mesh: {positions, indices, normals, bounds} · skeleton: {joints:[{name,pos}]}
// weights: {joints0, joints1, weights0, weights1} · clips: retarget() outputs
export function assembleGltf({ mesh, material, skeleton, weights, clips = [], camera, name = 'forge-asset' } = {}) {
  if (!mesh || !Array.isArray(mesh.positions)) throw new TypeError('assembleGltf precisa de mesh.positions');
  const bb = new BufferBuilder();
  const minP = [Infinity, Infinity, Infinity];
  const maxP = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < mesh.positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      if (mesh.positions[i + k] < minP[k]) minP[k] = mesh.positions[i + k];
      if (mesh.positions[i + k] > maxP[k]) maxP[k] = mesh.positions[i + k];
    }
  }
  const posView = bb.f32(mesh.positions, 34962);
  const nrmView = bb.f32(mesh.normals ?? [], 34962);
  const idxView = bb.u32(mesh.indices, 34963);

  const accessors = [
    accessor(bb, posView, { componentType: FLOAT, count: mesh.positions.length / 3, type: 'VEC3', min: minP, max: maxP }),
    accessor(bb, nrmView, { componentType: FLOAT, count: (mesh.normals ?? []).length / 3, type: 'VEC3' }),
    accessor(bb, idxView, { componentType: UINT, count: mesh.indices.length, type: 'SCALAR' }),
  ];
  const primitive = { attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, mode: 4, material: 0 };

  let jointsNodeCount = 0;
  let skin = null;
  if (skeleton && weights) {
    const jFlat = [];
    const wFlat = [];
    for (let i = 0; i < weights.joints0.length; i++) {
      jFlat.push(weights.joints0[i], weights.joints1[i], 0, 0);
      wFlat.push(weights.weights0[i], weights.weights1[i], 0, 0);
    }
    const jView = bb.u16(jFlat, 34962);
    const wView = bb.f32(wFlat, 34962);
    const ibmFlat = [];
    for (const j of skeleton.joints) {
      // bind pose sem rotação ⇒ IBM = translação inversa (−pos), column-major
      ibmFlat.push(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -j.pos[0], -j.pos[1], -j.pos[2], 1);
    }
    const ibmView = bb.f32(ibmFlat);
    const jAcc = accessor(bb, jView, { componentType: USHORT, count: weights.joints0.length, type: 'VEC4' });
    const wAcc = accessor(bb, wView, { componentType: FLOAT, count: weights.weights0.length, type: 'VEC4' });
    const ibmAcc = accessor(bb, ibmView, { componentType: FLOAT, count: skeleton.joints.length, type: 'MAT4' });
    accessors.push(jAcc, wAcc, ibmAcc);
    primitive.attributes.JOINTS_0 = 3;
    primitive.attributes.WEIGHTS_0 = 4;
    jointsNodeCount = skeleton.joints.length;
    skin = {
      inverseBindMatrices: 5,
      joints: Array.from({ length: jointsNodeCount }, (_, i) => 1 + i),
      skeleton: 1, // Hips é a raiz (index 0 do rig)
    };
  }

  // nós: 0 = asset (mesh) · 1..N = juntas · (1+N) = câmera live action
  const nodes = [{ name, mesh: 0, children: [] }];
  if (skeleton) {
    for (const j of skeleton.joints) {
      nodes.push({ name: j.name, translation: [...j.pos] });
    }
    // hierarquia pai→filho pela ordem já validada do rig
    skeleton.joints.forEach((j, i) => {
      if (j.parentIndex < 0) nodes[0].children.push(1 + i);
      else nodes[1 + j.parentIndex].children?.push(1 + i) ?? (nodes[1 + j.parentIndex].children = [1 + i]);
    });
  }

  const animations = [];
  for (const clip of clips) {
    const samplers = [];
    const channels = [];
    for (const c of clip.channels) {
      const tView = bb.f32(c.times);
      const vView = bb.f32(c.values.flat());
      accessors.push(
        accessor(bb, tView, { componentType: FLOAT, count: c.times.length, type: 'SCALAR' }),
        accessor(bb, vView, { componentType: FLOAT, count: c.values.length, type: c.path === 'rotation' ? 'VEC4' : 'VEC3' })
      );
      samplers.push({ input: accessors.length - 2, output: accessors.length - 1, interpolation: 'LINEAR' });
      channels.push({ sampler: samplers.length - 1, target: { node: 1 + c.node, path: c.path } });
    }
    animations.push({ name: clip.clip ?? clip.name, samplers, channels });
  }

  let camNodeIdx = -1;
  if (camera) {
    camNodeIdx = 1 + jointsNodeCount;
    nodes.push({ name: 'LiveCam', translation: camera.translations[0], rotation: camera.rotations[0], camera: 0 });
    const camSamplers = [];
    const camChannels = [];
    const tView = bb.f32(camera.times);
    const pView = bb.f32(camera.translations.flat());
    const rView = bb.f32(camera.rotations.flat());
    accessors.push(
      accessor(bb, tView, { componentType: FLOAT, count: camera.times.length, type: 'SCALAR' }),
      accessor(bb, pView, { componentType: FLOAT, count: camera.translations.length, type: 'VEC3' }),
      accessor(bb, rView, { componentType: FLOAT, count: camera.rotations.length, type: 'VEC4' })
    );
    camSamplers.push({ input: accessors.length - 3, output: accessors.length - 2, interpolation: 'LINEAR' });
    camChannels.push({ sampler: 0, target: { node: camNodeIdx, path: 'translation' } });
    camSamplers.push({ input: accessors.length - 3, output: accessors.length - 1, interpolation: 'LINEAR' });
    camChannels.push({ sampler: 1, target: { node: camNodeIdx, path: 'rotation' } });
    animations.push({ name: 'live-action-shot', samplers: camSamplers, channels: camChannels });
  }

  const { buffer, bufferViews, byteLength } = bb.finish();
  const baseColor = material?.baseColorFactor ?? [0.72, 0.68, 0.62, 1];

  const gltf = {
    asset: { version: '2.0', generator: 'Studio-Forge3D · Agentic SDK nativo (zero vendor)' },
    scene: 0,
    scenes: [{ name: 'forge-scene', nodes: camNodeIdx >= 0 ? [0, camNodeIdx] : [0] }],
    nodes,
    meshes: [{ name: `${name}-mesh`, primitives: [primitive] }],
    materials: [
      {
        name: material?.name ?? 'forge-material',
        pbrMetallicRoughness: {
          baseColorFactor: baseColor,
          metallicFactor: material?.metallicFactor ?? 0.1,
          roughnessFactor: material?.roughnessFactor ?? 0.75,
        },
      },
    ],
    accessors,
    bufferViews,
    buffers: [{ byteLength }],
    animations,
  };
  if (skin) {
    gltf.skins = [skin];
    gltf.meshes[0].primitives[0] = { ...gltf.meshes[0].primitives[0] };
    nodes[0].skin = 0;
  }
  if (camera) {
    gltf.cameras = [{ type: 'perspective', perspective: { yfov: camera.fov, znear: 0.1, zfar: 1000 } }];
  }
  return { gltf, buffer, byteLength };
}

// serializa embutindo o buffer binário como data URI base64 (arquivo único .gltf)
export function serializeGltf(assembled) {
  const uri = `data:application/octet-stream;base64,${assembled.buffer.toString('base64')}`;
  return JSON.stringify({ ...assembled.gltf, buffers: [{ byteLength: assembled.byteLength, uri }] }, null, 2);
}
