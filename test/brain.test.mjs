// Testes do CÉREBRO do ecossistema + Bot Agêntico fulltime — node --test test/brain.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createBrain, ingestReference, reexplore, consolidateBrain, optimizeParams,
  evaluateBrain, brFit, nextCycle, brainStats, serializeBrain, loadBrain,
  registerGenreProfile, REVERSE_PATTERNS, GENRE_PROFILES, DAY_MS,
} from '../src/agentic/brain.mjs';
import { ForgeBrainBot } from '../src/agentic/brainbot.mjs';
import { ORCHESTRATORS } from '../src/agentic/orchestrators.mjs';
import { mulberry32, hashSeed } from '../src/agentic/channels.mjs';

const NOW = 1_800_000_000_000; // timestamp fixo p/ determinismo

// referência sintética rica em sinais de engenharia reversa
const REF_RICA = {
  id: 'ref-terreno-br',
  name: 'Scanner de Terreno Fotogramétrico',
  category: 'fotogrametria-nerf-gs',
  license: 'CC0',
  url: 'https://example.org/terreno',
  focus: 'texturas pbr tiling, folhagem lowpoly com lod, terreno por heightmap com erosão, colisão e streaming de mapa grande, uv atlas',
};

test('cérebro: estado inicial determinístico e perfil de gênero', () => {
  const b1 = createBrain({ seed: 'kr', genre: 'battle-royale', now: NOW });
  const b2 = createBrain({ seed: 'kr', genre: 'battle-royale', now: NOW });
  assert.equal(b1.dayIndex, Math.floor(NOW / DAY_MS));
  assert.deepEqual(serializeBrain(b1), serializeBrain(b2));
  assert.equal(GENRE_PROFILES['battle-royale'].needs.length >= 10, true, 'perfil BR com necessidades ponderadas');
  assert.throws(() => createBrain({ genre: 'desconhecido' }), /perfil de gênero/);
  registerGenreProfile('teste-exotico', { needs: [{ keyword: 'lod', weight: 1 }], targets: {} });
  assert.equal(brFit(createBrain({ genre: 'teste-exotico', now: NOW })), 0, 'sem algoritmos, brFit=0');
});

test('engenharia reversa e2e: referência → algoritmos com templates de parâmetros', () => {
  const brain = createBrain({ seed: 'kr', genre: 'battle-royale', now: NOW });
  const res = ingestReference(brain, REF_RICA, { now: NOW });
  assert.ok(res.tokens > 10, `tokens extraídos do corpus: ${res.tokens}`);
  assert.ok(res.algos.length >= 6, `algoritmos extraídos: ${res.algos.join(',')}`);
  assert.ok(res.algos.includes('pbr-metal-rough'));
  assert.ok(res.algos.includes('decimate-lowpoly'));
  assert.ok(res.algos.includes('foliage-instancing'));
  assert.ok(res.algos.includes('terrain-sculpt-erosion'));
  assert.ok(res.algos.includes('world-streaming'));
  const algo = brain.algos.get('decimate-lowpoly');
  assert.equal(algo.targetParam, 'targetTris');
  assert.equal(algo.targetKey, 'polys_por_personagem');
  assert.ok(brain.edges.length >= res.algos.length);
  // determinismo: mesmo input, mesmos algoritmos
  const brain2 = createBrain({ seed: 'kr', genre: 'battle-royale', now: NOW });
  const res2 = ingestReference(brain2, REF_RICA, { now: NOW });
  assert.deepEqual(res.algos, res2.algos);
});

test('engenharia reversa: idempotente — re-ingerir reforça, não duplica', () => {
  const brain = createBrain({ seed: 'kr', genre: 'battle-royale', now: NOW });
  const r1 = ingestReference(brain, REF_RICA, { now: NOW });
  const edges1 = brain.edges.length;
  const r2 = ingestReference(brain, REF_RICA, { now: NOW + 1000 });
  assert.deepEqual(r1.algos, r2.algos);
  assert.equal(brain.edges.length, edges1, 'nenhuma aresta nova para a mesma referência');
  assert.equal(brain.refs.get('ref-terreno-br').cycles, 2);
});

