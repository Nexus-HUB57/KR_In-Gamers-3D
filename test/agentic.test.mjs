// Testes da camada Agentic nativa — roda com: node --test test/agentic.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGraph, addNode, addEdge, levels, detectCycle, executeGraph } from '../src/agentic/graph.mjs';
import { ORCHESTRATORS, VENDOR_POLICY, listOrchestrators, getOrchestrator, buildOrchestrationGraph } from '../src/agentic/orchestrators.mjs';
import { createFabric, pickChannel, isDormant, reconnect, loopPerpetuo, DORMANT_THRESHOLD_MS, YEAR_MS, mulberry32 } from '../src/agentic/channels.mjs';
import { shardWorkload, computeProfile, saturate, WORKFLOW_SCALE } from '../src/agentic/compute.mjs';
import { detectDormantWorkflows, reestablishPlan, dispatchPayload, heartbeat, loopInvariant, DORMANT_THRESHOLD_MS as RELAY_THRESHOLD } from '../src/agentic/relay.mjs';

const NOW = 1_800_000_000_000; // timestamp fixo p/ testes determinísticos
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('orquestradores: >= 7 com ids únicos, vendor local-native e transporte inproc', () => {
  assert.ok(ORCHESTRATORS.length >= 7, `esperado >= 7 orquestradores, atual=${ORCHESTRATORS.length}`);
  const ids = ORCHESTRATORS.map((o) => o.id);
  assert.equal(new Set(ids).size, ids.length, 'ids devem ser únicos');
  const json = JSON.stringify(ORCHESTRATORS);
  assert.ok(json.includes('local-native'), 'todos devem declarar proveniência nativa');
  assert.equal(listOrchestrators().length, ORCHESTRATORS.length);
  assert.equal(getOrchestrator('orx-planner').role.length > 0, true);
  assert.equal(getOrchestrator('inexistente'), null);
});

test('independência de vendors: nenhum orquestrador referencia Gemini/Claude/Grok/ChatGPT/Manus/Nano/Minimax/Argon', () => {
  const serialized = JSON.stringify(ORCHESTRATORS).toLowerCase();
  for (const vendor of VENDOR_POLICY.forbidden) {
    assert.ok(!serialized.includes(vendor), `orquestradores não podem referenciar '${vendor}'`);
  }
  assert.equal(VENDOR_POLICY.transport, 'inproc');
});

test('grafo: ordem topológica respeita dependências', () => {
  const g = createGraph('t');
  addNode(g, { id: 'a', run: async () => 1 });
  addNode(g, { id: 'c', run: async () => 3, deps: ['a'] });
  addNode(g, { id: 'b', run: async () => 2, deps: ['a'] });
  const plan = levels(g);
  assert.deepEqual(plan[0], ['a']);
  assert.deepEqual(plan[1], ['b', 'c']);
  addEdge(g, 'a', 'c'); // aresta redundante (a→c já existe via deps) não pode duplicar dependência
  assert.equal(levels(g).length, 2);
});

test('grafo: detecta ciclo e lança erro no nivelamento', () => {
  const g = createGraph('ciclo2');
  addNode(g, { id: 'a', run: async () => 1 });
  addNode(g, { id: 'b', run: async () => 2 });
  addEdge(g, 'a', 'b');
  addEdge(g, 'b', 'a');
  assert.equal(detectCycle(g), true);
  assert.throws(() => levels(g), /ciclo/);
});

test('executeGraph: end-to-end sem nenhuma chamada de rede (fetch injetado explode)', async () => {
  const g = createGraph('sem-rede');
  addNode(g, { id: 'a', run: async (p, ctx) => ctx.fetch('https://api.vendor.example') });
  await assert.rejects(() => executeGraph(g, {}), /rede proibida/);
});

test('executeGraph: nós independentes executam em paralelo', async () => {
  const g = createGraph('paralelo');
  for (const id of ['p1', 'p2', 'p3']) {
    addNode(g, { id, run: async () => { await sleep(40); return id; } });
  }
  const r = await executeGraph(g, {});
  assert.equal(r.levels.length, 1);
  assert.ok(r.durationMs < 100, `3 nós de 40ms devem rodar em paralelo (~40ms), levou ${r.durationMs}ms`);
  assert.equal(r.provenance, 'local-native-e2e');
});

