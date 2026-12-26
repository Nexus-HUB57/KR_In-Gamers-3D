// Testes ForgeOpt — otimizações Forge3D + ForgeNet end to end
// O1 dedupe de replay no mempool · O2 caminho quente do PoW · O3 LPT canônico + baseline weighted-count
// O4 reputação anti-Sybil · O5 minDistance grade espacial · O6 prefilter envmap
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import { ForgeLedger, FTOK_PER_TASK, blockHash, tasksRoot } from '../src/forgenet/ledger.mjs';
import { schedule, estimateEta } from '../src/forgenet/scheduler.mjs';
import { ReputationTracker, REP_CONFIG } from '../src/forgenet/reputation.mjs';
import { ForgeFullNode } from '../src/forgenet/node.mjs';
import { materializePool, buildTasks } from '../src/agentic/pool.mjs';
import { poissonDisk, minDistance, minDistanceNaive } from '../src/studio/poisson.mjs';
import { prefilterCubemap, prefilterMipChain, gaussianKernel, kernelCacheStats } from '../src/studio/envmap.mjs';

const ONION = (c) => c.repeat(56) + '.onion';
const sha = (s) => createHash('sha256').update(s).digest('hex');

// ── O1 · dedupe de replay no mempool ─────────────────────────────────────────

test('O1: reenvio idêntico não re-entra na mempool (replay deduped)', () => {
  const l = new ForgeLedger({ difficulty: 3 });
  const t = { type: 'render', payload: { scene: 'replay' }, submitter: 'studio' };
  const a = l.submitTask(t);
  const b = l.submitTask(t); // replay exato
  l.submitTask({ ...t });    // replay por cópia — mesmo id determinístico
  assert.equal(l.mempool.length, 1, 'mempool deve ter exatamente 1 tarefa');
  assert.equal(l.stats.duplicates, 2);
  assert.equal(l.stats.accepted, 1);
  assert.equal(l.stats.submitted, 3);
  assert.equal(a.id, sha(JSON.stringify(t)).slice(0, 16));
  assert.equal(b, null, 'replay retorna null (nenhuma tarefa nova)');
});

test('O1: replay APÓS mineração também é rejeitado (anti-replay vitalício)', () => {
  const l = new ForgeLedger({ difficulty: 3 });
  const t = { type: 'asset-index', payload: { lib: 'lib-01' } };
  l.submitTask(t);
  l.mineBlock('node-1', 16);
  assert.equal(l.mempool.length, 0);
  l.submitTask(t); // mesma tarefa já paga em FTOK
  assert.equal(l.mempool.length, 0, 'trabalho já minerado não pode ser re-minerado');
  assert.equal(l.stats.duplicates, 1);
});

test('O1: tarefas distintas seguem entrando normalmente (zero falso positivo)', () => {
  const l = new ForgeLedger({ difficulty: 3 });
  for (let i = 0; i < 5; i++) l.submitTask({ type: 'render', payload: { scene: `demo-${i}` } });
  assert.equal(l.mempool.length, 5);
  assert.equal(l.stats.duplicates, 0);
  const block = l.mineBlock('node-1', 16);
  assert.equal(block.tasks.length, 5);
  assert.equal(block.reward, 5 * FTOK_PER_TASK);
  assert.ok(l.validate());
});

// ── O2 · caminho quente do PoW ───────────────────────────────────────────────

test('O2: 1 stringify por bloco e hash válido (blockHash recomputa igual)', () => {
  const l = new ForgeLedger({ difficulty: 4 });
  for (let i = 0; i < 3; i++) l.submitTask({ type: 'render', payload: { scene: `hot-${i}` } });
  const block = l.mineBlock('node-hot', 16, { timestamp: 1700000000000 });
  assert.equal(l.stats.lastMined.stringifies, 1, 'caminho quente deve fazer 1 JSON.stringify por bloco');
  assert.ok(l.stats.lastMined.tries >= 1);
  assert.equal(blockHash(block), block.hash, 'hash deve validar pela definição canônica');
  assert.ok(block.hash.startsWith('0000'));
  assert.ok(l.validate());
});