test('engenharia reversa: referência sem sinais não inventa algoritmos', () => {
  const brain = createBrain({ seed: 'kr', genre: 'battle-royale', now: NOW });
  const res = ingestReference(brain, { id: 'vago', name: 'Coisa Diversa', focus: 'ferramenta geral de arte digital', url: 'https://example.org/x' }, { now: NOW });
  assert.deepEqual(res.algos, []);
  assert.equal(brain.algos.size, 0);
});

test('reexploração empírica 24h: faceta diária determinística, idempotente no mesmo dia', () => {
  const brain = createBrain({ seed: 'kr', genre: 'battle-royale', now: NOW });
  ingestReference(brain, REF_RICA, { now: NOW });
  for (let i = 0; i < 5; i++) ingestReference(brain, { id: `r${i}`, name: `Lib ${i}`, focus: 'pbr textura lod lowpoly', url: `https://example.org/${i}` }, { now: NOW });

  const e1 = reexplore(brain, { now: NOW, seed: 'kr' });
  assert.equal(e1.skipped, undefined);
  assert.equal(e1.note, 'reexploracao-empirica-24h');
  assert.ok(e1.explored >= 2, `faceta explorada: ${e1.explored}`);
  assert.equal(brain.journal.length, 1);

  const e2 = reexplore(brain, { now: NOW + 3600_000, seed: 'kr' }); // mesmo dia
  assert.equal(e2.skipped, true, 'mesmo dia não re-explora (ciclo empírico é de 24h)');
  assert.equal(brain.journal.length, 1);

  // dia seguinte: determinístico — mesma seed+dia ⇒ mesmo resultado
  const bA = createBrain({ seed: 'kr', genre: 'battle-royale', now: NOW });
  const bB = createBrain({ seed: 'kr', genre: 'battle-royale', now: NOW });
  for (let i = 0; i < 5; i++) {
    const ref = { id: `r${i}`, name: `Lib ${i}`, focus: 'pbr textura lod lowpoly', url: `https://example.org/${i}` };
    ingestReference(bA, ref, { now: NOW });
    ingestReference(bB, ref, { now: NOW });
  }
  const nextDay = NOW + DAY_MS;
  const ea = reexplore(bA, { now: nextDay, seed: 'kr' });
  const eb = reexplore(bB, { now: nextDay, seed: 'kr' });
  assert.deepEqual(ea, eb, 'mesma seed + mesmo dia ⇒ mesma faceta e mesma confiança');
  assert.equal(bA.journal.length, 1, 'cérebro novo registra a primeira faceta do dia');
  for (const e of bA.edges) {
    assert.ok(e.weight >= 0.25 && e.weight <= 2.5, `peso ${e.weight} dentro dos limites`);
  }
});

test('consolidação: top-K decrescente, decay aplicado e arestas dedupadas', () => {
  const brain = createBrain({ seed: 'kr', genre: 'battle-royale', now: NOW });
  ingestReference(brain, REF_RICA, { now: NOW });
  ingestReference(brain, { id: 'ref-2', name: 'Baker PBR', focus: 'bake de textura pbr', url: 'https://example.org/2' }, { now: NOW });
  const before = brain.edges.length;
  ingestReference(brain, REF_RICA, { now: NOW + 1 }); // reforço sem duplicar
  const c = consolidateBrain(brain, { topK: 5 });
  assert.equal(c.edges <= before, true, 'dedupe não aumenta arestas');
  const scores = c.consolidated.map((x) => x.score);
  for (let i = 1; i < scores.length; i++) assert.ok(scores[i - 1] >= scores[i], 'scores decrescentes');
  assert.ok(c.consolidated.length <= 5);
  const total = c.consolidated.reduce((s, x) => s + x.score, 0);
  assert.ok(total > 0, 'potencialização: peso total positivo');
});

