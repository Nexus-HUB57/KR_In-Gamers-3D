// ZFORGE 3D — PRNG determinístico (mulberry32) + hash de seeds
// Todo o pipeline é determinístico: mesma seed => mesmo asset, byte a byte.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a 32 bits — converte strings (nomes de asset, tags) em seeds numéricas. */
export function hashSeed(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Aceita seed numérica ou string; devolve PRNG pronto. */
export function rngFromSeed(seed = 0) {
  const n = typeof seed === 'string' ? hashSeed(seed) : (seed >>> 0);
  return mulberry32(n);
}
