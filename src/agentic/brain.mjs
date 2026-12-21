// Camada Agentic · CÉREBRO do ecossistema (Gerativo Generativo Reativo Sistêmico)
// Memória persistente alimentada end-to-end por Engenharia REVERSA de referências
// mundiais (repos GitHub, plataformas, bibliotecas e softwares de texturas e
// modelagem 3D para jogos Battle Royale). ZERO vendors externos: cada fase é
// código nativo determinístico —
//   EXPLORE   (povoar)     ingestReference  — referência → algoritmos + parâmetros
//   REEXPLORE (24h)        reexplore        — reexploração empírica por faceta diária
//   CONSOLIDATE (potencializar) consolidateBrain — decay, reforço, dedupe, top-K
//   OPTIMIZE  (exponencial) optimizeParams  — (1+λ) elitista com população 2→4→8→…
// Nada de LLM de terceiros: o "conhecimento" nasce do corpus de referências
// (data/libraries.json + data/assets.json + data/references/battle-royale.json).

import { mulberry32, hashSeed } from './channels.mjs';

export const DAY_MS = 86_400_000;
export const WEIGHT_MIN = 0.25;
export const WEIGHT_MAX = 2.5;

// ---- dicionário de engenharia reversa (determinístico, sem rede) -------------
// Cada padrão mapeia palavras-chave de uma referência para um ALGORITMO nativo
// com TEMPLATE de parâmetros. `targetParam`/`targetKey` vinculam um parâmetro ao
// orçamento do gênero (perfis em GENRE_PROFILES) — é isso que a otimização
// exponencial empurra para dentro dos alvos.
export const REVERSE_PATTERNS = [
  { id: 'lod-chain', role: 'cadeia de LOD com erro de tela', keywords: ['lod', 'nivel de detalhe', 'level of detail'], params: { levels: 3, ratio: 0.5 } },
  { id: 'octree-culling', role: 'culling espacial por octree', keywords: ['octree', 'culling', 'occlusao', 'spatial index'], params: { depth: 8, budgetMB: 64 } },
  { id: 'world-streaming', role: 'streaming de mundo grande por células', keywords: ['streaming', 'open world', 'mundo grande', 'mapa', 'celula'], params: { cells: 64, budgetMB: 256 }, targetParam: 'cells', targetKey: 'mapa_cells_streaming' },
  { id: 'pbr-metal-rough', role: 'material PBR metal-rough', keywords: ['pbr', 'metal-rough', 'roughness', 'material'], params: { metallic: 0.8, roughness: 0.35 } },
  { id: 'uv-atlas-packing', role: 'empacotamento de atlas UV', keywords: ['uv', 'atlas', 'packing', 'unwrap'], params: { margin: 4, maxTexPx: 2048 } },
  { id: 'trim-sheet-texturing', role: 'texturização por trim sheet', keywords: ['trim sheet', 'tiling', 'tileable'], params: { tiles: 8 } },
  { id: 'poisson-reconstruction', role: 'reconstrução de scans por Poisson', keywords: ['fotogrametria', 'photogrammetry', 'poisson', 'scan', 'reconstrucao'], params: { depth: 10, samples: 1.5 } },
  { id: 'nerf-gaussian-splatting', role: 'captura neural de cena real', keywords: ['nerf', 'gaussian', 'splatting'], params: { iters: 30000, splatsM: 2 } },
  { id: 'hdri-lighting', role: 'iluminação por HDRI', keywords: ['hdri', 'iluminacao', 'lighting', 'skybox'], params: { intensity: 1.0, rotYDeg: 180 } },
  { id: 'skinning-rig', role: 'rig e skinning de personagens', keywords: ['rig', 'skin', 'esqueleto', 'bones', 'armadura', 'personagem'], params: { bones: 70, maxInfluences: 4 } },
  { id: 'retarget-animation', role: 'retarget de animação / live action', keywords: ['animacao', 'animation', 'retarget', 'mocap', 'live action'], params: { fps: 30, frames: 24 } },
  { id: 'decimate-lowpoly', role: 'decimação para orçamento lowpoly', keywords: ['lowpoly', 'low-poly', 'decimate', 'simplificacao', 'polycount', 'poligono'], params: { targetTris: 12000 }, targetParam: 'targetTris', targetKey: 'polys_por_personagem' },
  { id: 'bake-texture-transfer', role: 'bake e transferência de texturas', keywords: ['bake', 'textura', 'texture', 'transfer'], params: { resolution: 2048 }, targetParam: 'resolution', targetKey: 'textura_max_px' },
  { id: 'collision-convex-decomp', role: 'decomposição convexa de colisão', keywords: ['colisao', 'collision', 'fisica', 'physic'], params: { hullVerts: 16 } },
  { id: 'foliage-instancing', role: 'instancing de folhagem', keywords: ['folhagem', 'foliage', 'vegetacao', 'instancing', 'arvore', 'planta'], params: { density: 0.6, drawDistance: 250 } },
  { id: 'terrain-sculpt-erosion', role: 'escultura de terreno com erosão', keywords: ['terreno', 'terrain', 'heightmap', 'erosao', 'paisagem'], params: { resolution: 1024, erosionIters: 40 } },
  { id: 'greedy-meshing', role: 'greedy meshing de volumes cúbicos', keywords: ['voxel', 'cubico', 'bloco', 'greedy'], params: { mergeLimit: 64 } },
];