test('otimização exponencial: população dobra (2→4→8→…), elitismo e parâmetros nos limites', () => {
  const brain = createBrain({ seed: 'opt', genre: 'battle-royale', now: NOW });
  ingestReference(brain, REF_RICA, { now: NOW });
  ingestReference(brain, { id: 'ref-3', name: 'Rigging Suite', focus: 'rig personagem skin animação retarget', url: 'https://example.org/3' }, { now: NOW });
  consolidateBrain(brain, { topK: 14 });
  const opt = optimizeParams(brain, { generations: 5, now: NOW });
  assert.equal(opt.generations, 5);
  assert.equal(opt.history.length, 5);
  const pops = opt.history.map((h) => h.population);
  assert.deepEqual(pops, [2, 4, 8, 16, 32], 'população dobra exponencialmente');
  assert.equal(opt.evaluated, 2 + 4 + 8 + 16 + 32);
  const initial = evaluateBrain(brain, (() => { const t = {}; for (const c of brain.consolidated) t[c.id] = { ...brain.algos.get(c.id).params }; return t; })());
  assert.ok(opt.fitness >= initial, `elitismo: fitness ${opt.fitness} >= inicial ${initial}`);
  assert.equal(opt.fitness, brain.fitness);
  // parâmetros dentro de [0.25x, 4x] do template e inteiros preservados
  for (const [id, params] of Object.entries(brain.params)) {
    const algo = brain.algos.get(id);
    for (const [k, v] of Object.entries(params)) {
      const t = algo.params[k];
      if (typeof t === 'number' && t !== 0) {
        assert.ok(v >= t * 0.25 && v <= t * 4, `${id}.${k}=${v} fora de [${t * 0.25},${t * 4}]`);
        if (Number.isInteger(t)) assert.equal(Number.isInteger(v), true, `${id}.${k} deve permanecer inteiro`);
      }
    }
  }
  // determinismo: mesma seed/ciclo ⇒ mesmo fitness
  const brain2 = createBrain({ seed: 'opt', genre: 'battle-royale', now: NOW });
  ingestReference(brain2, REF_RICA, { now: NOW });
  ingestReference(brain2, { id: 'ref-3', name: 'Rigging Suite', focus: 'rig personagem skin animação retarget', url: 'https://example.org/3' }, { now: NOW });
  consolidateBrain(brain2, { topK: 14 });
  const opt2 = optimizeParams(brain2, { generations: 5, now: NOW });
  assert.equal(opt2.fitness, opt.fitness, 'mesma seed ⇒ mesma otimização');
});

test('brFit: alvo de gênero cresce com conhecimento BR e parâmetros fora do orçamento penalizam', () => {
  const brain = createBrain({ seed: 'br', genre: 'battle-royale', now: NOW });
  ingestReference(brain, REF_RICA, { now: NOW });
  ingestReference(brain, { id: 'ref-4', name: 'HDRI Sky', focus: 'hdri iluminacao skybox pbr', url: 'https://example.org/4' }, { now: NOW });
  ingestReference(brain, { id: 'ref-5', name: 'Fotogrametria Scans', focus: 'fotogrametria scan poisson reconstrucao', url: 'https://example.org/5' }, { now: NOW });
  consolidateBrain(brain, { topK: 20 });
  const fit = brFit(brain);
  assert.ok(fit > 0.5, `brFit com corpus BR: ${fit}`);
  // decimate dentro do orçamento pontua mais que fora
  const dentro = evaluateBrain(brain, { ...brain.params, 'decimate-lowpoly': { ...brain.params['decimate-lowpoly'], targetTris: 9000 } });
  const fora = evaluateBrain(brain, { ...brain.params, 'decimate-lowpoly': { ...brain.params['decimate-lowpoly'], targetTris: 48000 } });
  assert.ok(dentro > fora, `dentro do orçamento (${dentro}) > fora (${fora})`);
});

test('persistência: serialize/load roundtrip preserva memória cumulativa', () => {
  const brain = createBrain({ seed: 'mem', genre: 'battle-royale', now: NOW });
  ingestReference(brain, REF_RICA, { now: NOW });
  reexplore(brain, { now: NOW, seed: 'mem' });
  consolidateBrain(brain, {});
  optimizeParams(brain, { generations: 2, now: NOW });
  const stats = brainStats(brain);
  const json = serializeBrain(brain);
  const restored = loadBrain(JSON.parse(JSON.stringify(json)));
  assert.deepEqual(brainStats(restored), stats);
  // evolução continua do ponto restaurado (não reinicia)
  nextCycle(restored, NOW + DAY_MS);
  ingestReference(restored, { id: 'ref-6', name: 'Streaming World', focus: 'streaming mapa grande celular', url: 'https://example.org/6' }, { now: NOW + DAY_MS });
  const e = reexplore(restored, { now: NOW + DAY_MS, seed: 'mem' });
  assert.equal(e.skipped, undefined);
  assert.ok(restored.journal.length >= 2);
  assert.throws(() => loadBrain({}), /inválido/);
});

