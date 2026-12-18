// ZFORGE 3D — Baker procedural de texturas PBR (ZTEX/baker)
// "Substance-lite" nativo: FBM tileável -> albedo/normal(Sobel)/ORM.
// Convenção glTF: ORM = R:occlusão, G:roughness, B:metallic.

import { fbm2Tile } from '../core/noise.js';
import { encodePNG } from './png.js';
import { resolveMaterial } from '../materials/pbr.js';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';

const clamp01 = (x) => Math.min(1, Math.max(0, x));

/** Amostra FBM tileável em coordenadas de pixel. */
function sampleFbm(x, y, size, opts) {
  const px = (x / size) * opts.period;
  const py = (y / size) * opts.period;
  return fbm2Tile(px, py, opts);
}

/**
 * Cozinha o conjunto de mapas PBR de um material.
 * @returns {{ baseColor: Buffer, normal: Buffer, orm: Buffer }} PNGs em memória
 */
export function bakeSet(materialSpec, { size = 256, seed = 0, period = 4, octaves = 4, normalStrength = 2.2, aoAmount = 0.35 } = {}) {
  const mat = resolveMaterial(materialSpec);
  const S = Math.max(16, Math.min(1024, size | 0));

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

      // ---- albedo: cor base com variação de valor pelo FBM ----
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
      const roughJit = mat.roughness * (0.85 + 0.3 * (1 - h));
      orm[i] = clamp01(ao) * 255;
      orm[i + 1] = clamp01(roughJit) * 255;
      orm[i + 2] = clamp01(mat.metallic) * 255;
      orm[i + 3] = 255;
    }
  }

  return {
    size: S,
    baseColor: encodePNG(S, S, base),
    normal: encodePNG(S, S, norm),
    orm: encodePNG(S, S, orm),
  };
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
    if (k === 'size') continue;
    writeFileSync(paths[k], buf);
  }
  return { paths, set };
}
