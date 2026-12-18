// ZFORGE 3D — Ruído de valor + FBM nativos (ZGK/noise)
// Hash inteiro determinístico => sem dependência de simplex externa.
// valueNoise2Tile: ruído 2D tileável (para texturas PBR sem costura).

const U32 = 4294967296;

function hash3i(x, y, z, seed) {
  let h = (Math.imul(x | 0, 0x9e3779b1) ^ Math.imul(y | 0, 0x85ebca77) ^
    Math.imul(z | 0, 0xc2b2ae3d) ^ Math.imul(seed | 0, 0x27d4eb2f)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / U32; // [0,1)
}

const smooth = (t) => t * t * (3 - 2 * t); // smoothstep de Hermite

/** Ruído de valor 3D (interpolação trilinear no lattice). Saída em [0,1). */
export function valueNoise3(x, y, z, seed = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const fx = smooth(x - xi), fy = smooth(y - yi), fz = smooth(z - zi);
  const c = (dx, dy, dz) => hash3i(xi + dx, yi + dy, zi + dz, seed);
  const lerp = (a, b, t) => a + (b - a) * t;
  const x00 = lerp(c(0, 0, 0), c(1, 0, 0), fx);
  const x10 = lerp(c(0, 1, 0), c(1, 1, 0), fx);
  const x01 = lerp(c(0, 0, 1), c(1, 0, 1), fx);
  const x11 = lerp(c(0, 1, 1), c(1, 1, 1), fx);
  return lerp(lerp(x00, x10, fy), lerp(x01, x11, fy), fz);
}

/** Fractal Brownian Motion 3D. Saída aproximada em [0,1]. */
export function fbm3(x, y, z, { octaves = 4, lacunarity = 2.0, gain = 0.5, seed = 0 } = {}) {
  let amp = 1, freq = 1, sum = 0, norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise3(x * freq, y * freq, z * freq, (seed + o * 101) | 0);
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return norm > 0 ? sum / norm : 0;
}

const wrap = (i, p) => ((i % p) + p) % p;

/** Ruído de valor 2D TILEÁVEL (lattice com wrap no período). Para texturas. */
export function valueNoise2Tile(x, y, period = 4, seed = 0) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = smooth(x - xi), fy = smooth(y - yi);
  const p = Math.max(1, period | 0);
  const c = (dx, dy) => hash3i(wrap(xi + dx, p), wrap(yi + dy, p), 7, seed);
  const lerp = (a, b, t) => a + (b - a) * t;
  return lerp(lerp(c(0, 0), c(1, 0), fx), lerp(c(0, 1), c(1, 1), fx), fy);
}

/** FBM 2D tileável — base da síntese de texturas PBR (Substance-lite nativo). */
export function fbm2Tile(x, y, { period = 4, octaves = 4, lacunarity = 2.0, gain = 0.5, seed = 0 } = {}) {
  let amp = 1, freq = 1, sum = 0, norm = 0;
  for (let o = 0; o < octaves; o++) {
    // período escala com a frequência para manter o tiling em cada oitava
    sum += amp * valueNoise2Tile(x * freq, y * freq, period * freq, (seed + o * 131) | 0);
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return norm > 0 ? sum / norm : 0;
}

export { hash3i };
