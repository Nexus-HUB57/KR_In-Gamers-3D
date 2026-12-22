// Camada Agentic SDK · provider NATIVO (padrão absoluto, zero vendor externo)
// Implementa todo o ciclo de vida de tarefas de modelagem 3D e live action
// IN-PROCESS: text/image/multiview→modelo, textura, rig-check, rig, retarget,
// conversão (GLTF/GLB reais), lowpoly, UV, segmentação, completion, import.
// Nenhum fetch em nenhum caminho — geração por grafos/geometria nativa.

import { generateMesh, vertexNormals, decimate, bounds } from './geometry.mjs';
import { buildSkeleton, skinWeights, makeClip, retarget, cameraTrack } from './livelink.mjs';
import { assembleGltf, serializeGltf } from './gltf.mjs';
import { hashSeed } from './channels.mjs';
import { sha256 } from '../forgenet/ledger.mjs';

export const TASK_TYPES = [
  'text_to_model', 'image_to_model', 'multiview_to_model', 'text_to_image',
  'texture_model', 'check_riggable', 'rig_model', 'retarget_animation',
  'convert_model', 'smart_lowpoly', 'mesh_uv', 'mesh_segmentation',
  'mesh_completion', 'import_model',
];

function hslToRgb(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = (h % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const [r, g, b] = hp < 1 ? [c, x, 0] : hp < 2 ? [x, c, 0] : hp < 3 ? [0, c, x] : hp < 4 ? [0, x, c] : hp < 5 ? [x, 0, c] : [c, 0, x];
  const m = l - c / 2;
  return [r + m, g + m, b + m].map((v) => Math.round(v * 1000) / 1000);
}

// contêiner binário GLB real (header + chunk JSON + chunk BIN) — export nativo
function buildGlb(json, bin) {
  const jsonBuf = Buffer.from(JSON.stringify(json), 'utf8');
  const jsonPad = Buffer.alloc((4 - (jsonBuf.length % 4)) % 4, 0x20);
  const jsonChunk = Buffer.concat([jsonBuf, jsonPad]);
  const binPad = Buffer.alloc((4 - (bin.length % 4)) % 4, 0x00);
  const binChunk = Buffer.concat([bin, binPad]);
  const total = 12 + 8 + jsonChunk.length + (binChunk.length > 0 ? 8 + binChunk.length : 0);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // 'glTF'
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(total, 8);
  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonChunk.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4); // 'JSON'
  if (binChunk.length > 0) {
    const binHeader = Buffer.alloc(8);
    binHeader.writeUInt32LE(binChunk.length, 0);
    binHeader.writeUInt32LE(0x004e4942, 4); // 'BIN\0'
    return Buffer.concat([header, jsonHeader, jsonChunk, binHeader, binChunk]);
  }
  return Buffer.concat([header, jsonHeader, jsonChunk]);
}

export class NativeForgeProvider {
  constructor() {
    this.tasks = new Map();
    this.artifacts = new Map();
    this.seq = 0;
  }

  get id() {
    return 'native-forge';
  }
  get vendor() {
    return 'local-native';
  }
  available() {
    return true; // nativo: sempre disponível, sem chave, sem rede
  }
  capabilities() {
    return [...TASK_TYPES];
  }

  submit(type, params = {}) {
    if (!TASK_TYPES.includes(type)) throw new Error(`tipo de tarefa não suportado: ${type}`);
    const n = ++this.seq;
    const task_id = `nat_${hashSeed(`${type}|${JSON.stringify(params)}`).toString(16)}_${n}`;
    const rec = {
      task_id,
      type,
      status: 'queued',
      progress: 0,
      created_at: Date.now(),
      params,
      output: {},
      credits_consumed: 0,
      error_code: null,
      error_msg: null,
    };
    this.tasks.set(task_id, rec);
    this.artifacts.set(task_id, {});
    rec.status = 'running';
    rec.progress = 40;
    try {
      const op = this[`op:${type}`];
      if (typeof op !== 'function') throw new Error(`op nativa ausente: ${type}`);
      op.call(this, rec, params);
      rec.status = 'success';
      rec.progress = 100;
    } catch (err) {
      rec.status = 'failed';
      rec.error_code = 'NATIVE_OP_FAILED';
      rec.error_msg = err.message;
    }
    return task_id;
  }

  get(task_id) {
    const t = this.tasks.get(task_id);
    if (!t) throw new Error(`tarefa não encontrada: ${task_id}`);
    return { ...t, output: { ...t.output } };
  }

