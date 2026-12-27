// Testes ForgeNet · O7 janela de replay GLOBAL entre nós (TICK 10)
// Determinísticos: createdAt/timestamp fixados, zero relógio de parede.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ReplayWindow, REPLAY_CONFIG } from '../src/forgenet/replay.mjs';
import { ForgeLedger } from '../src/forgenet/ledger.mjs';
import { ForgeFullNode } from '../src/forgenet/node.mjs';
import { spinFullnodes } from '../src/agentic/pool.mjs';

const ONION_A = 'a'.repeat(56) + '.onion';
const ONION_B = 'b'.repeat(56) + '.onion';
const TS = 1700000000000;

const node = (id, onion, flops, difficulty, replayWindow = null) =>
  new ForgeFullNode({ id, onion, flops, difficulty, replayWindow });

test('replay window: claim/known/recordMined determinísticos', () => {
  const w = new ReplayWindow();
  assert.equal(w.known('x'), false);
  assert.equal(w.claim('x'), true, '1º claim reserva');
  assert.equal(w.known('x'), true);
  assert.equal(w.claim('x'), false, 're-claim é replay de frota');
  assert.equal(w.stats.claimed, 1);
  assert.equal(w.stats.rejected, 1);
  assert.equal(w.recordMined('x'), true);
  assert.equal(w.stats.foreign, 0);
  assert.equal(w.recordMined('x', { foreign: true }), false, 'registro é idempotente');
  assert.equal(w.stats.mined, 1, 'não dupla-conta id já minerado');
});

test('replay window: eviction FIFO determinístico (janela finita)', () => {
  const w = new ReplayWindow({ windowCapacity: 3 });
  for (const id of ['a', 'b', 'c']) assert.equal(w.claim(id), true);
  assert.equal(w.claim('d'), true, '4º claim cabe (evicta o mais antigo)');
  assert.equal(w.stats.evicted, 1);
  assert.equal(w.known('a'), false, 'mais antigo sai primeiro (ordem de inserção do Map)');
  for (const id of ['b', 'c', 'd']) assert.equal(w.known(id), true);
  assert.equal(w.claim('a'), true, 'id evictado não minerado pode re-entrar (honesto)');
  assert.equal(w.known('b'), false, 'agora b é o mais antigo → evictado');
  assert.equal(w.stats.evicted, 2);
  assert.equal(REPLAY_CONFIG.windowCapacity, 4096, 'capacidade default da janela');
});

test('replay window: mined é VITALÍCIO (sobrevive ao eviction)', () => {
  const w = new ReplayWindow({ windowCapacity: 2 });
  for (const id of ['m1', 'm2', 'm3', 'm4']) {
    assert.equal(w.claim(id), true);
    assert.equal(w.recordMined(id), true);
  }
  for (const id of ['m1', 'm2', 'm3', 'm4']) assert.equal(w.known(id), true);
  assert.equal(w.stats.evicted, 0, 'janela FIFO evicta, mined nunca');
  assert.equal(w.stats.mined, 4);
});

test('O7 frota: replay entre nós bloqueado (pré e pós-mineração)', () => {
  const win = new ReplayWindow();
  const a = node('a', ONION_A, 10, 2, win);
  const b = node('b', ONION_B, 10, 2, win);
  const T = { type: 'render', payload: { scene: 't1' }, submitter: 'o7', createdAt: 0 };
  assert.ok(a.submitTask(T), 'aceito no nó A (reserva na janela)');
  assert.equal(b.submitTask(T), null, 'mesmo id em outro nó = replay de frota');
  assert.equal(b.ledger.stats.duplicates, 1);
  assert.equal(win.stats.rejected, 1);
  a.mineBatch(16, { timestamp: TS });
  assert.equal(win.mined.size, 1, 'mineração registra o id na janela');
  assert.equal(b.submitTask(T), null, 'replay pós-mineração: vitalício em toda a frota');
  assert.equal(b.ledger.mempool.length, 0, 'nada entrou na mempool de B');
});

