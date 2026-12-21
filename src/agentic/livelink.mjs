// Camada Agentic SDK · rig + live action nativos
// Esqueleto bípede com nomes compatíveis Mixamo (retarget direto de presets),
// pesos de skin por proximidade (2 influências), clipes procedurais
// (idle/walk/run/jump) e trilho de câmera para shots de live action (orbita/
// dolly). Tudo determinístico e sem rede — live action genuíno ponta a ponta.

import { mulberry32 } from './channels.mjs';

export const RIG_TYPES = ['biped', 'quadruped'];
export const ANIMATION_PRESETS = ['preset:idle', 'preset:walk', 'preset:run', 'preset:jump'];

const TAU = Math.PI * 2;
const D2R = Math.PI / 180;

function normalize(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

// Esqueleto humanoide padrão (20 juntas, hierarquia pai→filho, nomes Mixamo).
// Posições proporcionais aos bounds da malha — mesmo asset gerado, mesmo rig.
export function buildSkeleton(bounds, { rigType = 'biped' } = {}) {
  if (!RIG_TYPES.includes(rigType)) throw new Error(`rig_type não suportado: ${rigType}`);
  const { min, size, center } = bounds;
  const h = Math.max(size[1], 0.1);
  const w = Math.max(size[0], 0.1);
  const y = (f) => min[1] + h * f;
  const cx = center[0];
  const cz = center[2];
  const J = (name, parent, pos) => ({ name, parent, pos });
  const joints = [
    J('Hips', null, [cx, y(0.53), cz]),
    J('Spine', 'Hips', [cx, y(0.6), cz]),
    J('Spine1', 'Spine', [cx, y(0.67), cz]),
    J('Spine2', 'Spine1', [cx, y(0.74), cz]),
    J('Neck', 'Spine2', [cx, y(0.8), cz]),
    J('Head', 'Neck', [cx, y(0.87), cz]),
    J('LeftShoulder', 'Spine2', [cx + 0.08 * w, y(0.78), cz]),
    J('LeftArm', 'LeftShoulder', [cx + 0.18 * w, y(0.76), cz]),
    J('LeftForeArm', 'LeftArm', [cx + 0.32 * w, y(0.72), cz]),
    J('LeftHand', 'LeftForeArm', [cx + 0.44 * w, y(0.68), cz]),
    J('RightShoulder', 'Spine2', [cx - 0.08 * w, y(0.78), cz]),
    J('RightArm', 'RightShoulder', [cx - 0.18 * w, y(0.76), cz]),
    J('RightForeArm', 'RightArm', [cx - 0.32 * w, y(0.72), cz]),
    J('RightHand', 'RightForeArm', [cx - 0.44 * w, y(0.68), cz]),
    J('LeftUpLeg', 'Hips', [cx + 0.11 * w, y(0.5), cz]),
    J('LeftLeg', 'LeftUpLeg', [cx + 0.11 * w, y(0.27), cz]),
    J('LeftFoot', 'LeftLeg', [cx + 0.11 * w, y(0.05), cz]),
    J('RightUpLeg', 'Hips', [cx - 0.11 * w, y(0.5), cz]),
    J('RightLeg', 'RightUpLeg', [cx - 0.11 * w, y(0.27), cz]),
    J('RightFoot', 'RightLeg', [cx - 0.11 * w, y(0.05), cz]),
  ];
  const byName = new Map(joints.map((j, i) => [j.name, i]));
  joints.forEach((j, i) => {
    j.index = i;
    if (j.parent === null) {
      j.parentIndex = -1;
    } else {
      const p = byName.get(j.parent);
      if (p === undefined || p >= i) throw new Error(`hierarquia inválida em ${j.name}`);
      j.parentIndex = p;
    }
  });
  return { joints, rigType, bounds };
}

// pesos de skin por proximidade: 2 juntas mais próximas, soma = 1
export function skinWeights(positions, skeleton, { influences = 2 } = {}) {
  const joints = skeleton.joints;
  const j0 = [];
  const j1 = [];
  const w0 = [];
  const w1 = [];
  for (let i = 0; i < positions.length; i += 3) {
    const p = [positions[i], positions[i + 1], positions[i + 2]];
    let best = [Infinity, Infinity];
    let bi = [0, 0];
    for (const j of joints) {
      const d = Math.hypot(p[0] - j.pos[0], p[1] - j.pos[1], p[2] - j.pos[2]);
      if (d < best[0]) {
        best[1] = best[0];
        bi[1] = bi[0];
        best[0] = d;
        bi[0] = j.index;
      } else if (d < best[1]) {
        best[1] = d;
        bi[1] = j.index;
      }
    }
    const sum = best[0] + best[1] || 1;
    j0.push(bi[0]);
    j1.push(bi[1]);
    w0.push(best[1] / sum); // mais próxima ⇒ peso maior (inverso da distância)
    w1.push(best[0] / sum);
  }
  return { joints0: j0, joints1: j1, weights0: w0, weights1: w1 };
}

// quaternions (glTF: [x, y, z, w]) — euler XYZ composto por multiplicação de eixos
function quatAxis(axis, angle) {
  const s = Math.sin(angle / 2);
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)];
}
function quatMul(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}
export function eulerToQuat(x = 0, y = 0, z = 0) {
  return quatMul(quatMul(quatAxis([1, 0, 0], x), quatAxis([0, 1, 0], y)), quatAxis([0, 0, 1], z));
}
export function quatFromBasis(x, y, z) {
  // de base ortonormal (colunas) para quaternion — câmera live action
  const m00 = x[0], m10 = x[1], m20 = x[2];
  const m01 = y[0], m11 = y[1], m21 = y[2];
  const m02 = z[0], m12 = z[1], m22 = z[2];
  const trace = m00 + m11 + m22;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1);
    return [(m21 - m12) * s, (m02 - m20) * s, (m10 - m01) * s, 0.25 / s];
  }
  if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    return [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  }
  if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    return [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s];
  }
  const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
  return [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s];
}

