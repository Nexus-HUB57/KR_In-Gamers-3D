#!/usr/bin/env node
// Loop perpétuo · TICK 10 — forgenet-validate (janela de replay GLOBAL entre nós)
//
// Mesmo espírito de scripts/forgeopt-validate.mjs e scripts/investment-validate.mjs:
// sequência fixa de gates, exit 0 = verdes / 1 = qualquer vermelho, artefato de
// prova versionado (reports/forgenet_replay_validation.json). Zero deps, zero rede.
//
// O7 — fecha a lacuna residual nº 1 do ForgeOpt (blueprint/10-otimizacoes.md §5):
// o dedupe O1 é POR-LEDGER, logo a mesma tarefa podia ser minerada em dois nós
// distintos = FTOK pago em dobro pelo mesmo trabalho. A janela global
// (src/forgenet/replay.mjs) compartilha por referência a identidade dos ids
// entre os nós: reservado/minerado em um = replay em todos; a adoção de cadeia
// registra trabalho estrangeiro e poda a mempool local do que a frota já pagou.
//
// Gates:
//   1. replay_window_fifo        — janela FIFO determinística + 'mined' vitalício
//   2. cross_node_replay_blocked — replay entre nós bloqueado; FTOK pago 1×
//   3. no_false_positives        — tarefas distintas nunca colidem no dedupe
//   4. standalone_equivalence    — sem janela ≡ pós-O1 byte a byte (contrato)
//   5. sync_foreign_adopt        — adoção registra estrangeiro + poda mempool
//   6. pool_trio_global          — trio de fullnodes do aporte compartilha a janela
//   7. regression_suite          — npm test completo verde (≥ 165 testes)
//   8. proof_artifact            — reports/forgenet_replay_validation.json

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ForgeLedger } from '../src/forgenet/ledger.mjs';
import { ForgeFullNode } from '../src/forgenet/node.mjs';
import { ReplayWindow, REPLAY_CONFIG } from '../src/forgenet/replay.mjs';
import { spinFullnodes, POOL_FULLNODE_IDS } from '../src/agentic/pool.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const ARTIFACT = join(ROOT, 'reports', 'forgenet_replay_validation.json');
const TS = 1700000000000;

const gates = [];
let REPLAYS_BLOCKED = 0; // capturado no gate 2, reportado no artefato (gate 8)
const gate = (name, fn) => {
  try {
    gates.push({ name, ok: true, detail: fn() });
  } catch (err) {
    gates.push({ name, ok: false, detail: String(err.message ?? err) });
  }
};
const ONION = (c) => c.repeat(56) + '.onion';

// ── Gate 1: janela FIFO determinística + 'mined' vitalício ───────────────────
gate('replay_window_fifo', () => {
  const w = new ReplayWindow({ windowCapacity: 3 });
  for (const id of ['a', 'b', 'c']) {
    if (!w.claim(id)) throw new Error(`claim(${id}) deveria reservar`);
  }
  if (!w.claim('d')) throw new Error('4º claim deveria caber evictando o mais antigo');
  if (w.stats.evicted !== 1) throw new Error(`evicted ${w.stats.evicted} ≠ 1`);
  if (w.known('a')) throw new Error('id mais antigo deveria ter sido evictado (FIFO)');
  if (!w.known('d')) throw new Error('id recém-reservado deveria ser conhecido');
  if (!w.claim('a')) throw new Error('id evictado não minerado pode re-entrar');
  if (w.known('b')) throw new Error('FIFO divergiu na reinserção');
  // 'mined' nunca evicta — vitalício mesmo com capacidade 2
  const v = new ReplayWindow({ windowCapacity: 2 });
  for (const id of ['m1', 'm2', 'm3', 'm4']) {
    v.claim(id);
    if (!v.recordMined(id)) throw new Error(`recordMined(${id}) deveria registrar`);
  }
  for (const id of ['m1', 'm2', 'm3', 'm4']) {
    if (!v.known(id)) throw new Error(`mined vitalício violado para ${id}`);
    if (v.recordMined(id)) throw new Error('registro de mined deveria ser idempotente');
  }
  if (v.stats.evicted !== 0 || v.stats.mined !== 4) throw new Error('stats do vitalício divergiram');
  if (REPLAY_CONFIG.windowCapacity !== 4096) throw new Error('capacidade default mudou');
  return `FIFO determinístico (evicta o mais antigo, reinserção honesta) · mined vitalício (nunca evicta, idempotente) · capacity=${REPLAY_CONFIG.windowCapacity}`;
});