test('grafo orquestrado E2E: 10 nós, 6 níveis, cérebro + ponte ForgeNet + relay e consenso', async () => {
  const g = buildOrchestrationGraph();
  assert.equal(g.nodes.size, 10, '9 orquestradores + orx-brain');
  const fakeBlock = (tasks) => ({ index: 1, hash: '0000deadbeef1234', tasks });
  const result = await executeGraph(
    buildOrchestrationGraph(),
    {
      prompt: 'Tanque Hummer CIGKV pbr hdri cc0',
      rules: [{ id: 'identidade-kr', ok: true }, { id: 'licenca-cc0-first', ok: true }],
      memories: ['relato-541-soldados', 'relato-542-fauna'],
    },
    {
      now: NOW,
      workflows: [{ name: 'ci', lastRunAt: NOW }, { name: 'shader-gate', lastRunAt: NOW - 4 * YEAR_MS }],
      mine: fakeBlock,
    }
  );
  assert.equal(result.levels.length, 6, 'raízes → cérebro → planner → build/miner → reviewer → arbiter');
  assert.deepEqual(result.levels[0], ['orx-cortex-input', 'orx-limbico', 'orx-relay', 'orx-reptil']);
  assert.deepEqual(result.levels[1], ['orx-brain'], 'cérebro depende da memória límbica');
  const brainOut = result.outputs['orx-brain'];
  assert.equal(brainOut.mode, 'stub', 'sem ctx.brain o cérebro degrada para stub sem quebrar o ciclo');
  const miner = result.outputs['orx-miner'];
  assert.equal(miner.mode, 'forgenet');
  assert.equal(miner.block.tasks, 6, 'planner fatia o prompt de 6 tokens em 6 tarefas');
  assert.equal(result.outputs['orx-relay'].revived.includes('shader-gate'), true);
  const arbiter = result.outputs['orx-arbiter'];
  assert.equal(arbiter.decision, 'prossiga');
  assert.equal(arbiter.approvals, 4);
});

test('grafo orquestrado: com ctx.brain o cérebro injeta conhecimento consolidado sem quebrar o consenso', async () => {
  const result = await executeGraph(
    buildOrchestrationGraph(),
    { prompt: 'cena cc0', rules: [], memories: [] },
    {
      workflows: [],
      brain: { cycle: 3, consolidated: ['lod-chain', 'pbr-metal-rough'], params: { 'lod-chain': { levels: 3 } }, fitness: 0.61, brFit: 0.5 },
    }
  );
  const brainOut = result.outputs['orx-brain'];
  assert.equal(brainOut.mode, 'native');
  assert.equal(brainOut.cycle, 3);
  assert.deepEqual(brainOut.consolidated, ['lod-chain', 'pbr-metal-rough']);
  assert.equal(brainOut.brFit, 0.5);
  assert.equal(result.outputs['orx-miner'].mode, 'stub');
  assert.equal(result.outputs['orx-arbiter'].decision, 'prossiga');
});

test('grafo orquestrado: sem ctx.mine o miner degrada para stub sem quebrar o ciclo', async () => {
  const result = await executeGraph(buildOrchestrationGraph(), { prompt: 'cena cc0', rules: [], memories: [] }, { workflows: [] });
  assert.equal(result.outputs['orx-miner'].mode, 'stub');
  assert.equal(result.outputs['orx-arbiter'].decision, 'prossiga');
});

test('canais: PRNG determinístico — mesma seed, mesma sequência de sorteios', () => {
  const f1 = createFabric({ seed: 'kr-forge' });
  const f2 = createFabric({ seed: 'kr-forge' });
  const seq1 = Array.from({ length: 6 }, () => pickChannel(f1).id);
  const seq2 = Array.from({ length: 6 }, () => pickChannel(f2).id);
  assert.deepEqual(seq1, seq2);
  const rng1 = mulberry32(42);
  const rng2 = mulberry32(42);
  assert.equal(rng1(), rng2());
  const f3 = createFabric({ seed: 'outro' });
  const seq3 = Array.from({ length: 6 }, () => pickChannel(f3).id);
  assert.notDeepEqual(seq1, seq3);
});

test('canais: dormência dispara no limiar de 3 anos', () => {
  assert.equal(DORMANT_THRESHOLD_MS, 3 * YEAR_MS);
  assert.equal(RELAY_THRESHOLD, DORMANT_THRESHOLD_MS);
  const ch = { id: 'x', lastSeenAt: NOW - (3 * YEAR_MS + 86_400_000) };
  const fresh = { id: 'y', lastSeenAt: NOW - (3 * YEAR_MS - 86_400_000) };
  assert.equal(isDormant(ch, NOW), true);
  assert.equal(isDormant(fresh, NOW), false);
});

test('canais: reativação com backoff exponencial (dormant → reconnecting → active/failed)', () => {
  const fabric = createFabric({ seed: 't', channels: [{ id: 'chan-guard-a', lastSeenAt: NOW - DORMANT_THRESHOLD_MS - 1 }] });
  let calls = 0;
  const r = reconnect(fabric, 'chan-guard-a', { attempts: 5, baseMs: 2, probe: () => ++calls <= 2 ? false : true, now: NOW });
  assert.equal(r.status, 'active');
  assert.equal(r.attempts, 3);
  assert.deepEqual(r.backoffs, [2, 4, 8], 'backoff exponencial base 2');
  const ch = fabric.channels[0];
  assert.equal(ch.status, 'active');
  assert.equal(ch.attempts, 3);

  const fabric2 = createFabric({ seed: 't2', channels: [{ id: 'chan-relay-g', lastSeenAt: NOW - DORMANT_THRESHOLD_MS - 1 }] });
  const r2 = reconnect(fabric2, 'chan-relay-g', { attempts: 3, baseMs: 2, probe: () => false, now: NOW });
  assert.equal(r2.status, 'failed');
  assert.equal(fabric2.channels[0].status, 'failed');
  assert.deepEqual(r2.backoffs, [2, 4, 8]);

  // canal ativo não entra em reativação
  const fabric3 = createFabric({ seed: 't3', channels: [{ id: 'chan-gpu-f', lastSeenAt: NOW }] });
  const r3 = reconnect(fabric3, 'chan-gpu-f', { now: NOW });
  assert.equal(r3.attempts, 0);
  assert.equal(r3.status, 'active');
  assert.throws(() => reconnect(fabric3, 'fantasma', {}), /desconhecido/);
});