const stripAccents = (s) => String(s ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

// ---- perfis de gênero (alvos e necessidades por domínio) ---------------------
export const GENRE_PROFILES = {
  'battle-royale': {
    needs: [
      { keyword: 'lowpoly', weight: 3 }, { keyword: 'lod', weight: 3 }, { keyword: 'streaming', weight: 3 },
      { keyword: 'pbr', weight: 3 }, { keyword: 'textura', weight: 3 }, { keyword: 'terreno', weight: 2 },
      { keyword: 'folhagem', weight: 2 }, { keyword: 'rig', weight: 2 }, { keyword: 'colisao', weight: 2 },
      { keyword: 'uv', weight: 2 }, { keyword: 'fotogrametria', weight: 1 }, { keyword: 'hdri', weight: 1 },
    ],
    targets: {
      polys_por_personagem: 12000,
      polys_por_veiculo: 30000,
      textura_max_px: 2048,
      mapa_cells_streaming: 64,
      draw_calls_cenario: 2500,
    },
  },
};

export function registerGenreProfile(genre, profile) {
  if (!genre || typeof genre !== 'string') throw new TypeError('gênero obrigatório (string)');
  if (!profile || !Array.isArray(profile.needs)) throw new TypeError('perfil precisa de "needs"');
  GENRE_PROFILES[genre] = { needs: profile.needs, targets: profile.targets ?? {} };
  return genre;
}

// ---- criação / ciclo --------------------------------------------------------
export function createBrain({ seed = 'kr-cerebro', genre = 'battle-royale', now = Date.now() } = {}) {
  if (!GENRE_PROFILES[genre]) throw new Error(`perfil de gênero desconhecido: ${genre}`);
  return {
    version: 1,
    seed,
    genre,
    cycle: 0,
    ticks: 0,
    dayIndex: Math.floor(now / DAY_MS),
    lastExploreDay: null,
    fitness: 0,
    config: { decay: 0.985, confirmBoost: 1.12, weaken: 0.9, exploreFraction: 0.4 },
    refs: new Map(), // id → referência ingerida (memória declarativa)
    algos: new Map(), // id → algoritmo + template de parâmetros (memória procedimental)
    edges: [], // { from: refId, to: algoId, weight }
    params: {}, // melhor conjunto de parâmetros otimizados
    consolidated: [], // top-K algoritmos consolidados [{ id, score }]
    journal: [], // entradas de reexploração empírica (24h)
    history: [], // gerações de otimização exponencial
  };
}

export function nextCycle(brain, now = Date.now()) {
  brain.cycle += 1;
  brain.dayIndex = Math.floor(now / DAY_MS);
  return brain.cycle;
}

// ---- FASE EXPLORE · engenharia reversa end-to-end ----------------------------
// Referência → tokens → algoritmos (REVERSE_PATTERNS) → arestas com peso.
// Idempotente: re-ingerir a mesma referência apenas reforça arestas novas/existentes.
export function ingestReference(brain, ref, { now = Date.now() } = {}) {
  if (!ref || !ref.id) throw new TypeError('referência precisa de "id"');
  const text = stripAccents(`${ref.name ?? ''} ${ref.focus ?? ''} ${ref.category ?? ''}`);
  const tokens = text.split(/[^a-z0-9-]+/).filter(Boolean).length;
  const matched = REVERSE_PATTERNS.filter((p) => p.keywords.some((k) => text.includes(k)));

  const prev = brain.refs.get(ref.id);
  const record = {
    id: ref.id,
    name: ref.name ?? ref.id,
    url: ref.url ?? '',
    category: ref.category ?? '',
    license: ref.license ?? '',
    type: ref.type ?? 'biblioteca',
    focus: ref.focus ?? '',
    tokens,
    algos: matched.map((p) => p.id),
    confidence: prev ? Math.min(1, (prev.confidence ?? 0.5) + 0.02) : 0.5,
    ingestedAt: prev?.ingestedAt ?? now,
    lastSeenAt: now,
    cycles: (prev?.cycles ?? 0) + 1,
  };
  brain.refs.set(ref.id, record);

  for (const p of matched) {
    let algo = brain.algos.get(p.id);
    if (!algo) {
      algo = {
        id: p.id,
        role: p.role,
        keywords: p.keywords.map(stripAccents),
        params: { ...p.params },
        targetParam: p.targetParam ?? null,
        targetKey: p.targetKey ?? null,
        sources: [],
        weight: 1,
      };
      brain.algos.set(p.id, algo);
    }
    if (!algo.sources.includes(ref.id)) {
      algo.sources.push(ref.id);
      brain.edges.push({ from: ref.id, to: p.id, weight: 1 });
    } else {
      const e = brain.edges.find((e) => e.from === ref.id && e.to === p.id);
      if (e) e.weight = Math.min(WEIGHT_MAX, e.weight + 0.02);
    }
  }
  return { refId: ref.id, tokens, algos: matched.map((p) => p.id) };
}

// ---- FASE REEXPLORE · reexploração empírica a cada 24 horas ------------------
// PRNG determinístico por (seed, gênero, dia): cada ciclo de 24h explora uma
// FACETA diferente do corpus — confia, reforça ou enfraquece o que sabia.
// Chamar duas vezes no mesmo dia não re-explora (o ciclo empírico é diário).
export function reexplore(brain, { now = Date.now(), seed } = {}) {
  const day = Math.floor(now / DAY_MS);
  if (brain.lastExploreDay === day) {
    return { skipped: true, reason: 'faceta ja explorada neste ciclo de 24h', day, cycle: brain.cycle };
  }
  const rng = mulberry32(hashSeed(`${seed ?? brain.seed}|${brain.genre}|${day}`));
  const refIds = [...brain.refs.keys()].sort();
  // shuffle determinístico (Fisher-Yates com PRNG do dia)
  for (let i = refIds.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [refIds[i], refIds[j]] = [refIds[j], refIds[i]];
  }
  const take = Math.max(1, Math.ceil(refIds.length * brain.config.exploreFraction));
  const facet = refIds.slice(0, take);
  let confirmed = 0;
  let weakened = 0;
  for (const id of facet) {
    const ref = brain.refs.get(id);
    const jitter = (rng() * 2 - 1) * 0.09;
    ref.confidence = Math.min(1, Math.max(0.1, ref.confidence + jitter));
    for (const e of brain.edges) {
      if (e.from !== id) continue;
      e.weight = ref.confidence >= 0.5
        ? Math.min(WEIGHT_MAX, e.weight * brain.config.confirmBoost)
        : Math.max(WEIGHT_MIN, e.weight * brain.config.weaken);
    }
    if (ref.confidence >= 0.5) confirmed++; else weakened++;
  }
  const entry = {
    at: new Date(now).toISOString(),
    cycle: brain.cycle,
    day,
    facet: `f${day % 7}`,
    explored: facet.length,
    confirmed,
    weakened,
    note: 'reexploracao-empirica-24h',
  };
  brain.journal.push(entry);
  if (brain.journal.length > 730) brain.journal = brain.journal.slice(-365); // 2 anos de memória
  brain.lastExploreDay = day;
  return entry;
}

// ---- FASE CONSOLIDATE · potencialização e consolidação -----------------------
// Decay suave, dedupe de arestas, score por peso de entrada e consolidação top-K.
export function consolidateBrain(brain, { topK = 14 } = {}) {
  const merged = new Map();
  for (const e of brain.edges) {
    const key = `${e.from}->${e.to}`;
    const cur = merged.get(key) ?? { from: e.from, to: e.to, weight: 0 };
    cur.weight += e.weight;
    merged.set(key, cur);
  }
  brain.edges = [...merged.values()].map((e) => ({
    ...e,
    weight: Math.min(WEIGHT_MAX, Math.max(WEIGHT_MIN, e.weight * brain.config.decay)),
  }));
  const score = new Map();
  for (const e of brain.edges) score.set(e.to, (score.get(e.to) ?? 0) + e.weight);
  for (const algo of brain.algos.values()) {
    algo.weight = Math.min(WEIGHT_MAX, Math.max(WEIGHT_MIN, algo.weight * brain.config.decay + (score.get(algo.id) ?? 0) * 0.001));
  }
  brain.consolidated = [...score.entries()]
    .map(([id, s]) => ({ id, score: Number(s.toFixed(4)) }))
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, topK);
  return {
    consolidated: brain.consolidated,
    refs: brain.refs.size,
    algos: brain.algos.size,
    edges: brain.edges.length,
  };
}