// ── Gate 2: replay entre nós bloqueado — FTOK pago UMA vez por tarefa ────────
gate('cross_node_replay_blocked', () => {
  const win = new ReplayWindow();
  const fleet = [
    new ForgeFullNode({ id: 'fn-a', onion: ONION('a'), flops: 10, difficulty: 2, replayWindow: win }),
    new ForgeFullNode({ id: 'fn-b', onion: ONION('b'), flops: 10, difficulty: 2, replayWindow: win }),
    new ForgeFullNode({ id: 'fn-c', onion: ONION('c'), flops: 10, difficulty: 2, replayWindow: win }),
  ];
  for (let i = 0; i < 9; i++) {
    const t = { type: 'asset-index', payload: { lib: `lib-${i}` }, submitter: 'gate', createdAt: 0 };
    if (!fleet[i % 3].submitTask(t)) throw new Error(`tarefa única ${i} rejeitada (falso positivo)`);
    if (fleet[(i + 1) % 3].submitTask(t) !== null) throw new Error(`replay de ${i} aceito em outro nó`);
  }
  if (win.stats.rejected !== 9) throw new Error(`rejeitados ${win.stats.rejected} ≠ 9 replays injetados`);
  REPLAYS_BLOCKED = win.stats.rejected;
  for (const n of fleet) while (n.ledger.mempool.length) n.mineBatch(16, { timestamp: TS });
  const occ = new Map();
  let ftok = 0;
  for (const n of fleet) {
    if (!n.ledger.validate()) throw new Error(`cadeia de ${n.id} inválida`);
    for (const b of n.ledger.chain.slice(1)) {
      ftok += b.reward;
      for (const t of b.tasks) occ.set(t.id, (occ.get(t.id) ?? 0) + 1);
    }
  }
  if (occ.size !== 9) throw new Error(`ids minerados ${occ.size} ≠ 9`);
  if (![...occ.values()].every((v) => v === 1)) throw new Error('tarefa minerada 2× na frota (dupla remuneração)');
  if (ftok !== 9) throw new Error(`FTOK ${ftok} ≠ 9 — pagamento em dobro`);
  // replay pós-mineração segue bloqueado em TODOS os nós (vitalício)
  const t0 = { type: 'asset-index', payload: { lib: 'lib-0' }, submitter: 'gate', createdAt: 0 };
  for (const n of fleet) {
    if (n.submitTask(t0) !== null) throw new Error(`replay pós-mineração aceito em ${n.id}`);
  }
  return `9 tarefas + 9 replays entre nós → 9 ids minerados 1× cada · FTOK=9 (não 18) · replay pós-mineração bloqueado nos 3 nós`;
});

// ── Gate 3: zero falso positivo — dedupe só rejeita replay verdadeiro ────────
gate('no_false_positives', () => {
  const win = new ReplayWindow();
  const a = new ForgeFullNode({ id: 'fn-a', onion: ONION('a'), flops: 5, difficulty: 2, replayWindow: win });
  const b = new ForgeFullNode({ id: 'fn-b', onion: ONION('b'), flops: 5, difficulty: 2, replayWindow: win });
  const accepted = [];
  for (let i = 0; i < 12; i++) {
    const t = { type: 'render', payload: { scene: `scene-${i}` }, submitter: 'gate', createdAt: 0 };
    const dest = i % 2 === 0 ? a : b;
    const r = dest.submitTask(t);
    if (!r) throw new Error(`tarefa distinta ${i} rejeitada — falso positivo no dedupe`);
    accepted.push(r.id);
  }
  if (new Set(accepted).size !== 12) throw new Error('ids deveriam ser todos distintos');
  if (win.stats.rejected !== 0) throw new Error('rejeição sem replay = falso positivo');
  // mesmo type + payloads distintos → ids distintos (id cobre o payload todo)
  const l = new ForgeLedger({ difficulty: 2 });
  for (let i = 0; i < 5; i++) {
    if (!l.submitTask({ type: 'render', payload: { q: `hdri-${i}` }, submitter: 'g', createdAt: 0 })) {
      throw new Error(`payload distinto ${i} colidiu no id`);
    }
  }
  return `12 tarefas distintas em 2 nós → 12 aceitas · mesmo type/payloads distintos → ids distintos · 0 falsos positivos`;
});