test('O2: bloco otimizado é IDÊNTICO ao algoritmo de referência (nonce e hash byte a byte)', () => {
  // algoritmo de referência (pré-caminho-quente, formato canônico tasksRoot):
  // 1 JSON.stringify do header INTEIRO por tentativa de nonce
  const legacyMine = ({ tasks, prev, miner, timestamp, difficulty }) => {
    const target = '0'.repeat(difficulty);
    const root = tasksRoot(tasks);
    let nonce = 0;
    for (;;) {
      const header = {
        index: prev.index + 1,
        prevHash: prev.hash,
        timestamp,
        tasksRoot: root,
        nonce,
        miner,
        reward: tasks.length * FTOK_PER_TASK,
      };
      const h = sha(JSON.stringify(header));
      if (h.startsWith(target)) return { block: { ...header, hash: h }, tries: nonce + 1 };
      nonce += 1;
    }
  };
  const l = new ForgeLedger({ difficulty: 4 });
  for (let i = 0; i < 4; i++) l.submitTask({ type: 'render', payload: { scene: `eq-${i}` }, submitter: 'probe' });
  const snapshot = l.mempool.map((t) => ({ ...t, payload: JSON.parse(JSON.stringify(t.payload)) }));
  const prev = { ...l.chain[l.chain.length - 1] };
  const optimized = l.mineBlock('node-eq', 16, { timestamp: 1700000000000 });
  const legacy = legacyMine({ tasks: snapshot, prev, miner: 'node-eq', timestamp: 1700000000000, difficulty: 4 });
  assert.equal(optimized.hash, legacy.block.hash, 'hash deve ser byte a byte idêntico');
  assert.equal(optimized.nonce, legacy.block.nonce, 'nonce encontrado deve ser idêntico');
  assert.ok(l.stats.lastMined.tries >= 1);
  assert.equal(l.stats.lastMined.stringifies, 1);
  assert.ok(l.validate());
});

test('O2: timestamp fixado → busca de nonce determinística (mesma prova re-executável)', () => {
  const mine = () => {
    const l = new ForgeLedger({ difficulty: 3 });
    for (let i = 0; i < 2; i++) l.submitTask({ type: 'render', payload: { scene: `det-${i}` }, submitter: 'probe', createdAt: 0 });
    return l.mineBlock('node-det', 16, { timestamp: 1234567890123 });
  };
  const a = mine();
  const b = mine();
  assert.equal(a.hash, b.hash, 'mesmo conteúdo + timestamp fixo → mesmo bloco');
  assert.equal(a.nonce, b.nonce);
});

// ── O3 · LPT canônico (default) vs baseline weighted-count ──────

test('O3: escalonador canônico (LPT) aloca cada tarefa exatamente 1× (invariante)', () => {
  const tasks = buildTasks(Array.from({ length: 77 }, (_, i) => `lib-${String(i + 1).padStart(2, '0')}`));
  const pool = materializePool();
  const plan = schedule(tasks, pool.nodes); // default canônico: LPT com etaMs
  const all = plan.flatMap((p) => p.tasks);
  assert.equal(all.length, 77);
  assert.equal(new Set(all).size, 77, 'nenhuma tarefa perdida ou duplicada');
  assert.deepEqual(plan.map((p) => p.node), pool.nodes.map((n) => n.id), 'planos na ordem dos nós');
});

test('O3: LPT reduz o makespan frente à baseline weighted-count (carga desbalanceada)', () => {
  // carga adversária: 1 tarefa pesada + muitas leves — LPT coloca a pesada
  // primeiro no nó mais rápido; a cota por contagem pode dejá-la num nó lento
  const tasks = [
    { id: 'heavy', costFlops: 9000 },
    ...Array.from({ length: 30 }, (_, i) => ({ id: `t${i}`, costFlops: 100 })),
  ];
  const nodes = [
    { id: 'gpu-big', flops: 30 },
    { id: 'gpu-mid', flops: 10 },
    { id: 'cpu-weak', flops: 1 },
  ];
  const makespan = (plan) => Math.max(...nodes.map((n, i) =>
    plan[i].tasks.reduce((s, id) => s + estimateEta(tasks.find((t) => t.id === id), n), 0)));
  const count = makespan(schedule(tasks, nodes, { strategy: 'weighted-count' })); // baseline legada
  const lpt = makespan(schedule(tasks, nodes)); // default canônico (LPT)
  assert.ok(lpt <= count, `LPT (${lpt}ms) deve ser ≤ weighted-count (${count}ms)`);
  assert.equal(schedule(tasks, nodes)[0].tasks[0], 'heavy',
    'LPT deve dar a tarefa mais pesada ao nó mais rápido (ordem determinística)');
});

test('O3: estratégia desconhecida rejeitada; weighted-count preservada (compatibilidade)', () => {
  assert.throws(() => schedule([{ id: 'x' }], [{ id: 'n', flops: 1 }], { strategy: 'random' }));
  assert.throws(() => schedule([{ id: 'x' }], [{ id: 'n', flops: 1 }], { strategy: 'weighted-lpt' }));
  const tasks = Array.from({ length: 10 }, (_, i) => ({ id: `t${i}`, costFlops: 100 }));
  const plan = schedule(tasks, [{ id: 'n1', flops: 10 }, { id: 'n2', flops: 5 }]); // default intacto
  assert.equal(plan.flatMap((p) => p.tasks).length, 10);
  const countPlan = schedule(tasks, [{ id: 'n1', flops: 10 }, { id: 'n2', flops: 5 }], { strategy: 'weighted-count' });
  assert.equal(countPlan.flatMap((p) => p.tasks).length, 10); // baseline preservada
});