test('ForgeBrainBot: ciclo fulltime completo e2e (explore→24h→consolidate→optimize→execute→persist)', async () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const tmp = mkdtempSync(join(tmpdir(), 'forge-brain-'));
  const bot = new ForgeBrainBot({
    root,
    seed: 'kr-cerebro-perpetuo',
    now: NOW,
    statePath: join(tmp, 'state.json'),
    reportPath: join(tmp, 'brain.json'),
    mine: (tasks) => ({ index: 1, hash: '0000cafe', tasks }),
  });
  assert.ok(bot.refs.length >= 77 + 5, `corpus de referências mundiais: ${bot.refs.length}`);
  assert.ok(bot.refs.some((r) => r.id === 'gltf-transform'), 'referências BR do perfil presentes');

  const r1 = await bot.tick({ prompt: 'povoar cerebro battle royale' });
  assert.equal(r1.cycle, 1);
  assert.equal(r1.explore.ingested, bot.refs.length, 'todas as referências ingeridas');
  assert.ok(r1.explore.extracted >= 30, `algoritmos extraídos e2e: ${r1.explore.extracted}`);
  assert.equal(r1.reexplore.skipped, undefined, 'primeiro ciclo explora');
  assert.ok(r1.consolidate.top.length > 0);
  assert.ok(r1.optimize.evaluated > 0, 'otimização exponencial rodou');
  assert.equal(r1.graph.levels, 6, 'grafo agêntico com orx-brain');
  assert.equal(r1.orchestrators, ORCHESTRATORS.length, 'grafo carrega todos os orquestradores registrados (11 desde a ponte orx-hyper3d)');
  assert.equal(r1.compute.speedup, 122, 'força computacional x122');
  assert.equal(r1.forgenet, 'forgenet', 'ponte ForgeNet minera no ciclo');
  assert.ok(r1.brain.refs >= bot.refs.length);
  assert.equal(ForgeBrainBot.loopInvariant(r1), true);
  assert.ok(existsSync(join(tmp, 'state.json')), 'memória persistida');
  assert.ok(existsSync(join(tmp, 'brain.json')), 'relatório persistido');

  // tick 2: memória cumulativa — parte do estado do tick 1, mesmo dia ⇒ reexplore skip
  const bot2 = new ForgeBrainBot({
    root,
    seed: 'kr-cerebro-perpetuo',
    now: NOW,
    statePath: join(tmp, 'state.json'),
    reportPath: join(tmp, 'brain.json'),
    mine: (tasks) => ({ index: 2, hash: '0000cafe2', tasks }),
  });
  const r2 = await bot2.tick({ prompt: 'evoluir cerebro' });
  assert.equal(r2.cycle, 2, 'ciclo monotônico via memória persistida');
  assert.equal(r2.reexplore.skipped, true, 'mesmo dia: não re-explora (24h)');
  assert.equal(r2.brain.refs, r1.brain.refs, 'memória cumulativa, não do zero');
  assert.ok(r2.optimize.evaluated > 0);
  assert.equal(ForgeBrainBot.loopInvariant(r2), true);

  // estado persistido recarrega com loadBrain
  const reloaded = loadBrain(JSON.parse(readFileSync(join(tmp, 'state.json'), 'utf8')));
  assert.equal(reloaded.cycle, 2);
});

test('ForgeBrainBot: diagnóstico de fitness e PRNG do cérebro são determinísticos', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const tmp = mkdtempSync(join(tmpdir(), 'forge-brain-d-'));
  const opts = { root, seed: 'det', now: NOW, statePath: join(tmp, 's.json'), reportPath: join(tmp, 'r.json'), mine: null };
  const diag = new ForgeBrainBot(opts);
  const d1 = diag.evaluate();
  const diag2 = new ForgeBrainBot({ ...opts, statePath: join(tmp, 's2.json') });
  const d2 = diag2.evaluate();
  assert.equal(d1.brFit, d2.brFit);
  assert.equal(d1.fitness, d2.fitness);
  const rngA = mulberry32(hashSeed('x'));
  const rngB = mulberry32(hashSeed('x'));
  assert.equal(rngA(), rngB());
});