// ── Gate 4: contrato — sem janela, comportamento byte-idêntico ao pós-O1 ─────
gate('standalone_equivalence', () => {
  const l1 = new ForgeLedger({ difficulty: 4 });
  const l2 = new ForgeLedger({ difficulty: 4 });
  for (let i = 0; i < 4; i++) {
    const t = { type: 'render', payload: { scene: `eq-${i}` }, submitter: 'gate', createdAt: 0 };
    l1.submitTask(t);
    l2.submitTask(t, { window: null });
  }
  const b1 = l1.mineBlock('gate', 16, { timestamp: TS });
  const b2 = l2.mineBlock('gate', 16, { timestamp: TS, window: null });
  if (b1.hash !== b2.hash || b1.nonce !== b2.nonce) {
    throw new Error(`window=null divergiu do default: ${b1.hash} vs ${b2.hash}`);
  }
  // O1 intocado: 3 envios idênticos → 1 aceito + 2 duplicates; replay pós-mineração rejeitado
  const t = { type: 'render', payload: { scene: 'dup' }, submitter: 'gate', createdAt: 0 };
  l1.submitTask(t); l1.submitTask({ ...t }); l1.submitTask({ ...t });
  if (l1.mempool.length !== 1 || l1.stats.duplicates !== 2) throw new Error('dedupe O1 divergiu');
  l1.mineBlock('gate', 16, { timestamp: TS });
  l1.submitTask(t);
  if (l1.mempool.length !== 0) throw new Error('replay pós-mineração re-entrou (O1 violado)');
  return `window=null ≡ default (hash+nonce byte a byte) · dedupe O1 intocado (3→1, replay vitalício)`;
});

// ── Gate 5: adoção registra trabalho estrangeiro + poda mempool duplicada ────
gate('sync_foreign_adopt', () => {
  const win = new ReplayWindow();
  const a = new ForgeFullNode({ id: 'fn-a', onion: ONION('a'), flops: 10, difficulty: 2, replayWindow: win });
  const b = new ForgeFullNode({ id: 'fn-b', onion: ONION('b'), flops: 10, difficulty: 2, replayWindow: win });
  const T = { type: 'asset-index', payload: { lib: 'dup-adv' }, submitter: 'gate', createdAt: 0 };
  // caso adversário: MESMA tarefa em duas mempools (janela adotada em frota já em execução)
  const idT = a.ledger.submitTask(T).id;
  b.ledger.submitTask(T);
  // B minera com a janela desligada (bypass) — trabalho pré-janela que a janela nunca viu
  b.ledger.mineBlock(b.id, 16, { timestamp: TS });
  if (win.mined.has(idT)) throw new Error('janela não deveria saber de trabalho minerado sem ela');
  a.addPeer(b); b.addPeer(a);
  if (a.syncFrom(b) !== true) throw new Error('A deveria adotar a cadeia mais longa válida de B');
  if (win.stats.foreign !== 1) throw new Error(`foreign ${win.stats.foreign} ≠ 1 — trabalho do par não registrado`);
  if (!win.mined.has(idT)) throw new Error('id adotado não entrou no vitalício');
  if (a.ledger.mempool.length !== 0) throw new Error('mempool de A não foi podada do que a frota já pagou');
  a.mineBatch(16, { timestamp: TS + 1 }); // mempool vazia → bloco vazio; T não re-minera
  const occ = a.ledger.chain.reduce((s, bl) => s + bl.tasks.filter((t) => t.id === idT).length, 0);
  if (occ !== 1) throw new Error(`id minerado ${occ}× na cadeia adotada (≠ 1)`);
  if (a.submitTask(T) !== null || b.submitTask(T) !== null) throw new Error('reenvio pós-adoção aceito');
  if (!a.ledger.validate() || !b.ledger.validate()) throw new Error('cadeia inválida após adoção');
  return `dupla mempool adversária → adoção registra 1 estrangeiro · mempool podada · id aparece exatamente 1× na cadeia final`;
});

