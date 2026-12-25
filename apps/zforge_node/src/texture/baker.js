// ZFORGE 3D — Baker procedural de texturas PBR (ZTEX/baker)
// "Substance-lite" nativo: FBM tileável -> albedo/normal(Sobel)/ORM.
// Convenção glTF: ORM = R:occlusão, G:roughness, B:metallic.
//
// Fase D (estado da arte 2026, cf. docs/estado-da-arte-2026.md): modo
// CASCADE — a ordem do consenso MCMat/MVPainter/UltraTex (albedo primeiro,
// MR condicionado no albedo por parte) + anti-ambiguidade metal/dielétrico
// estilo ReMeDi (cor base como blend das hipóteses all-metal ×
// all-dielectric, peso por texel) + F0 dielétrico derivado de IOR
// (KHR_materials_ior: IOR 1,5 -> F0 0,04) + pureza do albedo (nada de AO
// pintado na baseColor — o AO vive só no ORM.R, regra "remove lighting").

import { fbm2Tile } from '../core/noise.js';
import { encodePNG } from './png.js';
import { resolveMaterial } from '../materials/pbr.js';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';

const clamp01 = (x) => Math.min(1, Math.max(0, x));

/** F0 de Schlick para dielétrico a partir do IOR (KHR_materials_ior). */
export function f0FromIor(ior = 1.5) {
  if (!(ior >= 1)) throw new RangeError('ior precisa ser ≥ 1');
  const f = ((ior - 1) / (ior + 1)) ** 2;
  return +f.toFixed(4);
}

/** Amostra FBM tileável em coordenadas de pixel. */
function sampleFbm(x, y, size, opts) {
  const px = (x / size) * opts.period;
  const py = (y / size) * opts.period;
  return fbm2Tile(px, py, opts);
}

/**
 * Cozinha o conjunto de mapas PBR de um material.
 * @param {object} opts {
 *   size, seed, period, octaves, normalStrength, aoAmount,
 *   cascade = false — Fase D: albedo primeiro, ORM condicionado no albedo,
 *   ior = 1.5 — F0 dielétrico (KHR_materials_ior),
 *   metalContrast = 0.25 — variação espacial do peso metálico (wear/desgaste),
 *   lumContrast = 0.08 — modulação da roughness pela luminância do albedo
 * }
 * @returns {{ baseColor: Buffer, normal: Buffer, orm: Buffer, cascade?: object }}
 */
export function bakeSet(materialSpec, {
  size = 256, seed = 0, period = 4, octaves = 4, normalStrength = 2.2, aoAmount = 0.35,
  cascade = false, ior = 1.5, metalContrast = 0.25, lumContrast = 0.08,
} = {}) {
  const mat = resolveMaterial(materialSpec);
  const S = Math.max(16, Math.min(1024, size | 0));
  if (!(ior >= 1)) throw new RangeError('ior precisa ser ≥ 1');
  for (const [k, v] of Object.entries({ metalContrast, lumContrast })) {
    if (!(v >= 0 && v <= 1)) throw new RangeError(`${k} precisa estar em [0, 1]`);
  }

  const base = new Uint8Array(S * S * 4);
  const norm = new Uint8Array(S * S * 4);
  const orm = new Uint8Array(S * S * 4);

  // campo de altura compartilhado (p/ normal + AO)
  const height = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      height[y * S + x] = sampleFbm(x, y, S, { period, octaves, seed });
    }
  }

  const at = (x, y) => height[((y + S) % S) * S + ((x + S) % S)]; // wrap = tiling

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      const h = height[y * S + x];

      // ---- albedo (1º da cascata): cor base com variação de valor pelo FBM.
      // Pureza ("remove lighting"): NENHUM AO pintado aqui — AO vive no ORM.R.
      const jit = 0.82 + 0.36 * h; // ±18% em torno da cor base
      base[i] = clamp01(mat.baseColor[0] * jit) * 255;
      base[i + 1] = clamp01(mat.baseColor[1] * jit) * 255;
      base[i + 2] = clamp01(mat.baseColor[2] * jit) * 255;
      base[i + 3] = 255;

      // ---- normal: gradiente Sobel do height field (tangente) ----
      const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) -
        at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1)) * normalStrength;
      const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) -
        at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1)) * normalStrength;
      const len = Math.hypot(dx, dy, 1);
      norm[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      norm[i + 1] = ((-dy / len) * 0.5 + 0.5) * 255;
      norm[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      norm[i + 3] = 255;

      // ---- ORM (convenção glTF): R=AO, G=roughness, B=metallic ----
      const ao = 1 - aoAmount * (1 - h); // vales escurecem
      let roughJit = mat.roughness * (0.85 + 0.3 * (1 - h));
      let metalTexel = mat.metallic;
      if (cascade) {
        // Fase D — MR condicionado no albedo (2º da cascata):
        // (a) anti-ambiguidade estilo ReMeDi: peso metálico por texel em
        // torno de mat.metallic (hipótese all-metal × all-dielectric);
        const metalProb = clamp01(mat.metallic + metalContrast * (h - 0.5));
        // (b) roughness modulada pela luminância do albedo (côncavo/escuro
        // prende luz -> levemente mais áspero);
        const lum = (0.2126 * base[i] + 0.7152 * base[i + 1] + 0.0722 * base[i + 2]) / 255;
        roughJit = clamp01(roughJit * (1 + lumContrast * (0.5 - lum)));
        metalTexel = metalProb;
      }
      orm[i] = clamp01(ao) * 255;
      orm[i + 1] = clamp01(roughJit) * 255;
      orm[i + 2] = clamp01(metalTexel) * 255;
      orm[i + 3] = 255;
    }
  }

  const out = {
    size: S,
    baseColor: encodePNG(S, S, base),
    normal: encodePNG(S, S, norm),
    orm: encodePNG(S, S, orm),
  };
  if (cascade) {
    out.cascade = {
      enabled: true,
      order: ['albedo', 'normal', 'orm(condicionado ao albedo)'],
      ior,
      f0Dielectric: f0FromIor(ior),
      metalContrast,
      lumContrast,
      albedoPure: true, // sem AO na baseColor ("remove lighting")
      antiAmbiguity: 'ReMeDi-style: peso metal/dielétrico por texel no ORM.B',
    };
  }
  return out;
}

