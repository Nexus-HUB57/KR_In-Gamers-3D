// Forge3D Studio · skills — pacotes declarativos de receita (formato rodin3d-skills)
//
// Engenharia reversa de DeemosTech/rodin3d-skills: o pacote lá é
// SKILL.md (frontmatter + documentação) + scripts executáveis. A Studio
// mantém o MESMO formato de pacote (frontmatter `name/description/metadata`,
// seções Overview/Quick Start/Parameter Reference/Usage Recipes/Error
// Handling) — mas a execução é 100% NATIVA (zero vendor, zero rede): cada
// skill aponta para uma implementação aqui embaixo, testável por
// node --test. O adapter de vendors externos (Tripo etc.) continua opt-in
// e FORA do caminho crítico (src/agentic/tripo.mjs).

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateMesh, vertexNormals, decimate } from '../agentic/geometry.mjs';
import { assembleGltf, serializeGltf } from '../agentic/gltf.mjs';
import { prefilterMipChain, roughnessToSigma } from './envmap.mjs';
import { poissonDisk } from './poisson.mjs';
import { auditGlb, G100_BUDGETS } from './audit.mjs';
import { listAgents, runAgent } from './agents.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const SKILLS_DIR = resolve(__dirname, '../../skills');

// Skills oficiais da Studio (R4) — cada uma com SKILL.md em skills/<nome>/
export const STUDIO_SKILLS = ['blueprint-to-scene', 'pbr-material-recipe', 'hdri-lighting-recipe', 'gltf-optimization', 'hyper3d-agent-bridge'];

const REQUIRED_SECTIONS = ['## Overview', '## Quick Start', '## Parameter Reference', '## Usage Recipes', '## Error Handling'];

// Parser YAML-minimalista para o frontmatter do SKILL.md (rodin format):
// `key: value` no topo, bloco `metadata:` com chaves indentadas 2 espaços,
// listas como `a, b, c`.
export function parseFrontmatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return { data: null, body: text };
  const data = { metadata: {} };
  let inMeta = false;
  for (const raw of m[1].split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const indented = /^\s{2,}(\w[\w-]*):\s*(.*)$/.exec(raw);
    const top = /^(\w[\w-]*):\s*(.*)$/.exec(raw);
    if (indented && inMeta) {
      data.metadata[indented[1]] = maybeList(indented[2]);
    } else if (top) {
      inMeta = top[1] === 'metadata';
      if (!inMeta) data[top[1]] = maybeList(top[2]);
    }
  }
  return { data, body: text.slice(m[0].length) };
}

function maybeList(v) {
  const s = String(v ?? '').trim();
  if (s.startsWith('[')) return s.slice(1, -1).split(',').map((x) => x.trim()).filter(Boolean);
  return s;
}

// Lê e valida um pacote de skill: frontmatter completo + seções obrigatórias.
export function readSkill(name, { dir = SKILLS_DIR } = {}) {
  const skillDir = join(dir, name);
  const skillMd = join(skillDir, 'SKILL.md');
  if (!existsSync(skillMd)) return { name, valid: false, errors: [`SKILL.md ausente em ${name}`] };
  const text = readFileSync(skillMd, 'utf8');
  const { data, body } = parseFrontmatter(text);
  const errors = [];
  if (!data) errors.push('frontmatter ausente (--- … ---)');
  else {
    if (!data.name) errors.push('frontmatter sem name');
    if (!data.description) errors.push('frontmatter sem description');
    if (!data.metadata?.version) errors.push('metadata.version ausente');
    if (data.name && data.name !== name) errors.push(`frontmatter name '${data.name}' ≠ pasta '${name}'`);
  }
  const sections = REQUIRED_SECTIONS.filter((s) => body.includes(s));
  for (const s of REQUIRED_SECTIONS) {
    if (!body.includes(s)) errors.push(`seção obrigatória ausente: ${s}`);
  }
  return {
    name,
    valid: errors.length === 0,
    errors,
    sections,
    description: data?.description ?? '',
    metadata: data?.metadata ?? {},
    body,
    dir: skillDir,
  };
}

// Lista todos os pacotes e o veredito de lint de cada um.
export function listSkills({ dir = SKILLS_DIR } = {}) {
  let names;
  try {
    names = readdirSync(dir).filter((f) => existsSync(join(dir, f, 'SKILL.md'))).sort();
  } catch {
    names = [];
  }
  return names.map((n) => {
    const r = readSkill(n, { dir });
    return { name: r.name, valid: r.valid, errors: r.errors, description: r.description, version: r.metadata?.version ?? null };
  });
}