// clip procedural: cada preset é uma função determinística de t → rotações (rad)
export function makeClip(preset = 'preset:idle', { bounds, frames = 24, fps = 24, seed = 0 } = {}) {
  if (!ANIMATION_PRESETS.includes(preset)) {
    throw new Error(`preset de animação não suportado: ${preset} (use ${ANIMATION_PRESETS.join(', ')})`);
  }
  if (!bounds) throw new TypeError('clip precisa de bounds da malha');
  const rng = mulberry32(seed >>> 0);
  const phase = rng() * TAU;
  const duration = { 'preset:idle': 2, 'preset:walk': 1, 'preset:run': 0.7, 'preset:jump': 1.2 }[preset];
  const n = Math.max(2, frames);
  const times = Array.from({ length: n }, (_, i) => (i / (n - 1)) * duration);
  const h = bounds.size[1];
  const chan = {};
  const rot = (joint, fn) => {
    chan[joint] ??= { node: joint, path: 'rotation', times, values: [] };
    for (const t of times) chan[joint].values.push(eulerToQuat(...fn(t)));
  };
  const hipsY = bounds.min[1] + h * 0.53;
  const tr = (joint, fn) => {
    chan[joint] ??= { node: joint, path: 'translation', times, values: [] };
    for (const t of times) chan[joint].values.push(fn(t));
  };

  if (preset === 'preset:idle') {
    rot('Spine2', (t) => [0.035 * Math.sin(TAU * 0.5 * t + phase), 0, 0]);
    rot('Spine1', (t) => [0.018 * Math.sin(TAU * 0.5 * t + phase), 0, 0]);
    rot('LeftArm', (t) => [0, 0, 0.06 * Math.sin(TAU * 0.5 * t + phase)]);
    rot('RightArm', (t) => [0, 0, -0.06 * Math.sin(TAU * 0.5 * t + phase)]);
    rot('Head', (t) => [0.02 * Math.sin(TAU * 0.5 * t + phase + 1.3), 0, 0]);
  } else if (preset === 'preset:walk') {
    rot('LeftUpLeg', (t) => [0.6 * Math.sin(TAU * t + phase), 0, 0]);
    rot('RightUpLeg', (t) => [0.6 * Math.sin(TAU * t + phase + Math.PI), 0, 0]);
    rot('LeftLeg', (t) => [0.45 * (1 - Math.cos(TAU * t + phase)) / 2, 0, 0]);
    rot('RightLeg', (t) => [0.45 * (1 - Math.cos(TAU * t + phase + Math.PI)) / 2, 0, 0]);
    rot('LeftArm', (t) => [-0.4 * Math.sin(TAU * t + phase), 0, 0.08]);
    rot('RightArm', (t) => [0.4 * Math.sin(TAU * t + phase), 0, -0.08]);
    rot('Spine1', (t) => [0.06, 0.05 * Math.sin(TAU * t + phase), 0]);
    tr('Hips', (t) => [bounds.center[0], hipsY + 0.025 * h * Math.abs(Math.sin(TAU * 2 * t + phase)), bounds.center[2]]);
  } else if (preset === 'preset:run') {
    rot('LeftUpLeg', (t) => [1.0 * Math.sin(TAU * 2 * t + phase), 0, 0]);
    rot('RightUpLeg', (t) => [1.0 * Math.sin(TAU * 2 * t + phase + Math.PI), 0, 0]);
    rot('LeftLeg', (t) => [0.9 * (1 - Math.cos(TAU * 2 * t + phase)) / 2, 0, 0]);
    rot('RightLeg', (t) => [0.9 * (1 - Math.cos(TAU * 2 * t + phase + Math.PI)) / 2, 0, 0]);
    rot('LeftArm', (t) => [-0.8 * Math.sin(TAU * 2 * t + phase), 0, 0.1]);
    rot('RightArm', (t) => [0.8 * Math.sin(TAU * 2 * t + phase), 0, -0.1]);
    rot('Spine1', (t) => [0.22, 0.08 * Math.sin(TAU * 2 * t + phase), 0]);
    tr('Hips', (t) => [bounds.center[0], hipsY + 0.05 * h * Math.abs(Math.sin(TAU * 4 * t + phase)), bounds.center[2]]);
  } else if (preset === 'preset:jump') {
    const squat = (t) => Math.max(0, Math.sin(2 * Math.PI * (t / duration)));
    const air = (t) => Math.max(0, Math.sin(Math.PI * (t / duration)));
    rot('LeftUpLeg', (t) => [-0.7 * squat(t) + 0.3 * air(t), 0, 0]);
    rot('RightUpLeg', (t) => [-0.7 * squat(t) + 0.3 * air(t), 0, 0]);
    rot('LeftLeg', (t) => [0.9 * squat(t), 0, 0]);
    rot('RightLeg', (t) => [0.9 * squat(t), 0, 0]);
    rot('LeftArm', (t) => [-0.9 * air(t), 0, 0.1]);
    rot('RightArm', (t) => [-0.9 * air(t), 0, -0.1]);
    rot('Spine1', (t) => [0.25 * squat(t) - 0.1 * air(t), 0, 0]);
    tr('Hips', (t) => [bounds.center[0], hipsY - 0.08 * h * squat(t) + 0.3 * h * air(t), bounds.center[2]]);
  }
  return { name: preset, duration, fps, frames: n, channels: Object.values(chan) };
}