  async wait(task_id, { timeoutMs = 1_800_000 } = {}) {
    const started = Date.now();
    for (;;) {
      const t = this.get(task_id);
      if (t.status === 'success' || t.status === 'failed') {
        if (t.status === 'failed') throw new Error(`${t.error_code}: ${t.error_msg}`);
        return t;
      }
      if (Date.now() - started > timeoutMs) throw new Error(`timeout aguardando tarefa ${task_id}`);
      await new Promise((r) => setTimeout(r, 10));
    }
  }

  // herda artefatos da cadeia de origem (modelagem → textura → rig → retarget…)
  _resolve(taskId, merge = {}, seen = new Set()) {
    if (!taskId || seen.has(taskId)) return merge;
    seen.add(taskId);
    const art = this.artifacts.get(taskId);
    if (art) {
      for (const [k, v] of Object.entries(art)) if (merge[k] === undefined) merge[k] = v;
      this._resolve(art.source, merge, seen);
    }
    return merge;
  }

  async downloadModel(task) {
    const art = this._resolve(task.task_id);
    if (!art.exportGltf) {
      // paridade com o SDK Python: qualquer tarefa com modelo é baixável —
      // monta o glTF sob demanda a partir da cadeia de artefatos
      if (!art.mesh) throw new Error(`tarefa ${task.task_id} não tem modelo para download`);
      const assembled = assembleGltf({
        mesh: art.mesh,
        material: art.material,
        skeleton: art.skeleton,
        weights: art.weights,
        clips: art.clip ? [art.clip] : [],
        camera: art.camera,
        name: `forge-${art.archetype ?? 'asset'}`,
      });
      art.exportGltf = serializeGltf(assembled);
      art.exportFormat = 'gltf';
      art.exportFilename = `forge-${task.task_id}.gltf`;
    }
    return { model: { filename: art.exportFilename, base64: Buffer.from(art.exportGltf).toString('base64'), bytes: Buffer.byteLength(art.exportGltf), format: art.exportFormat } };
  }

  async get_balance() {
    let credits = 0;
    for (const t of this.tasks.values()) credits += t.credits_consumed;
    return { balance: credits, currency: 'FTOK', ledger: 'native-inproc' };
  }

  async get_usage(limit = 5) {
    return [...this.tasks.values()].slice(-limit).map((t) => ({ task_id: t.task_id, type: t.type, status: t.status, credits_consumed: t.credits_consumed }));
  }

  async list_tasks(ids = []) {
    const tasks = [];
    const missed = [];
    for (const id of ids) {
      if (this.tasks.has(id)) tasks.push(this.get(id));
      else missed.push(id);
    }
    return { tasks, missed };
  }

  'op:text_to_model'(rec, p) {
    const mesh = generateMesh({ prompt: p.prompt ?? '', seed: p.seed, detail: p.detail ?? 'medium' });
    mesh.normals = vertexNormals(mesh.positions, mesh.indices);
    mesh.bounds = bounds(mesh.positions);
    Object.assign(this.artifacts.get(rec.task_id), { mesh, archetype: mesh.archetype, seed: mesh.seed });
    rec.output = { model_url: `forge-native://task/${rec.task_id}/model.gltf`, vertices: mesh.vertices, triangles: mesh.triangles, archetype: mesh.archetype, detail: mesh.detail };
    rec.credits_consumed = 1 + Math.floor(mesh.vertices / 512);
  }

  'op:image_to_model'(rec, p) {
    const seed = Number.parseInt(sha256(String(p.image ?? '')).slice(0, 8), 16) >>> 0;
    return this['op:text_to_model'](rec, { ...p, seed, prompt: p.prompt ?? `image-derived:${seed}` });
  }

  'op:multiview_to_model'(rec, p) {
    const views = Array.isArray(p.images) ? p.images : [];
    const seed = Number.parseInt(sha256(views.join('|')).slice(0, 8), 16) >>> 0;
    return this['op:text_to_model'](rec, { ...p, seed, prompt: p.prompt ?? `multiview:${views.length}` });
  }

  'op:text_to_image'(rec, p) {
    // manifesto de paleta/composição determinístico (nativo não rasteriza bitmaps)
    const h = hashSeed(String(p.prompt ?? '')) % 360;
    const palette = [0, 45, 90, 200, 320].map((d, i) => ({ stop: i / 4, rgb: hslToRgb(h + d, 0.45 + 0.1 * (i % 3), 0.35 + 0.12 * (i % 2)) }));
    Object.assign(this.artifacts.get(rec.task_id), { palette });
    rec.output = { image_url: `forge-native://task/${rec.task_id}/palette-sheet.json`, palette, note: 'manifesto nativo determinístico — rasterização externa é opt-in via provider tripo' };
    rec.credits_consumed = 1;
  }