test('O7 frota: FTOK pago uma única vez por tarefa (sem dupla remuneração)', () => {
  const win = new ReplayWindow();
  const fleet = [
    node('a', ONION_A, 10, 2, win),
    node('b', ONION_B, 10, 2, win),
    node('c', 'c'.repeat(56) + '.onion', 10, 2, win),
  ];
  const unique = [];
  for (let i = 0; i < 9; i++) {
    const t = { type: 'asset-index', payload: { lib: `lib-${i}` }, submitter: 'e2e', createdAt: 0 };
    const dest = fleet[i % 3];
    assert.ok(dest.submitTask(t), `tarefa ${i} aceita 1×`);
    unique.push(t);
    const other = fleet[(i + 1) % 3];
    assert.equal(other.submitTask(t), null, `replay de ${i} em outro nó rejeitado`);
  }
  assert.equal(win.stats.rejected, 9);
  for (const n of fleet) while (n.ledger.mempool.length) n.mineBatch(16, { timestamp: TS });
  const occ = new Map();
  let ftok = 0;
  for (const n of fleet) {
    for (const bl of n.ledger.chain.slice(1)) {
      ftok += bl.reward;
      for (const t of bl.tasks) occ.set(t.id, (occ.get(t.id) ?? 0) + 1);
    }
  }
  assert.equal([...occ.values()].every((v) => v === 1), true, 'nenhuma tarefa minerada 2× na frota');
  assert.equal(occ.size, 9, '9 tarefas únicas → 9 ids minerados');
  assert.equal(ftok, 9, 'FTOK total da frota = tarefas únicas (não 18)');
});

test('O7 frota: zero falso positivo — tarefas distintas aceitas em nós distintos', () => {
  const win = new ReplayWindow();
  const a = node('a', ONION_A, 5, 2, win);
  const b = node('b', ONION_B, 5, 2, win);
  const accepted = [];
  for (let i = 0; i < 6; i++) {
    const t = { type: 'render', payload: { scene: `s-${i}` }, submitter: 'fp', createdAt: 0 };
    const dest = i % 2 === 0 ? a : b;
    const r = dest.submitTask(t);
    assert.ok(r, `tarefa distinta ${i} deve ser aceita`);
    accepted.push(r.id);
  }
  assert.equal(new Set(accepted).size, 6, 'ids distintos — dedupe não colide');
  assert.equal(win.stats.rejected, 0);
});

test('O7 contrato: ledger sem janela ≡ pós-O1 (comportamento byte-idêntico)', () => {
  const l1 = new ForgeLedger({ difficulty: 3 });
  const l2 = new ForgeLedger({ difficulty: 3 });
  for (let i = 0; i < 4; i++) {
    const t = { type: 'render', payload: { scene: `eq-${i}` }, submitter: 'o7', createdAt: 0 };
    assert.ok(l1.submitTask(t));
    assert.ok(l2.submitTask(t, { window: null }), 'window=null é a rota default');
  }
  const b1 = l1.mineBlock('n', 16, { timestamp: TS });
  const b2 = l2.mineBlock('n', 16, { timestamp: TS, window: null });
  assert.equal(b1.hash, b2.hash, 'mesmo hash sem e com window=null explícito');
  assert.equal(b1.nonce, b2.nonce);
  // dedupe O1 intocado
  const t = { type: 'render', payload: { scene: 'dup' }, submitter: 'o7', createdAt: 0 };
  l1.submitTask(t); l1.submitTask({ ...t }); l1.submitTask({ ...t });
  assert.equal(l1.mempool.length, 1);
  assert.equal(l1.stats.duplicates, 2);
  l1.mineBlock('n', 16, { timestamp: TS });
  l1.submitTask(t);
  assert.equal(l1.mempool.length, 0, 'replay pós-mineração segue rejeitado (O1)');
});