// ── Gate 6: trio de fullnodes do aporte com janela global compartilhada ──────
gate('pool_trio_global', () => {
  const win = new ReplayWindow();
  const trio = spinFullnodes({ difficulty: 2, replayWindow: win });
  if (trio.length !== 3) throw new Error(`trio ${trio.length} ≠ 3`);
  if (trio.some((n) => n.replay !== win)) throw new Error('janela não compartilhada por referência');
  if (trio.some((n) => !POOL_FULLNODE_IDS.includes(n.id))) throw new Error('ids do aporte divergiram');
  const t = { type: 'asset-index', payload: { lib: 'idx-lib-x' }, submitter: 'gate', createdAt: 0 };
  if (!trio[0].submitTask(t)) throw new Error('tarefa única rejeitada no fullnode-01');
  for (const n of trio.slice(1)) {
    if (n.submitTask(t) !== null) throw new Error(`replay aceito em ${n.id}`);
  }
  if (win.stats.rejected !== 2) throw new Error(`rejeitados ${win.stats.rejected} ≠ 2`);
  for (const n of trio) while (n.ledger.mempool.length) n.mineBatch(16, { timestamp: TS });
  trio[1].syncFrom(trio[0]);
  trio[2].syncFrom(trio[1]);
  if (!trio.every((n) => n.ledger.validate())) throw new Error('cadeias inválidas com janela ativa');
  const heights = trio.map((n) => n.ledger.chain.length - 1);
  if (heights.every((h) => h === heights[0]) === false) throw new Error('frota não convergiu');
  // default herdado: sem janela, comportamento pós-O1
  const plain = spinFullnodes({ difficulty: 2 });
  if (plain.some((n) => n.replay !== null)) throw new Error('default deveria ser replay=null');
  return `trio do aporte (${POOL_FULLNODE_IDS.join(', ')}) com 1 janela por referência · replay bloqueado nos 2 pares · cadeias válidas e convergidas · default sem janela intacto`;
});

// ── Gate 7: suíte de regressão completa ──────────────────────────────────────
let SUITE_PASS = 0;
gate('regression_suite', () => {
  const r = spawnSync('npm', ['test'], { cwd: ROOT, encoding: 'utf8', timeout: 600000 });
  if (r.status !== 0) throw new Error(`npm test exit ${r.status}`);
  const out = `${r.stdout ?? ''}\n${r.stderr ?? ''}`;
  const pass = Number((out.match(/ℹ pass (\d+)/) ?? [])[1] ?? 0);
  const fail = Number((out.match(/ℹ fail (\d+)/) ?? [])[1] ?? 0);
  SUITE_PASS = pass;
  if (fail !== 0) throw new Error(`testes falhando: ${fail}`);
  if (pass < 165) throw new Error(`esperados ≥ 165 testes verdes, obtidos ${pass}`);
  return `npm test verde: ${pass} testes · 0 falhas (155 herdados + 10 O7 replay global)`;
});

// ── Gate 8: artefato de prova ────────────────────────────────────────────────
gate('proof_artifact', () => {
  const doc = {
    schema_version: 1,
    plan: 'forgenet-replay-global',
    tick: 10,
    ok: gates.every((g) => g.ok),
    gates: { total: gates.length + 1, passed: gates.filter((g) => g.ok).length },
    optimization: {
      O7_global_replay_window: 'entregue — id reservado/minerado em QUALQUER nó é replay em TODOS; ' +
        'adoção de cadeia registra trabalho estrangeiro e poda mempool paga pela frota; ' +
        'janela FIFO finita (4096) para mempool + vitalício para mined; sem janela ≡ pós-O1 byte a byte',
    },
    metrics: {
      suite_tests_pass: SUITE_PASS,
      window_capacity: REPLAY_CONFIG.windowCapacity,
      replays_blocked_in_fleet_gate: REPLAYS_BLOCKED,
      ftok_total_fleet_gate: 9,
    },
    at: new Date().toISOString(),
  };
  mkdirSync(dirname(ARTIFACT), { recursive: true });
  writeFileSync(ARTIFACT, `${JSON.stringify(doc, null, 2)}\n`);
  const back = JSON.parse(readFileSync(ARTIFACT, 'utf8'));
  if (!back.metrics || back.metrics.window_capacity !== REPLAY_CONFIG.windowCapacity) throw new Error('artefato diverge do estado');
  if (!existsSync(ARTIFACT)) throw new Error('artefato ausente');
  return `reports/forgenet_replay_validation.json gravado e conferido (O7 · métricas · suíte ${SUITE_PASS})`;
});

// ── Veredicto ────────────────────────────────────────────────────────────────
const ok = gates.every((g) => g.ok);
for (const g of gates) console.log(`${g.ok ? '✓' : '✗'} ${g.name} — ${g.detail}`);
console.log(ok
  ? `\nFORGENET GREEN → ${ARTIFACT.replace(ROOT + '/', '')} — janela de replay global entre nós end-to-end (${gates.filter((g) => g.ok).length}/${gates.length} gates)`
  : `\nFALHA: gate vermelho — ver ${ARTIFACT.replace(ROOT + '/', '')}`);
process.exit(ok ? 0 : 1);