// ── O4 · reputação anti-Sybil ────────────────────────────────────────────────

test('O4: newcomer entra com teto anti-Sybil e só blocos válidos promovem', () => {
  const rep = new ReputationTracker();
  const e = rep.introduce('sybil-01');
  assert.equal(e.role, 'newcomer');
  assert.ok(e.capped);
  assert.ok(rep.score('sybil-01') <= REP_CONFIG.newcomerCap, 'score do newcomer preso ao teto');
  for (let i = 0; i < 50; i++) rep.recordTask('sybil-01', 1); // só tarefas não promovem
  assert.ok(rep.score('sybil-01') <= REP_CONFIG.newcomerCap, 'Sybil sem bloco válido não cresce');
  const after = rep.recordBlock('sybil-01', { tasks: 4 });
  assert.equal(after.role, 'peer', 'primeiro bloco válido promove');
  assert.ok(rep.score('sybil-01') > REP_CONFIG.newcomerCap, 'cap sai após prova de trabalho');
});

test('O4: slash por cadeia inválida, piso 0, teto 100', () => {
  const rep = new ReputationTracker();
  rep.introduce('peer-a');
  for (let i = 0; i < 10; i++) rep.recordBlock('peer-a', { tasks: 4 }); // sobe: 5 + 10×(2+1) = 35
  assert.ok(rep.score('peer-a') > REP_CONFIG.start);
  rep.slash('peer-a', 'cadeia inválida oferecida na sync');
  assert.equal(rep.entries.get('peer-a').slashes, 1);
  for (let i = 0; i < 20; i++) rep.slash('peer-a', 'reincidência');
  assert.equal(rep.score('peer-a'), REP_CONFIG.min, 'piso 0 (não negativo)');
  const hoarder = new ReputationTracker();
  for (let i = 0; i < 400; i++) hoarder.recordBlock('mine-all', { tasks: 16 });
  assert.equal(hoarder.score('mine-all'), REP_CONFIG.max, 'teto 100');
});

test('O4: ranking determinístico (score desc, empate por id asc)', () => {
  const build = () => {
    const rep = new ReputationTracker();
    rep.introduce('b'); rep.introduce('a'); rep.introduce('c');
    rep.recordBlock('b', { tasks: 2 });
    rep.recordBlock('a', { tasks: 2 });
    rep.slash('c', 'ofensa');
    return rep.ranking().map((e) => `${e.id}:${e.effective}`);
  };
  assert.deepEqual(build(), build(), 'duas execuções → ranking idêntico');
  const rep = new ReputationTracker();
  rep.introduce('z'); rep.introduce('m'); rep.introduce('f');
  rep.recordBlock('z', { tasks: 1 });
  const top = rep.ranking();
  assert.equal(top[0].id, 'z');
  assert.ok(top[1].id < top[2].id, 'empate resolve por id ascendente');
});

test('O4: fullnode integra reputação — bloco próprio credita, cadeia inválida aplica slash', () => {
  const a = new ForgeFullNode({ id: 'node-a', onion: ONION('a'), flops: 8, difficulty: 2 });
  for (let i = 0; i < 3; i++) a.submitTask({ type: 'asset-index', payload: { lib: `l-${i}` } });
  a.mineBatch(16);
  assert.ok(a.rep.score('node-a') > REP_CONFIG.newcomerStart, 'mineração credita o próprio nó');
  assert.equal(a.rep.entries.get('node-a').role, 'peer');

  const b = new ForgeFullNode({ id: 'node-b', onion: ONION('b'), flops: 4, difficulty: 2 });
  a.addPeer(b); b.addPeer(a);
  assert.ok(b.repScore('node-a') <= REP_CONFIG.newcomerCap, 'par novo entra com teto anti-Sybil');

  // B oferece uma cadeia MAIS LONGA porém inválida (ordem de guardas da
  // auditoria 2026-12-25: gênese/curto-circuito antes; slash só quando a
  // cadeia realmente oferecida falha no validateChain local)
  for (let i = 0; i < 2; i++) {
    b.submitTask({ type: 'asset-index', payload: { lib: `b-${i}` } });
    b.mineBatch(16);
  }
  assert.ok(b.ledger.chain.length > a.ledger.chain.length, 'cadeia de B precisa ser mais longa');
  b.ledger.chain[1] = { ...b.ledger.chain[1], prevHash: 'f'.repeat(64) }; // cadeia inválida forjada em B
  assert.equal(a.syncFrom(b), false, 'A não adota cadeia inválida de B');
  assert.equal(a.rep.entries.get('node-b').slashes, 1, 'par com cadeia inválida leva slash');
  assert.equal(a.repScore('node-b'), REP_CONFIG.min, 'slash pisa no score');
});