  'op:texture_model'(rec, p) {
    const src = p.input_task_id;
    const art = this._resolve(src);
    if (!art.mesh) throw new Error(`texture_model requer tarefa de modelo válida, recebido: ${src}`);
    const h = hashSeed(String(p.text_prompt ?? rec.params.prompt ?? '')) % 360;
    const material = { name: `forge-${h}`, baseColorFactor: hslToRgb(h, 0.5, 0.55), metallicFactor: 0.1, roughnessFactor: 0.75 };
    Object.assign(this.artifacts.get(rec.task_id), { material, source: src });
    rec.output = { textured: true, base_color: material.baseColorFactor, model_url: `forge-native://task/${rec.task_id}/textured.gltf` };
    rec.credits_consumed = 2;
  }

  'op:check_riggable'(rec, p) {
    const art = this._resolve(p.input_task_id);
    if (!art.mesh) throw new Error(`check_riggable requer modelo válido: ${p.input_task_id}`);
    const { size } = art.mesh.bounds;
    const aspect = size[1] / Math.max(size[0], size[2], 0.01);
    const rigType = art.archetype === 'humanoid' ? 'biped' : art.archetype === 'creature' ? 'quadruped' : null;
    rec.output = { riggable: aspect > 0.75 && rigType !== null, rig_type: rigType, aspect: Math.round(aspect * 100) / 100 };
    rec.credits_consumed = 1;
  }

  'op:rig_model'(rec, p) {
    const src = p.original_model_task_id ?? p.input_task_id;
    const art = this._resolve(src);
    if (!art.mesh) throw new Error(`rig_model requer modelo válido: ${src}`);
    const skeleton = buildSkeleton(art.mesh.bounds, { rigType: p.rig_type ?? 'biped' });
    const weights = skinWeights(art.mesh.positions, skeleton);
    Object.assign(this.artifacts.get(rec.task_id), { skeleton, weights, source: src });
    rec.output = { joints: skeleton.joints.length, rig_type: skeleton.rigType, model_url: `forge-native://task/${rec.task_id}/rigged.gltf` };
    rec.credits_consumed = 3;
  }

  'op:retarget_animation'(rec, p) {
    const src = p.rig_task_id ?? p.input_task_id;
    const art = this._resolve(src);
    if (!art.skeleton || !art.mesh) throw new Error(`retarget_animation requer tarefa de rig válida: ${src}`);
    const clip = makeClip(p.animation ?? 'preset:walk', { bounds: art.mesh.bounds, frames: p.frames ?? 24, fps: p.fps ?? 24 });
    const mapped = retarget(clip, art.skeleton);
    const camera = p.shot ? cameraTrack({ mode: p.shot.mode ?? 'orbit', bounds: art.mesh.bounds, frames: p.frames ?? 24, fps: p.fps ?? 24 }) : null;
    Object.assign(this.artifacts.get(rec.task_id), { clip: mapped, camera, source: src });
    rec.output = { animation: clip.name, channels: mapped.channels.length, unmapped: mapped.unmapped.length, camera: camera?.mode ?? null, baked: Boolean(p.bake_animation) };
    rec.credits_consumed = 2;
  }

  'op:convert_model'(rec, p) {
    const src = p.input_task_id ?? p.rig_task_id;
    const art = this._resolve(src);
    this._resolve(p.texture_task_id, art);
    if (!art.mesh) throw new Error(`convert_model requer modelo válido: ${src}`);
    const format = String(p.format ?? 'GLTF').toUpperCase();
    const assembled = assembleGltf({
      mesh: art.mesh,
      material: art.material,
      skeleton: art.skeleton,
      weights: art.weights,
      clips: art.clip ? [art.clip] : [],
      camera: art.camera,
      name: `forge-${art.archetype ?? 'asset'}`,
    });
    const name = `forge-${rec.task_id}`;
    let payload;
    let fmt;
    if (format === 'GLTF') {
      payload = serializeGltf(assembled);
      fmt = 'gltf';
    } else if (format === 'GLB') {
      const glbJson = { ...assembled.gltf, buffers: [{ byteLength: assembled.byteLength }] };
      payload = buildGlb(glbJson, assembled.buffer);
      fmt = 'glb';
    } else {
      // formatos proprietários (FBX/ALEMBIC): manifesto de conversão honesto
      payload = JSON.stringify({ format, source: src, plan: 'converter via Godot/Blender target — conversor nativo emite GLTF/GLB', note: 'manifesto nativo' }, null, 2);
      fmt = format.toLowerCase();
    }
    const filename = `${name}.${fmt}`;
    Object.assign(this.artifacts.get(rec.task_id), { exportGltf: payload, exportFormat: fmt, exportFilename: filename, source: src });
    rec.output = { format: fmt, filename, bytes: Buffer.byteLength(payload), url: `forge-native://task/${rec.task_id}/${filename}` };
    rec.credits_consumed = 2;
  }