test('loopPerpetuo: tick sorteia canal, renova atividade e revive adormecidos', () => {
  const fabric = createFabric({ seed: 'loop', channels: [
    { id: 'a', lastSeenAt: NOW - DORMANT_THRESHOLD_MS - 1 },
    { id: 'b', lastSeenAt: NOW },
  ] });
  const history = loopPerpetuo(fabric, { ticks: 3, now: NOW });
  assert.equal(history.length, 3);
  assert.equal(fabric.channels[0].status, 'active', 'canal adormecido deve ser revivido no primeiro tick');
  assert.ok(history.every((t) => t.picked && t.at));
});

test('compute x122: fatiamento em exatamente 122 shards sem perder nem duplicar tarefas', () => {
  assert.equal(WORKFLOW_SCALE, 122);
  const tasks = Array.from({ length: 244 }, (_, i) => ({ id: `t${i}` }));
  const shards = shardWorkload(tasks);
  assert.equal(shards.length, 122);
  assert.ok(shards.every((s) => s.length === 2), '244/122 = 2 tarefas por shard');
  const flat = shards.flat().map((t) => t.id);
  assert.equal(flat.length, tasks.length);
  assert.equal(new Set(flat).size, tasks.length, 'nenhuma duplicação');
  const small = shardWorkload(Array.from({ length: 7 }, (_, i) => ({ id: `s${i}` })));
  const lens = small.map((s) => s.length).sort((a, b) => b - a);
  assert.ok(lens[0] - lens[lens.length - 1] <= 1, 'balanceamento com diferença ≤ 1');
  assert.throws(() => shardWorkload([], 0), /scale/);
});

test('compute x122: perfil de força computacional satura em x122', () => {
  const fleet122 = saturate([{ id: 'gpu-local', flops: 10 }, { id: 'gpu-peer', flops: 6 }]);
  assert.equal(fleet122.length, 122);
  const profile = computeProfile(fleet122);
  assert.equal(profile.scale, 122);
  assert.equal(profile.lanes, 122);
  assert.equal(profile.speedup, 122, 'frota saturada ⇒ x122');
  const totalFlops = fleet122.reduce((s, n) => s + n.flops, 0);
  assert.equal(profile.totalFlops, totalFlops);
  assert.equal(profile.capacityIndex, totalFlops * 122);
  const small = computeProfile([{ id: 'a', flops: 5 }]);
  assert.equal(small.lanes, 1, 'nós insuficientes ⇒ paralelismo limitado pela frota');
  assert.throws(() => computeProfile([]), /não vazio/);
});

test('relay: detecta workflows adormecidos há mais de 3 anos', () => {
  const workflows = [
    { name: 'ci', lastRunAt: NOW - 4 * YEAR_MS },
    { name: 'shader-gate', lastRunAt: NOW - 10 * YEAR_MS },
    { name: 'agentic-heartbeat', lastRunAt: NOW },
    { name: 'antigo-iso', lastRunAt: new Date(NOW - 5 * YEAR_MS).toISOString() },
  ];
  const dormant = detectDormantWorkflows(workflows, NOW);
  assert.deepEqual(dormant.map((d) => d.name), ['ci', 'shader-gate', 'antigo-iso']);
  assert.ok(dormant[1].dormantForYears >= 10);
});

test('relay: plano de reestabelecimento + heartbeat com invariante do loop perpétuo', () => {
  const workflows = [{ name: 'ci', lastRunAt: NOW - 4 * YEAR_MS }];
  const plan = reestablishPlan(workflows, NOW);
  assert.equal(plan.length, 1);
  assert.equal(plan[0].workflow, 'ci');
  assert.equal(plan[0].event_type, 'forge-reestablish');
  assert.equal(plan[0].inputs.loop, 'perpetuo');
  assert.equal(dispatchPayload({ workflow: 'x' }).ref, 'main');
  assert.throws(() => dispatchPayload({}), /obrigatório/);

  const fabric = createFabric({ seed: 'hb' });
  const state = heartbeat({ tick: 7, channels: fabric.channels, workflows, now: NOW });
  assert.equal(loopInvariant(state), true);
  assert.equal(state.tick, 7);
  assert.deepEqual(state.revived, ['ci']);
  assert.ok(state.nextTickAt > state.at, 'próximo tick agendado (cron a cada 30 min)');
  assert.equal(loopInvariant({ tick: 8, connections: [], loop: 'perpetuo' }), false);
  assert.throws(() => heartbeat({ tick: -1 }), /tick/);
});