// ── O5 · minDistance com grade espacial ──────────────────────────────────────

test('O5: minDistance grade = oráculo naive bit a bit (poisson real)', () => {
  for (const seed of [57, 1, 999]) {
    const p = poissonDisk({ width: 100, height: 100, radius: 10, seed });
    assert.ok(Object.is(minDistance(p.points), minDistanceNaive(p.points)), `seed ${seed}`);
  }
  // valores de referência capturados ANTES da otimização (probe pré-ForgeOpt)
  assert.equal(minDistance(poissonDisk({ width: 100, height: 100, radius: 10, seed: 57 }).points), 10.03227828122430054);
  assert.equal(minDistance(poissonDisk({ width: 100, height: 100, radius: 10, seed: 1 }).points), 10.05588010651990949);
});

test('O5: casos adversários — duplicatas, colineares, par 1e-12, caixa gigante', () => {
  const sets = [
    [{ x: 0, y: 0 }, { x: 0, y: 0 }],
    [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }],
    [{ x: 1, y: 1 }, { x: 1 + 1e-12, y: 1 }, { x: 50, y: 50 }],
    [{ x: 0, y: 0 }, { x: 1e7, y: 0 }, { x: 0, y: 1e7 }, { x: 1, y: 1 }],
    Array.from({ length: 300 }, (_, i) => ({ x: (i * 37) % 1000 / 10, y: (i * 7919) % 1000 / 10 })),
  ];
  for (const s of sets) assert.ok(Object.is(minDistance(s), minDistanceNaive(s)), `set ${JSON.stringify(s[0])}`);
  assert.equal(minDistance([]), Infinity);
  assert.equal(minDistance([{ x: 1, y: 2 }]), Infinity);
});

// ── O6 · prefilter envmap byte a byte ────────────────────────────────────────

const REF_KERNEL = '289b453f8b2c8081ab4a32f68a58434ea299ea534e3678c7fe1fce353c7847b3';
const REF_PREFILTER = '4c8d4be74034e103abf2d0695b9515dfbe5f43ff1f9ea7f14db97d2acd2e1d6c';
const REF_MIPCHAIN = 'b57eb7d0b0c18c14b2978b1e76cfe6750a78ba3743bff299ba8dbc2419b5fab7';
const H = (o) => sha(JSON.stringify(o));

test('O6: kernel gaussiano em cache é idêntico ao oráculo capturado pré-otimização', () => {
  const k7 = gaussianKernel(7, 2.5);
  assert.equal(H([...k7]), REF_KERNEL);
  const again = gaussianKernel(7, 2.5);
  assert.equal(again, k7, 'segunda chamada deve reusar o array em cache (0 recálculo)');
  const st = kernelCacheStats();
  assert.ok(st.hits >= 1 && st.misses >= 1);
});

test('O6: prefilterCubemap e mip chain byte a byte idênticos aos resumos de referência', () => {
  const size = 8;
  const mk = (seed) => {
    const d = new Uint8Array(size * size * 4);
    let s = seed;
    for (let i = 0; i < d.length; i++) { s = (s * 1103515245 + 12345) >>> 0; d[i] = s & 0xff; }
    return d;
  };
  const faces = { px: mk(1), nx: mk(2), py: mk(3), ny: mk(4), pz: mk(5), nz: mk(6) };
  const r50 = prefilterCubemap({ faces, size, roughness: 0.5 });
  assert.equal(H({ faces: r50.faces, sigma: r50.sigma, radius: r50.radius }), REF_PREFILTER);
  assert.equal(H(prefilterMipChain({ faces, size })), REF_MIPCHAIN);
  const st = kernelCacheStats();
  assert.ok(st.hits >= 6, `6 faces do mesmo σ devem gerar cache hits (hits=${st.hits})`);
});

test('O6: energia preservada e monotonia da roughness (contrato da Studio intacto)', () => {
  const size = 8;
  const face = new Uint8Array(size * size * 4).fill(200);
  const faces = { px: face, nx: face, py: face, ny: face, pz: face, nz: face };
  const uniforme = prefilterCubemap({ faces, size, roughness: 0.3 });
  const soma = (d) => d.reduce((s, v) => s + v, 0);
  assert.ok(Math.abs(soma(uniforme.faces.px) / soma(face) - 1) < 0.05, 'blur de face uniforme preserva energia');
  const iso = prefilterCubemap({
    faces: { px: face, nx: face, py: face, ny: face, pz: face, nz: face },
    size, roughness: 0.1,
  });
  const meio = prefilterCubemap({
    faces: { px: face, nx: face, py: face, ny: face, pz: face, nz: face },
    size, roughness: 0.9,
  });
  assert.ok(iso.sigma < meio.sigma, 'roughness maior → sigma maior');
});