/** Grava o bakeSet em disco e devolve os caminhos (p/ referenciar no AssetSpec). */
export function bakePNGs(materialSpec, outDir, baseName, opts = {}) {
  const set = bakeSet(materialSpec, opts);
  mkdirSync(outDir, { recursive: true });
  const paths = {
    baseColor: join(outDir, `${baseName}_baseColor.png`),
    normal: join(outDir, `${baseName}_normal.png`),
    orm: join(outDir, `${baseName}_orm.png`),
  };
  for (const [k, buf] of Object.entries(set)) {
    if (k === 'size' || k === 'cascade') continue;
    writeFileSync(paths[k], buf);
  }
  return { paths, set };
}

// ---------------------------------------------------------------------------
// Próxima onda — cascade PBR POR PARTES (MVPainter, cf. estado-da-arte §1/§6)
// ---------------------------------------------------------------------------

/** FNV-1a 32-bit — derivação determinística de seed por partId. */
export function hashPartId(partId) {
  let h = 0x811c9dc5;
  const s = String(partId);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * Cascade PBR por partes (a segmentação nativa zero-dependência): cada parte
 * do asset (primitiva/material no glTF) é cozida em cascata COMPLETA com
 * (a) seed derivada deterministicamente de `partId` (FNV-1a + base seed) —
 * texturas distintas por parte sem colisão e reprodutíveis byte-a-byte;
 * (b) MR condicionado À PARTE: overrides por parte (metallic/roughness/
 * baseColor) entram ANTES da cascata, então o ReMeDi por texel e a
 * modulação por luminância operam sobre o material já condicionado —
 * exatamente a ordem do consenso MVPainter/MCMat (segmentação por partes
 * condiciona o MR, nunca o contrário).
 * @param {Array<{partId: string|number, preset: object|string, overrides?: object}>} parts
 * @param {object} opts opts do bakeSet + { seedBase = 0 }
 * @returns {{ parts: [{partId, seedUsed, set}], report }}
 */
export function bakeParts(parts, opts = {}) {
  if (!Array.isArray(parts) || parts.length === 0) {
    throw new RangeError('parts precisa ser uma lista não vazia de {partId, preset}');
  }
  const { seedBase = 0, ...bakeOpts } = opts;
  const out = { parts: [], report: { parts: parts.length, seedDerivation: 'fnv1a32(partId) + seedBase', cascadeOrder: ['albedo', 'normal', 'orm(condicionado por parte)'] } };
  for (const p of parts) {
    if (p == null || (p.partId ?? '') === '' ) throw new RangeError('cada parte precisa de partId');
    const spec = { ...(typeof p.preset === 'string' ? { preset: p.preset } : p.preset), ...p.overrides };
    const seedUsed = (seedBase + hashPartId(p.partId)) >>> 0;
    const set = bakeSet(spec, { ...bakeOpts, seed: seedUsed, cascade: true });
    set.cascade.partId = String(p.partId);
    set.cascade.partAware = true;
    out.parts.push({ partId: p.partId, seedUsed, set });
  }
  return out;
}
