// ZFORGE 3D — Materiais PBR (ZMAT)
// Workflow metallic-roughness (glTF 2.0 / Unity / UE5 / Godot importam nativamente).
// Fatores: baseColor, metallic, roughness, emissive, alpha, doubleSided.

export function hexToRGB(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export class MaterialPBR {
  constructor({
    name = 'material',
    baseColor = '#cccccc',
    metallic = 0,
    roughness = 0.5,
    emissive = '#000000',
    emissiveStrength = 1,
    alpha = 1,
    doubleSided = false,
    normalScale = 1,
    occlusionStrength = 1,
    maps = null, // { baseColor, orm, normal } — caminhos de PNG p/ embutir no GLB
  } = {}) {
    this.name = name;
    this.baseColor = typeof baseColor === 'string' ? hexToRGB(baseColor) : [...baseColor];
    this.metallic = metallic;
    this.roughness = roughness;
    this.emissive = typeof emissive === 'string' ? hexToRGB(emissive) : [...emissive];
    this.emissiveStrength = emissiveStrength;
    this.alpha = alpha;
    this.doubleSided = doubleSided;
    this.normalScale = normalScale;
    this.occlusionStrength = occlusionStrength;
    this.maps = maps;
  }
}

/**
 * Biblioteca de presets — "smart materials" nativos.
 * Nomes alinhados aos distritos do Khaaos_Run (Priadus): moss, acid, swampRoot, vine.
 */
export const PRESETS = {
  // metais
  iron:         { baseColor: '#8a8d91', metallic: 1.0, roughness: 0.45 },
  gold:         { baseColor: '#ffd479', metallic: 1.0, roughness: 0.18 },
  copper:       { baseColor: '#e0835a', metallic: 1.0, roughness: 0.25 },
  brushedSteel: { baseColor: '#c9cdd2', metallic: 1.0, roughness: 0.32 },
  chrome:       { baseColor: '#eef1f4', metallic: 1.0, roughness: 0.06 },
  // superfícies orgânicas / jogo
  moss:         { baseColor: '#4a7a3a', metallic: 0.0, roughness: 0.92 },
  bark:         { baseColor: '#5b4230', metallic: 0.0, roughness: 0.95 },
  swampRoot:    { baseColor: '#4a3a28', metallic: 0.0, roughness: 0.88 },
  vine:         { baseColor: '#3d6b34', metallic: 0.0, roughness: 0.85 },
  acid:         { baseColor: '#8cff2e', metallic: 0.15, roughness: 0.3, emissive: '#49e00c', emissiveStrength: 1.6 },
  toxicSlime:   { baseColor: '#9fd31f', metallic: 0.0, roughness: 0.42, emissive: '#2a4d00', emissiveStrength: 0.6 },
  // minerais
  obsidian:     { baseColor: '#12161c', metallic: 0.1, roughness: 0.22 },
  stone:        { baseColor: '#8f8f8a', metallic: 0.0, roughness: 0.9 },
  sandstone:    { baseColor: '#c9b18a', metallic: 0.0, roughness: 0.95 },
  jade:         { baseColor: '#3fa88a', metallic: 0.0, roughness: 0.35 },
  // sintéticos
  bone:         { baseColor: '#e8e0c8', metallic: 0.0, roughness: 0.7 },
  plasticWhite: { baseColor: '#f2f2f2', metallic: 0.0, roughness: 0.35 },
  plasticRed:   { baseColor: '#c62828', metallic: 0.0, roughness: 0.4 },
  rubberDark:   { baseColor: '#1c1c1e', metallic: 0.0, roughness: 0.98 },
};

export function listPresets() {
  return Object.entries(PRESETS).map(([name, p]) => ({
    name,
    baseColor: p.baseColor,
    metallic: p.metallic,
    roughness: p.roughness,
    emissive: p.emissive ?? '#000000',
  }));
}

/**
 * Resolve o material declarado no AssetSpec:
 * { preset: 'acid', ...overrides }  ou  { baseColor:'#..', metallic, roughness }
 */
export function resolveMaterial(spec = {}) {
  if (spec.preset) {
    const base = PRESETS[spec.preset];
    if (!base) throw new Error(`preset desconhecido: '${spec.preset}' (use listPresets())`);
    return new MaterialPBR({ ...base, ...spec, name: spec.name ?? spec.preset });
  }
  return new MaterialPBR({ ...spec, name: spec.name ?? 'material' });
}