// retarget nativo: mapeia canais do clip para os índices de juntas do rig alvo
export function retarget(clip, skeleton) {
  if (!clip || !Array.isArray(clip.channels)) throw new TypeError('clip inválido');
  const map = new Map(skeleton.joints.map((j) => [j.name.toLowerCase(), j.index]));
  const channels = [];
  const unmapped = [];
  for (const c of clip.channels) {
    const idx = map.get(String(c.node).toLowerCase());
    if (idx === undefined) {
      unmapped.push(c.node);
      continue;
    }
    channels.push({ node: idx, path: c.path, times: c.times, values: c.values });
  }
  return { clip: clip.name, channels, unmapped, skeletonJoints: skeleton.joints.length };
}

// trilho de câmera para o shot de live action: orbit | dolly
export function cameraTrack({ mode = 'orbit', bounds, frames = 24, fps = 24, revolutions = 1, seed = 0 } = {}) {
  if (!['orbit', 'dolly'].includes(mode)) throw new Error(`modo de câmera não suportado: ${mode}`);
  if (!bounds) throw new TypeError('cameraTrack precisa de bounds');
  const rng = mulberry32(seed >>> 0);
  const phase = rng() * TAU;
  const duration = frames / fps;
  const { center, size } = bounds;
  const r0 = Math.max(size[0], size[2]) * 1.6 + size[1] * 0.6;
  const n = Math.max(2, frames);
  const times = Array.from({ length: n }, (_, i) => (i / (n - 1)) * duration);
  const target = [center[0], center[1] + size[1] * 0.1, center[2]];
  const translations = [];
  const rotations = [];
  for (let i = 0; i < n; i++) {
    const f = i / (n - 1);
    const radius = mode === 'orbit' ? r0 : r0 * (1 - 0.4 * f);
    const ang = phase + f * TAU * revolutions;
    const pos = [target[0] + radius * Math.cos(ang), target[1] + size[1] * 0.18, target[2] + radius * Math.sin(ang)];
    // glTF: câmera olha para −Z ⇒ base z = normalize(pos − target)
    const z = normalize([pos[0] - target[0], pos[1] - target[1], pos[2] - target[2]]);
    const x = normalize(cross([0, 1, 0], z));
    const y = cross(z, x);
    translations.push(pos);
    rotations.push(quatFromBasis(x, y, z));
  }
  return { mode, times, translations, rotations, target, fov: 50 * D2R };
}
