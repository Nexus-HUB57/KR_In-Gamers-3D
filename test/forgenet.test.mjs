// Testes do protótipo ForgeNet — roda com: node --test test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ForgeLedger, FTOK_PER_TASK, blockHash } from '../src/forgenet/ledger.mjs';
import { schedule, estimateEta } from '../src/forgenet/scheduler.mjs';
import { LoraRegistry, isValidOnion, buildCircuit } from '../src/forgenet/lora-tor.mjs';
import { ForgeFullNode } from '../src/forgenet/node.mjs';

const ONION_A = 'a'.repeat(56) + '.onion';
const ONION_B = 'b'.repeat(56) + '.onion';
const ONION_C = 'c'.repeat(56) + '.onion';
const ONION_D = 'd'.repeat(56) + '.onion';

test('ledger: PoW, validação e saldo FTOK', () => {
  const ledger = new ForgeLedger({ difficulty: 4 });
  assert.equal(ledger.validate(), true, 'gênese deve validar');

  for (let i = 0; i < 5; i++) {
    ledger.submitTask({ type: 'render', payload: { scene: `demo-${i}` }, submitter: 'studio' });
  }
  const block = ledger.mineBlock('node-1');
  assert.equal(block.tasks.length, 5);
  assert.equal(block.hash.startsWith('0000'), true, 'PoW difficulty=4 deve gerar hash 0000...');
  assert.equal(ledger.validate(), true);
  assert.equal(ledger.balance('node-1'), 5 * FTOK_PER_TASK);
});

test('ledger: mempool limita tarefas por bloco', () => {
  const ledger = new ForgeLedger({ difficulty: 3 });
  for (let i = 0; i < 20; i++) {
    ledger.submitTask({ type: 'asset-index', payload: { q: `hdri-16k-${i}` } });
  }
  const block = ledger.mineBlock('node-2', 8);
  assert.equal(block.tasks.length, 8);
  assert.equal(ledger.mempool.length, 12);
});

test('ledger: detecta adulteração de payload', () => {
  const ledger = new ForgeLedger({ difficulty: 3 });
  ledger.submitTask({ type: 'lora-finetune', payload: { rank: 16 } });
  ledger.mineBlock('node-3');
  ledger.chain[1].tasks[0].payload.rank = 64; // adulteração
  assert.equal(ledger.validate(), false, 'cadeia adulterada deve falhar');
});

test('ledger: nonce está coberto pelo hash do bloco', () => {
  const ledger = new ForgeLedger({ difficulty: 3 });
  const block = ledger.mineBlock('n');
  const { hash, ...header } = block;
  assert.equal(blockHash(header), hash);
});

test('scheduler: distribui todas as tarefas sem repetição', () => {
  const tasks = Array.from({ length: 10 }, (_, i) => ({ id: `t${i}`, costFlops: 100 }));
  const nodes = [{ id: 'n1', flops: 10 }, { id: 'n2', flops: 5 }];
  const plan = schedule(tasks, nodes);
  const all = plan.flatMap((p) => p.tasks);
  assert.equal(all.length, 10);
  assert.equal(new Set(all).size, 10, 'nenhuma tarefa pode ser duplicada');
  // nó mais forte recebe cota maior ou igual
  const [n1, n2] = plan.map((p) => p.tasks.length);
  assert.ok(n1 >= n2, `peso maior deve receber >= tarefas (${n1} vs ${n2})`);
});

test('scheduler: rejeita estratégia desconhecida', () => {
  assert.throws(() => schedule([{ id: 'x' }], [{ id: 'n', flops: 1 }], { strategy: 'random' }));
});

test('estimateEta: nó mais rápido produz ETA menor', () => {
  const task = { costFlops: 1000 };
  const slow = estimateEta(task, { flops: 10 });
  const fast = estimateEta(task, { flops: 100 });
  assert.equal(slow, 100_000);
  assert.equal(fast, 10_000);
  assert.ok(fast < slow);
});

test('lora+tor: validação de onion v3', () => {
  assert.equal(isValidOnion(ONION_A), true);
  assert.equal(isValidOnion('http://exemplo.com'), false);
  assert.equal(isValidOnion('x'.repeat(55) + '.onion'), false, '55 chars é inválido');
});