// ---- avaliação determinística (fitness) --------------------------------------
export function brFit(brain) {
  const profile = GENRE_PROFILES[brain.genre];
  if (!profile) return 0;
  const total = profile.needs.reduce((s, n) => s + n.weight, 0);
  let matched = 0;
  for (const need of profile.needs) {
    const hit = [...brain.algos.values()].some((a) =>
      a.id.includes(need.keyword) || a.role.includes(need.keyword) || a.keywords.some((k) => k.includes(need.keyword))
    );
    if (hit) matched += need.weight;
  }
  return total ? matched / total : 0;
}

export function evaluateBrain(brain, paramsByAlgo) {
  if (!brain.consolidated.length) return 0;
  const profile = GENRE_PROFILES[brain.genre] ?? { targets: {} };
  let assigned = 0;
  let inTargets = 0;
  let driftSum = 0;
  for (const c of brain.consolidated) {
    const algo = brain.algos.get(c.id);
    if (!algo) continue;
    const p = paramsByAlgo?.[c.id] ?? algo.params;
    assigned += 1;
    const keys = Object.keys(algo.params).filter((k) => typeof algo.params[k] === 'number' && algo.params[k] !== 0);
    let drift = 0;
    let n = 0;
    for (const k of keys) {
      const v = Number(p?.[k]);
      if (Number.isFinite(v)) {
        drift += Math.abs(Math.log(v / algo.params[k]));
        n += 1;
      }
    }
    driftSum += n ? drift / n : 0;
    const tk = algo.targetParam;
    if (tk && Number.isFinite(Number(p?.[tk]))) {
      const limit = profile.targets?.[algo.targetKey];
      if (limit == null || Number(p[tk]) <= limit) inTargets += 1;
    }
  }
  const coverage = assigned / brain.consolidated.length;
  const targets = assigned ? inTargets / assigned : 0;
  const balance = 1 - Math.min(1, (driftSum / assigned) / Math.log(4));
  return Number((0.4 * brFit(brain) + 0.3 * coverage + 0.2 * targets + 0.1 * balance).toFixed(6));
}