// ── Implementações nativas das skills ────────────────────────────────────────

// blueprint-to-scene: blueprint declarativo → cena nativa → GLB (LOD0 na
// cena, plano LOD completo — mesmo contrato do exportador nativo glb_export).
export function compileBlueprint({ name = 'SM_Forge_Prop', prompt = '', seed = 0, detail = 'medium', material, lodRatios = [1, 0.5, 0.25, 0.12], trisLod0 = G100_BUDGETS.trisLod0 } = {}) {
  const mesh = generateMesh({ prompt, seed, detail });
  if (!mesh.positions?.length) throw new TypeError('generateMesh não produziu posições');
  const normals = vertexNormals(mesh.positions, mesh.indices);

  // plano de LOD real: busca binária pelo MENOR cellSize que atinge o alvo
  // do degrau (decimate é monotônico em cellSize — célula maior, menos tris)
  const lodPlan = [];
  let prevTris = mesh.triangles;
  for (let i = 0; i < lodRatios.length; i++) {
    const target = Math.max(8, Math.floor(Math.min(mesh.triangles, trisLod0) * lodRatios[i]));
    let actual = mesh.triangles;
    let chosen = 0;
    if (i > 0) {
      // lo: célula que não atinge; hi: célula que atinge (predicato monotônico)
      let lo = 0.02;
      let hi = 4.0;
      actual = decimate(mesh.positions, mesh.indices, lo).triangles;
      if (actual <= target) {
        chosen = lo;
      } else {
        for (let it = 0; it < 18; it++) {
          const mid = (lo + hi) / 2;
          actual = decimate(mesh.positions, mesh.indices, mid).triangles;
          if (actual <= target) hi = mid;
          else lo = mid;
        }
        chosen = hi;
        actual = decimate(mesh.positions, mesh.indices, hi).triangles;
      }
    }
    if (i > 0 && actual >= prevTris) throw new Error(`plano LOD não monotônico em LOD${i} (${actual} ≥ ${prevTris})`);
    lodPlan.push({ lod: i, node: `${name}_LOD${i}`, targetTris: target, actualTris: Math.floor(actual), cellSize: Number(chosen.toFixed(4)), ratio: lodRatios[i], metTarget: actual <= target });
    prevTris = Math.floor(actual);
  }

  const assembled = assembleGltf({
    mesh: { positions: mesh.positions, indices: mesh.indices, normals },
    material: { name: `M_${name.replace(/^SM_/, '')}`, ...material },
    name,
  });

  return {
    name,
    archetype: mesh.archetype,
    seed: mesh.seed,
    scene: { nodes: lodPlan.map((l) => l.node), inScene: [`${name}_LOD0`] },
    lodPlan,
    lod0Tris: mesh.triangles,
    withinBudget: mesh.triangles <= trisLod0,
    export: { format: 'gltf-base64', bytes: assembled.byteLength, data: Buffer.from(serializeGltf(assembled)).toString('base64') },
  };
}

// pbr-material-recipe: empacotamento ORM (regra 06/07 das convenções —
// R=AO, G=Roughness, B=Metallic) + orm_factors (contrato do pbr_orm.wgsl).
export function packORM({ ao = 1, roughness = 0.75, metallic = 0.1, size = 4, aoStrength = 1, alphaCutoff = 1 } = {}) {
  for (const [k, v] of Object.entries({ ao, roughness, metallic, aoStrength, alphaCutoff })) {
    if (!(v >= 0 && v <= 1)) throw new RangeError(`${k} precisa estar em [0, 1]`);
  }
  if (!Number.isInteger(size) || size < 1 || size > 1024) throw new RangeError('size precisa ser inteiro em [1, 1024]');
  const pixels = new Uint8Array(size * size * 3);
  const put = Math.round(ao * 255);
  const putG = Math.round(roughness * 255);
  const putB = Math.round(metallic * 255);
  for (let i = 0; i < pixels.length; i += 3) {
    pixels[i] = put;
    pixels[i + 1] = putG;
    pixels[i + 2] = putB;
  }
  return {
    format: 'ORM-RGB8 (R=AO, G=Roughness, B=Metallic)',
    width: size,
    height: size,
    channels: 3,
    pixels,
    ormFactors: [aoStrength, roughness, metallic, alphaCutoff], // x=AO, y=rough, z=metal, w=alpha cutoff
    note: 'encoder PNG fica no W1 (zforge_texture_bake) — aqui o empacotamento é em memória',
  };
}