test('O7: mineBatch com timestamp fixado é re-executável (determinismo)', () => {
  const mkFleet = () => {
    const w = new ReplayWindow();
    const n = node('n', ONION_A, 4, 4, w);
    for (let i = 0; i < 3; i++) {
      n.submitTask({ type: 'render', payload: { scene: `r-${i}` }, submitter: 'det', createdAt: 0 });
    }
    return n;
  };
  const n1 = mkFleet();
  const n2 = mkFleet();
  const b1 = n1.mineBatch(16, { timestamp: TS });
  const b2 = n2.mineBatch(16, { timestamp: TS });
  assert.equal(b1.hash, b2.hash, 'mesma frota lógica → mesmo bloco');
  assert.equal(b1.nonce, b2.nonce);
});

test('O7: syncFrom registra trabalho estrangeiro e poda mempool (dupla mempool adversária)', () => {
  const win = new ReplayWindow();
  const a = node('a', ONION_A, 10, 2, win);
  const b = node('b', ONION_B, 10, 2, win);
  const T = { type: 'asset-index', payload: { lib: 'dup' }, submitter: 'adv', createdAt: 0 };
  // caso adversário: a MESMA tarefa em duas mempools (simula janela adotada
  // em frota já em execução) — entra por submit direto no ledger
  const idT = a.ledger.submitTask(T).id;
  b.ledger.submitTask(T);
  assert.equal(a.ledger.mempool.length, 1);
  assert.equal(b.ledger.mempool.length, 1);
  // B minera PRIMEIRO com a janela desligada (trabalho pré-janela, bypass do
  // mineBatch do nó) — o id nunca passou pela janela
  b.ledger.mineBlock(b.id, 16, { timestamp: TS });
  assert.equal(win.mined.has(idT), false, 'janela não viu trabalho minerado sem ela');
  a.addPeer(b); b.addPeer(a);
  assert.equal(a.syncFrom(b), true, 'A adota a cadeia mais longa válida de B');
  assert.equal(win.stats.foreign, 1, 'trabalho do par registrado como estrangeiro na adoção');
  assert.equal(win.mined.has(idT), true);
  assert.equal(a.ledger.mempool.length, 0, 'mempool de A podada do que a frota já pagou');
  a.mineBatch(16, { timestamp: TS + 1 }); // mempool vazia → bloco vazio, T não re-minera
  const occ = a.ledger.chain.reduce((s, bl) => s + bl.tasks.filter((t) => t.id === idT).length, 0);
  assert.equal(occ, 1, 'exatamente 1 ocorrência do id na cadeia adotada');
  assert.equal(a.submitTask(T), null, 'reenvio em A bloqueado pela janela');
  assert.equal(b.submitTask(T), null, 'reenvio em B bloqueado (minedIds local)');
});

test('O7 pool: trio de fullnodes do aporte compartilha a janela global', () => {
  const win = new ReplayWindow();
  const trio = spinFullnodes({ difficulty: 2, replayWindow: win });
  assert.equal(trio.length, 3);
  for (const n of trio) assert.equal(n.replay, win, 'mesma janela por referência');
  const t = { type: 'asset-index', payload: { lib: 'idx-lib-x' }, submitter: 'pool-o7', createdAt: 0 };
  assert.ok(trio[0].submitTask(t), 'aceito no fullnode-01');
  assert.equal(trio[1].submitTask(t), null, 'replay no fullnode-02 rejeitado');
  assert.equal(trio[2].submitTask(t), null, 'replay no fullnode-03 rejeitado');
  assert.equal(win.stats.rejected, 2);
  for (const n of trio) while (n.ledger.mempool.length) n.mineBatch(16, { timestamp: TS });
  trio[1].syncFrom(trio[0]);
  trio[2].syncFrom(trio[1]);
  assert.equal(trio.every((n) => n.ledger.validate()), true, 'cadeias válidas com a janela ativa');
  const occ = trio[2].ledger.chain.reduce((s, bl) => s + bl.tasks.filter((x) => x.id === trio[0].ledger.chain[1].tasks[0]?.id).length, 0);
  assert.equal(occ <= 1, true, 'id minerado aparece no máximo 1× na cadeia adotada');
  // default sem janela: comportamento herdado
  const plain = spinFullnodes({ difficulty: 2 });
  for (const n of plain) assert.equal(n.replay, null);
});
