// ZFORGE 3D — Articulação e animação (ZART)
// Articulação rígida hierárquica (pivôs + filhos), keyframes por canal.
// Modos de canal:
//   pulse — easing k³ exatamente como o animator do T08 snaptrap do Khaaos_Run:
//           k = 0.5 + sin(t·ω + φ)·0.5 ; e = k³ ; ângulo = rest − amp·e
//   sin   — oscilação suave: ângulo = rest + amp·sin(t·ω + φ)
//   loop  — rotação contínua: ângulo = rest + amp·(t/duração)·2π (ventais)
// ω = 2π·freqHz (freq 0.3024 Hz ≡ sin(t·1.9) do animator original).

import { quatFromEulerXYZ, quatNorm, AXIS_INDEX } from '../core/math.js';

export const CHANNEL_MODES = ['pulse', 'sin', 'loop'];

/** Ângulo (rad) do canal no instante t (s). */
export function angleAt(channel, t) {
  const { mode = 'pulse', rest = 0, amp = rest, freqHz = 0.3, phase = 0, duration = 1 } = channel;
  const w = 2 * Math.PI * freqHz;
  switch (mode) {
    case 'pulse': {
      const k = 0.5 + Math.sin(t * w + phase) * 0.5;
      const e = k * k * k; // easing cúbico k³
      return rest - amp * e;
    }
    case 'sin':
      return rest + amp * Math.sin(t * w + phase);
    case 'loop':
      return rest + amp * (t / Math.max(1e-6, duration)) * 2 * Math.PI;
    default:
      throw new Error(`modo de canal desconhecido: '${mode}'`);
  }
}

/**
 * Compila um clip de animação em keyframes de quaternion por canal.
 * @param {object} clip  { name, duration, channels:[{target, axis, mode, rest, amp, freqHz, phase}] }
 * @param {Map<string, number[]>} nodeEulers  id do nó -> euler base (transform do spec)
 * @param {number} samples  amostras por clip (distribuição uniforme, LOOP completo)
 * @returns {{ name, duration, channels:[{ nodeId, times:number[], quats:number[][] }] }}
 */
export function buildClipChannels(clip, nodeEulers, { samples = 48 } = {}) {
  const N = Math.max(2, samples | 0);
  const duration = Math.max(0.01, clip.duration || 1);
  const times = Array.from({ length: N }, (_, i) => (i / (N - 1)) * duration);
  const channels = [];
  for (const ch of clip.channels || []) {
    const base = nodeEulers.get(ch.target);
    if (!base) throw new Error(`animação '${clip.name}': alvo '${ch.target}' não existe`);
    if (!AXIS_INDEX.hasOwnProperty(ch.axis)) {
      throw new Error(`animação '${clip.name}': eixo inválido '${ch.axis}'`);
    }
    const quats = times.map((t) => {
      const e = [...base];
      e[AXIS_INDEX[ch.axis]] += angleAt(ch, t);
      return quatNorm(quatFromEulerXYZ(e[0], e[1], e[2]));
    });
    channels.push({ nodeId: ch.target, times, quats });
  }
  return { name: clip.name || 'clip', duration, channels };
}