test('lora+tor: registro de adapter LoRA determinístico', () => {
  const registry = new LoraRegistry();
  const weightsHash = 'f'.repeat(64);
  const adapter = registry.register({
    baseModel: 'forge-3d-gen-5t',
    rank: 32,
    alpha: 64,
    weightsHash,
    owner: 'forge',
  });
  assert.equal(registry.get(adapter.id).rank, 32);
  assert.equal(registry.get(adapter.id).alpha, 64);
  const second = registry.register({ baseModel: 'forge-3d-gen-5t', rank: 32, alpha: 64, weightsHash });
  assert.equal(adapter.id, second.id, 'mesmos inputs devem gerar mesmo id');
  assert.throws(() => registry.register({ baseModel: 'x', rank: 0, alpha: 1, weightsHash }));
  assert.throws(() => registry.register({ baseModel: 'x', rank: 1, alpha: 1, weightsHash: 'curto' }));
});

test('lora+tor: circuito onion de 3 saltos', () => {
  const circuit = buildCircuit(
    [{ onion: ONION_A }, { onion: ONION_B }, { onion: ONION_C }, { onion: ONION_D }],
    'sessao-forge'
  );
  assert.equal(circuit.hops.length, 3);
  assert.equal(new Set(circuit.hops).size, 3, 'saltos devem ser distintos');
  assert.equal(circuit.sessionId.length, 32);
  assert.throws(() => buildCircuit([{ onion: ONION_A }, { onion: ONION_B }], 'x'));
});

test('fullnode: exige onion v3 e rejeita self-peer', () => {
  assert.throws(() => new ForgeFullNode({ id: 'a', onion: 'http://ruim', flops: 1 }));
  const a = new ForgeFullNode({ id: 'a', onion: ONION_A, flops: 10 });
  assert.throws(() => a.addPeer(a));
});

test('fullnode: escalona entre si e pares', () => {
  const a = new ForgeFullNode({ id: 'a', onion: ONION_A, flops: 10 });
  const b = new ForgeFullNode({ id: 'b', onion: ONION_B, flops: 20 });
  a.addPeer(b);
  const tasks = Array.from({ length: 6 }, (_, i) => ({ id: `t${i}`, costFlops: 10 }));
  const plan = a.planExecution(tasks);
  assert.equal(plan.length, 2);
  assert.equal(plan.flatMap((p) => p.tasks).length, 6);
});

test('fullnode: sincroniza cadeia mais longa válida', () => {
  const a = new ForgeFullNode({ id: 'a', onion: ONION_A, flops: 10 });
  const b = new ForgeFullNode({ id: 'b', onion: ONION_B, flops: 20 });
  a.addPeer(b);
  b.addPeer(a);
  a.submitTask({ type: 'asset-index', payload: { q: 'hdri 16k' } });
  a.mineBatch();
  assert.equal(b.syncFrom(a), true);
  assert.equal(b.ledger.chain.length, 2);

  // cadeia adulterada não deve ser adotada
  a.ledger.chain[1].tasks[0].payload.q = 'hacked';
  assert.equal(b.syncFrom(a), false);
});

test('scheduler LPT: makespan menor que cota por contagem em custo desigual', async () => {
  const { makespanMs } = await import('../src/forgenet/scheduler.mjs');
  const tasks = [{id:'big',costFlops:1000},...Array.from({length:9},(_,i)=>({id:'s'+i,costFlops:10}))];
  const nodes=[{id:'fast',flops:100},{id:'slow',flops:10}];
  const plan=schedule(tasks,nodes);
  assert.ok(plan.find(p=>p.node==='fast').tasks.includes('big'));
  assert.ok(makespanMs(plan) <= 10000, String(makespanMs(plan)));
});
test('ledger: tasksRoot detecta adulteração e PoW usa header', async () => {
  const { tasksRoot } = await import('../src/forgenet/ledger.mjs');
  const l=new ForgeLedger({difficulty:2}); l.submitTask({type:'r',payload:{a:1}}); const b=l.mineBlock('n');
  const root=tasksRoot(b.tasks); b.tasks[0].payload.a=2;
  assert.notEqual(tasksRoot(b.tasks),root); assert.equal(l.validate(),false);
});
