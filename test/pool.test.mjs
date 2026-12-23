// Testes do Pool do Núcleo de Processamento Nativo — roda com: node --test test/pool.test.mjs
// Frota pós-aporte 1 BTC materializada: 17 nós, 142 slots-flop, fullnodes PoW, x122.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { materializePool, spinFullnodes, buildTasks, runPoolE2E, onionFor, POOL_FULLNODE_IDS } from '../src/agentic/pool.mjs';
import { isValidOnion } from '../src/forgenet/lora-tor.mjs';
import { BASELINE_NODES, expansionNodes, expansionProfile } from '../src/bait/investment.mjs';

const ids = Array.from({ length: 77 }, (_, i) => `lib-${String(i + 1).padStart(2, '0')}`);
const tasks = buildTasks(ids);

test('pool: materializa a frota pós-aporte com contrato 17 nós / 142 slots-flop', () => {
  const p = materializePool();
  assert.equal(p.nodes.length, 17);
  assert.equal(p.baseline.length, 8);
  assert.equal(p.expansion.length, 9);
  assert.equal(p.totalFlops, 142);
  assert.equal(p.byArea['gpu-forging'].flops, 120); // 5 nós × 24
  assert.equal(p.byArea['fullnodes'].flops, 12); // 3 nós × 4
  assert.equal(p.byArea['lora-tor'].flops, 2);
  assert.equal(p.byArea['baseline'].flops, 8);
});

test('pool: onion v3 determinístico e válido para o trio de fullnodes', () => {
  for (const id of POOL_FULLNODE_IDS) {
    assert.ok(isValidOnion(onionFor(id)), `onion inválido para ${id}`);
    assert.equal(onionFor(id), onionFor(id), 'onion deve ser determinístico');
  }
  assert.notEqual(onionFor('fullnode-01'), onionFor('fullnode-02'), 'ids diferentes não podem colidir');
});

test('pool: fullnode rejeita self-peer e o trio fica com 2 pares cada', () => {
  const trio = spinFullnodes({ difficulty: 2 });
  assert.equal(trio.length, 3);
  for (const n of trio) assert.equal(n.peers.size, 2);
  assert.throws(() => trio[0].addPeer(trio[0]), /consigo mesmo/);
});

test('pool: mineração PoW produz bloco com prefixo difficulty e cadeia válida', () => {
  const [a] = spinFullnodes({ difficulty: 2 });
  for (let i = 0; i < 5; i++) a.submitTask({ type: 'asset-index', payload: { lib: ids[i] } });
  const block = a.mineBatch(16);
  assert.equal(block.tasks.length, 5);
  assert.ok(block.hash.startsWith('00'), `bloco deve ter PoW difficulty 2, hash=${block.hash.slice(0, 8)}…`);
  assert.equal(block.reward, 5);
  assert.ok(a.ledger.validate());
  assert.equal(a.ledger.balance(a.id), 5);
});

test('pool: sincronização adota a cadeia mais longa VÁLIDA e converge o trio', () => {
  const [a, b, c] = spinFullnodes({ difficulty: 2 });
  for (const t of tasks.slice(0, 20)) a.submitTask({ type: 'asset-index', payload: { lib: t.id } });
  while (a.ledger.mempool.length) a.mineBatch(16); // 2 blocos (16 + 4)
  for (const t of tasks.slice(0, 3)) b.submitTask({ type: 'asset-index', payload: { lib: t.id } });
  b.mineBatch(16); // 1 bloco — mais curta que a de A
  const heightsBefore = [a, b, c].map((n) => n.ledger.chain.length - 1);
  assert.deepEqual(heightsBefore, [2, 1, 0]);
  assert.ok(b.syncFrom(a), 'B deve adotar a cadeia mais longa de A');
  assert.ok(!a.syncFrom(b), 'A NÃO deve adotar cadeia mais curta de B');
  assert.ok(c.syncFrom(b), 'C deve adotar via B a cadeia mais longa');
  const heights = [a, b, c].map((n) => n.ledger.chain.length - 1);
  assert.deepEqual(heights, [2, 2, 2]);
  const tips = new Set([a, b, c].map((n) => n.ledger.chain[n.ledger.chain.length - 1].hash));
  assert.equal(tips.size, 1);
  assert.ok([a, b, c].every((n) => n.ledger.validate()));
});

test('pool: fatiamento x122 do workload sem perda e sem duplicata', () => {
  const st = runPoolE2E({ tasks, difficulty: 2, mineQuotas: [40, 16, 8] });
  assert.equal(st.shards.count, 122);
  assert.equal(st.shards.lossOrDuplicate, 0);
  assert.ok(st.shards.deviation <= 1);
});

test('pool: escalonamento ponderado aloca cada tarefa exatamente uma vez', () => {
  const st = runPoolE2E({ tasks, difficulty: 2 });
  const total = st.schedule.plan.reduce((s, p) => s + p.tasks, 0);
  assert.equal(total, 77);
  const heavy = st.schedule.plan.find((p) => p.node === 'gpu-forja-01');
  const light = st.schedule.plan.find((p) => p.node === 'baseline-01');
  assert.ok(heavy.tasks > light.tasks, 'nó de 24 flops deve receber mais que nó de 1 flops');
});

test('pool: makespan pós-aporte menor que pré-aporte (aceleração medida > 1)', () => {
  const st = runPoolE2E({ tasks, difficulty: 2 });
  const { makespanBeforeMs, makespanAfterMs, measuredSpeedup } = st.acceleration;
  assert.ok(makespanAfterMs < makespanBeforeMs, `${makespanAfterMs} deve ser < ${makespanBeforeMs}`);
  assert.ok(measuredSpeedup > 1);
  assert.ok(Number.isFinite(measuredSpeedup));
});

test('pool: perfil do aporte confere com o plano (64→2414, ×37.719, lanes 8→17)', () => {
  const profile = expansionProfile();
  assert.equal(profile.before.capacityIndex, 64);
  assert.equal(profile.after.capacityIndex, 2414);
  assert.equal(profile.growthFactor, 37.719);
  assert.equal(profile.before.lanes, 8);
  assert.equal(profile.after.lanes, 17);
  assert.equal(profile.saturated, false);
  assert.equal(BASELINE_NODES.length + expansionNodes().length, 17);
});

test('pool: execução E2E converge os 3 fullnodes e grava estado estrutural coerente', () => {
  const st = runPoolE2E({ tasks, difficulty: 2, mineQuotas: [40, 16, 8] });
  assert.equal(st.pool.nodes, 17);
  assert.equal(st.pool.totalFlops, 142);
  assert.equal(st.fullnodes.converged, true);
  assert.equal(st.fullnodes.valid, true);
  assert.deepEqual(st.fullnodes.heightsAfterSync, [3, 3, 3]);
  assert.deepEqual(st.fullnodes.heightsBeforeSync, [3, 1, 1]);
  assert.ok(st.fullnodes.adoptedB && st.fullnodes.adoptedC);
  assert.equal(st.acceleration.before.capacityIndex, 64);
  assert.equal(st.acceleration.after.capacityIndex, 2414);
});