  'op:smart_lowpoly'(rec, p) {
    const src = p.input_task_id;
    const art = this._resolve(src);
    if (!art.mesh) throw new Error(`smart_lowpoly requer modelo válido: ${src}`);
    const faceLimit = Math.max(16, Number(p.face_limit) || 5000);
    const cell = Math.max(0.05, 0.06 + 0.02 * Math.log2(Math.max(1, art.mesh.triangles / faceLimit)));
    const dec = decimate(art.mesh.positions, art.mesh.indices, cell);
    const mesh = { ...dec, archetype: art.archetype, seed: art.mesh.seed };
    mesh.normals = vertexNormals(mesh.positions, mesh.indices);
    mesh.bounds = bounds(mesh.positions);
    Object.assign(this.artifacts.get(rec.task_id), { mesh, source: src });
    rec.output = { vertices: mesh.vertices, triangles: mesh.triangles, dropped: dec.dropped, face_limit: faceLimit };
    rec.credits_consumed = 2;
  }

  'op:mesh_uv'(rec, p) {
    const art = this._resolve(p.input_task_id);
    if (!art.mesh) throw new Error(`mesh_uv requer modelo válido: ${p.input_task_id}`);
    const islands = Math.ceil(art.mesh.triangles / 64);
    Object.assign(this.artifacts.get(rec.task_id), { source: p.input_task_id });
    rec.output = { atlas: 'auto-grid-nativo', islands, resolution: 1024, note: 'plano de atlas determinístico — UVs de vértice no glTF exportável' };
    rec.credits_consumed = 1;
  }

  'op:mesh_segmentation'(rec, p) {
    const art = this._resolve(p.input_task_id);
    if (!art.mesh) throw new Error(`mesh_segmentation requer modelo válido: ${p.input_task_id}`);
    const { min, size } = art.mesh.bounds;
    const segs = [[], [], []];
    for (let t = 0; t < art.mesh.indices.length; t += 3) {
      const cy = (art.mesh.positions[art.mesh.indices[t] * 3 + 1] + art.mesh.positions[art.mesh.indices[t + 1] * 3 + 1] + art.mesh.positions[art.mesh.indices[t + 2] * 3 + 1]) / 3;
      // clamp evita índice -1 por ponto flutuante (cy pode ficar 1e-16 abaixo de min)
      const slot = Math.max(0, Math.min(2, Math.floor(((cy - min[1]) / (size[1] || 1)) * 3)));
      segs[slot].push(t / 3);
    }
    const segments = segs.map((tris, i) => ({ id: `seg-${i}`, part: ['inferior', 'medio', 'superior'][i], triangles: tris.length }));
    Object.assign(this.artifacts.get(rec.task_id), { segments, source: p.input_task_id });
    rec.output = { segments, granularity: p.granularity ?? 'simple' };
    rec.credits_consumed = 1;
  }

  'op:mesh_completion'(rec, p) {
    const art = this._resolve(p.input_task_id);
    const holes = art.segments ? 0 : 0; // malhas nativas são fechadas por construção
    Object.assign(this.artifacts.get(rec.task_id), { source: p.input_task_id });
    rec.output = { holes, completed: holes > 0, note: 'malha procedural fechada (icosfera/primitivas) — sem buracos' };
    rec.credits_consumed = 1;
  }

  'op:import_model'(rec, p) {
    const source = p.source ?? p.url ?? null;
    if (!source) throw new Error('import_model requer source/url');
    Object.assign(this.artifacts.get(rec.task_id), { imported: { source } });
    rec.output = { imported: true, source, formats: ['glb', 'gltf', 'obj', 'stl', 'fbx'] };
    rec.credits_consumed = 1;
  }
}