// ---- FASE OPTIMIZE · otimização exponencial ----------------------------------
// (1+λ) elitista: população λ dobra por geração (2→4→8→…, cap), mutação
// multiplicativa determinística e elitismo — o fitness nunca regride.
const clampParam = (v, template) => {
  const lo = template * 0.25;
  const hi = template * 4;
  const c = Math.min(hi, Math.max(lo, v));
  return Number.isInteger(template) ? Math.round(c) : Number(c.toFixed(4));
};

function mutateParams(templates, best, rng) {
  const cand = {};
  for (const [id, tpl] of Object.entries(templates)) {
    const cur = { ...(best[id] ?? tpl) };
    if (rng() < 0.6) {
      const keys = Object.keys(tpl).filter((k) => typeof tpl[k] === 'number' && tpl[k] !== 0);
      if (keys.length) {
        const k = keys[Math.floor(rng() * keys.length)];
        cur[k] = clampParam(Number(cur[k]) * Math.exp((rng() * 2 - 1) * 0.4), tpl[k]);
      }
    }
    cand[id] = cur;
  }
  return cand;
}

export function optimizeParams(brain, { generations = 6, growth = 2, cap = 256, now = Date.now() } = {}) {
  const templates = {};
  for (const c of brain.consolidated) {
    const algo = brain.algos.get(c.id);
    if (algo) templates[c.id] = { ...algo.params };
  }
  if (!Object.keys(templates).length) {
    return { generations: 0, evaluated: 0, fitness: 0, improved: false, history: [] };
  }
  const rng = mulberry32(hashSeed(`${brain.seed}|opt|${brain.cycle}`));
  let best = JSON.parse(JSON.stringify(templates));
  let bestFit = evaluateBrain(brain, best);
  const initialFit = bestFit;
  let population = 2;
  let evaluated = 0;
  const history = [];
  for (let gen = 1; gen <= generations; gen++) {
    const size = Math.min(population, cap);
    for (let i = 0; i < size; i++) {
      const cand = mutateParams(templates, best, rng);
      evaluated += 1;
      const fit = evaluateBrain(brain, cand);
      if (fit > bestFit) {
        bestFit = fit;
        best = cand;
      }
    }
    history.push({ gen, population: size, best: Number(bestFit.toFixed(6)) });
    population *= growth;
  }
  brain.params = best;
  brain.fitness = bestFit;
  brain.history.push({ at: new Date(now).toISOString(), cycle: brain.cycle, generations, evaluated, fitness: bestFit });
  return { generations, evaluated, fitness: bestFit, improved: bestFit > initialFit, history };
}