// hdri-lighting-recipe: direções de luz por Poisson-disk (sem clumping,
// RE do PoissonDiskSampler do hyper3d) + prefilter de envmap por roughness
// (RE do LTASG do hyper3d-envmapgen). Determinístico por seed.
export function lightingRecipe({ roughness = 0.5, lightCount = 8, seed = 0, maxSigma = 8 } = {}) {
  if (!(lightCount >= 1 && lightCount <= 64)) throw new RangeError('lightCount precisa estar em [1, 64]');
  const radius = Math.sqrt(2 / (lightCount * Math.PI)); // densidade p/ cobrir o disco unitário
  const { points } = poissonDisk({ width: 2, height: 2, radius, seed, k: 24, maxPoints: lightCount * 8 });
  // centro (1,1) do disco → coords [-1,1]; dentro do círculo unitário apenas
  const disk = points
    .map((p) => ({ x: p.x - 1, y: p.y - 1, d: Math.hypot(p.x - 1, p.y - 1) }))
    .filter((p) => p.d <= 1)
    .slice(0, lightCount);
  const lights = disk.map((p) => {
    const z2 = Math.max(0, 1 - p.d * p.d); // hemisfério Y-up
    return { direction: [p.x, Math.sqrt(z2), p.y], intensity: Number((1 / disk.length).toFixed(6)) };
  });
  const env = prefilterMipChain({
    faces: mkFlatCubemap(4, [128, 128, 128, 255]),
    size: 4,
    maxSigma,
  }).map((m) => ({ roughness: m.roughness, sigma: m.sigma, radius: m.radius }));
  return {
    lights,
    lightCount: lights.length,
    env: { mipSigmas: env, sigmaAtRoughness: roughnessToSigma(roughness, { maxSigma }), note: 'face neutra 4×4 — receita de RIG de luz; o HDRI real entra por Poly Haven (CC0, data/assets.json)' },
    seed,
  };
}

// cubemap flat (mesma cor nas 6 faces) para as receitas — util local
function mkFlatCubemap(size, rgba) {
  const face = new Uint8Array(size * size * 4);
  for (let i = 0; i < face.length; i += 4) {
    face[i] = rgba[0]; face[i + 1] = rgba[1]; face[i + 2] = rgba[2]; face[i + 3] = rgba[3];
  }
  return Object.fromEntries(['px', 'nx', 'py', 'ny', 'pz', 'nz'].map((k) => [k, Uint8Array.from(face)]));
}

// gltf-optimization: orçamento do GLB existente + plano de LOD recomendado
export function optimizePlan({ buffer, name = 'asset', targetTris = G100_BUDGETS.trisLod0, ratios = [0.5, 0.25, 0.12] } = {}) {
  const audit = auditGlb(buffer, { name });
  const lod0 = audit.stats?.trisByLod?.[0] ?? null;
  const withinBudget = lod0 !== null && lod0 <= targetTris;
  const recommended = lod0 !== null
    ? [Math.min(lod0, targetTris), ...ratios.map((r) => Math.max(8, Math.floor(Math.min(lod0, targetTris) * r)))]
    : null;
  return {
    skill: 'gltf-optimization',
    name,
    audit: { ok: audit.ok, errors: audit.errors, warns: audit.warns, stats: audit.stats },
    withinBudget,
    targetTris,
    recommendedLods: recommended,
    suggestion: withinBudget
      ? 'dentro do orçamento G100 — nada a fazer'
      : `LOD0 excede ${targetTris} tris — decimar (clustering, cf. geometry.decimate) até ${targetTris} e regenerar a cadeia LOD`,
  };
}

// Dispatcher: executa a skill pelo nome com os parâmetros dados.
export function runSkill(name, params = {}, ctx = {}) {
  switch (name) {
    case 'blueprint-to-scene':
      return { skill: name, ...compileBlueprint(params) };
    case 'pbr-material-recipe':
      return { skill: name, ...packORM(params) };
    case 'hdri-lighting-recipe':
      return { skill: name, ...lightingRecipe(params) };
    case 'gltf-optimization':
      return { skill: name, ...optimizePlan(params) };
    case 'hyper3d-agent-bridge': {
      // sem params.agent: devolve o catálogo; com params.agent: executa com capability check
      const result = params.agent ? runAgent(params.agent, params.params ?? {}, ctx) : null;
      return { skill: name, agents: listAgents(), result };
    }
    default:
      throw new Error(`skill desconhecida: ${name} (disponíveis: ${STUDIO_SKILLS.join(', ')})`);
  }
}