// ---- estatísticas / persistência ---------------------------------------------
export function brainStats(brain) {
  return {
    refs: brain.refs.size,
    algos: brain.algos.size,
    edges: brain.edges.length,
    consolidated: brain.consolidated.length,
    journal: brain.journal.length,
    cycle: brain.cycle,
    ticks: brain.ticks,
    fitness: Number(brain.fitness.toFixed(6)),
    brFit: Number(brFit(brain).toFixed(6)),
    genre: brain.genre,
  };
}

export function serializeBrain(brain) {
  return {
    version: brain.version,
    seed: brain.seed,
    genre: brain.genre,
    cycle: brain.cycle,
    ticks: brain.ticks,
    dayIndex: brain.dayIndex,
    lastExploreDay: brain.lastExploreDay,
    fitness: brain.fitness,
    config: brain.config,
    params: brain.params,
    consolidated: brain.consolidated,
    refs: [...brain.refs.values()],
    algos: [...brain.algos.values()],
    edges: brain.edges,
    journal: brain.journal,
    history: brain.history,
  };
}

export function loadBrain(json) {
  if (!json || !Array.isArray(json.refs) || !Array.isArray(json.algos)) {
    throw new TypeError('estado de cérebro inválido (refs/algos ausentes)');
  }
  const brain = createBrain({ seed: json.seed ?? 'kr-cerebro', genre: json.genre ?? 'battle-royale', now: 0 });
  brain.cycle = json.cycle ?? 0;
  brain.ticks = json.ticks ?? 0;
  brain.dayIndex = json.dayIndex ?? 0;
  brain.lastExploreDay = json.lastExploreDay ?? null;
  brain.fitness = json.fitness ?? 0;
  brain.config = { ...brain.config, ...(json.config ?? {}) };
  brain.params = json.params ?? {};
  brain.consolidated = json.consolidated ?? [];
  brain.refs = new Map(json.refs.map((r) => [r.id, r]));
  brain.algos = new Map(json.algos.map((a) => [a.id, a]));
  brain.edges = json.edges ?? [];
  brain.journal = json.journal ?? [];
  brain.history = json.history ?? [];
  return brain;
}
