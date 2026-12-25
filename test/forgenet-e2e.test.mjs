// Testes do E2E consolidado da ForgeNet — roda com: node --test test/forgenet-e2e.test.mjs
// Cadeia nativa completa numa passada: ledger PoW → tamper → fullnodes →
// scheduler → x122 → 9Router → sync LoRA → código fonte AI↔AI.
// Também ancora os PARÂMETROS NATIVOS SISTÊMICOS nas constantes vivas do código
// (âncora anti-alucinação da documentação).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runForgeNetE2E, structuralProjection, SYSTEMIC_PARAMS, defaultTasks } from '../src/forgenet/e2e.mjs';
import { FTOK_PER_TASK, DEFAULT_DIFFICULTY, BLOCK_MAX_TASKS } from '../src/forgenet/ledger.mjs';
import { CIRCUIT_HOPS } from '../src/forgenet/lora-tor.mjs';
import { ROUTER_LANES, AI2AI_ALG, ROUTER_SEED, AI2AI_KDF_SALT, AI2AI_KEY_BYTES, AI2AI_IV_BYTES } from '../src/forgenet/router.mjs';
import { WORKFLOW_SCALE } from '../src/agentic/compute.mjs';

// carga sintética determinística (77 itens, mesmo formato do gate TICK 9)
const TASKS = defaultTasks(Array.from({ length: 77 }, (_, i) => `lib-${String(i).padStart(2, '0')}`));

// CI proporcional (auditoria 2026-12-25): antes cada teste reexecutava a
// cadeia completa em difficulty 4 — 12 execuções, ~98% dos 160 s da suíte,
// tempo não-determinístico por desenho do PoW. Agora:
//   - UMA execução compartilhada (memoizada) em difficulty 2 alimenta as
//     asserções estruturais (mesmos valores esperados: blocos, alturas,
//     FTOK, shards, lanes — nada disso depende da difficulty);
//   - a difficulty 4 de produção continua provada: constantes ancoradas
//     abaixo (SYSTEMIC_PARAMS/DEFAULT_DIFFICULTY = 4), 1 execução completa
//     difficulty 4 neste arquivo e o gate `npm run forgenet:e2e` no CI.
// Precedente no repo: test/pool.test.mjs já roda PoW em difficulty 2.
const shared = runForgeNetE2E({ tasks: TASKS, difficulty: 2 });

test('params nativos sistêmicos: valores ancorados nas constantes vivas do código', () => {
  // ledger
  assert.equal(SYSTEMIC_PARAMS.ledger.ftokPerTask, FTOK_PER_TASK);
  assert.equal(SYSTEMIC_PARAMS.ledger.ftokPerTask, 1);
  assert.equal(SYSTEMIC_PARAMS.ledger.difficulty, DEFAULT_DIFFICULTY);
  assert.equal(SYSTEMIC_PARAMS.ledger.difficulty, 4);
  assert.equal(SYSTEMIC_PARAMS.ledger.blockMaxTasks, BLOCK_MAX_TASKS);
  assert.equal(SYSTEMIC_PARAMS.ledger.blockMaxTasks, 16);
  assert.equal(SYSTEMIC_PARAMS.ledger.genesisPrevHash, '0'.repeat(64));
  assert.equal(SYSTEMIC_PARAMS.ledger.genesisExemptFromPoW, true);
  // scheduler / onion / router
  assert.equal(SYSTEMIC_PARAMS.scheduler.strategy, 'weighted');
  assert.equal(SYSTEMIC_PARAMS.onion.pattern, '^[a-z2-7]{56}\\.onion$');
  assert.equal(SYSTEMIC_PARAMS.onion.hopsPerCircuit, CIRCUIT_HOPS);
  assert.equal(SYSTEMIC_PARAMS.router.lanes, ROUTER_LANES);
  assert.equal(SYSTEMIC_PARAMS.router.lanes, 9);
  assert.equal(SYSTEMIC_PARAMS.router.hopsPerLane, 3);
  assert.equal(SYSTEMIC_PARAMS.router.seed, ROUTER_SEED);
  assert.equal(ROUTER_SEED, 'forge-9router-v1');
  // AI↔AI
  assert.equal(SYSTEMIC_PARAMS.ai2ai.alg, AI2AI_ALG);
  assert.equal(AI2AI_ALG, 'ECDH-x25519/AES-256-GCM');
  assert.equal(SYSTEMIC_PARAMS.ai2ai.kdfSalt, AI2AI_KDF_SALT);
  assert.equal(AI2AI_KDF_SALT, 'forge-ai2ai-v1');
  assert.equal(SYSTEMIC_PARAMS.ai2ai.sessionKeyBytes, AI2AI_KEY_BYTES);
  assert.equal(AI2AI_KEY_BYTES, 32);
  assert.equal(SYSTEMIC_PARAMS.ai2ai.ivBytes, AI2AI_IV_BYTES);
  assert.equal(AI2AI_IV_BYTES, 12);
  // LoRA / escala
  assert.equal(SYSTEMIC_PARAMS.lora.weightsHashHexChars, 64);
  assert.equal(SYSTEMIC_PARAMS.lora.rankAlphaMin, 1);
  assert.equal(SYSTEMIC_PARAMS.scale.workflowScale, WORKFLOW_SCALE);
  assert.equal(WORKFLOW_SCALE, 122);
  assert.equal(SYSTEMIC_PARAMS.scale.shardDeviationMax, 1);
  // objeto congelado (fonte única de verdade, imutável em runtime)
  assert.equal(Object.isFrozen(SYSTEMIC_PARAMS), true);
  assert.equal(Object.isFrozen(SYSTEMIC_PARAMS.ai2ai), true);
});

test('forgenet-e2e: cadeia nativa completa fica verde numa passada única', () => {
  const r = shared;
  assert.equal(r.ok, true);
  assert.deepEqual(r.checks, {
    ledgerPow: true,
    tamperRejected: true,
    fullnodeSync: true,
    weightedSchedule: true,
    shardInvariant: true,
    routerLanes: true,
    loraSync: true,
    ai2ai: true,
  });
  assert.equal(r.pool.nodes, 17);
  assert.equal(r.pool.totalFlops, 142);
});

test('forgenet-e2e: ledger PoW respeita teto de bloco e matemática do FTOK', () => {
  const r = shared;
  const l = r.ledger;
  assert.equal(l.tasks, 77);
  assert.equal(l.blocksMined, Math.ceil(77 / BLOCK_MAX_TASKS)); // 16 tarefas/bloco → 5 blocos
  assert.equal(l.height, l.blocksMined);
  assert.equal(l.ftok, 77 * FTOK_PER_TASK);
  assert.equal(l.blockCapRespected, true);
  assert.equal(l.rewardMathOk, true);
  assert.equal(l.valid, true);
});

test('forgenet-e2e: payload adulterado é rejeitado pela validação', () => {
  const r = shared;
  assert.equal(r.ledger.tamperRejected, true, 'ledger adulterado deve falhar em validate()');
});

test('forgenet-e2e: trio de fullnodes converge na cadeia mais longa válida', () => {
  const r = shared;
  const f = r.fullnodes;
  assert.deepEqual(f.heightsAfterSync, [3, 3, 3]); // quotas [40,16,8] → blocos 3/1/1 pré-sync
  assert.deepEqual(f.heightsBeforeSync, [3, 1, 1]);
  assert.equal(f.adoptedB, true);
  assert.equal(f.adoptedC, true);
  assert.equal(f.converged, true);
  assert.equal(f.valid, true);
  assert.equal(new Set([f.tipHash]).size, 1);
  // FTOK da cadeia vencedora: 40 tarefas × 1 FTOK no fullnode-01
  assert.deepEqual(f.ftokAfterSync, [40, 0, 0]);
});

test('forgenet-e2e: escalonamento ponderado aloca a carga 1× sem perda/duplicata', () => {
  const r = shared;
  const s = r.schedule;
  assert.equal(s.tasks, 77);
  assert.equal(s.lanes, 17);
  const total = s.plan.reduce((a, p) => a + p.tasks, 0);
  assert.equal(total, 77);
  assert.equal(new Set(s.plan.map((p) => p.node)).size, 17, '17 lanes distintas');
  assert.ok(s.heavyTasks > s.lightTasks, `cota ponderada: forja ${s.heavyTasks} deve superar baseline ${s.lightTasks}`);
  assert.equal(s.ok, true);
});

test('forgenet-e2e: fatiamento x122 com invariante exato', () => {
  const r = shared;
  assert.equal(r.shards.count, 122);
  assert.equal(r.shards.scale, 122);
  assert.equal(r.shards.deviation <= 1, true);
  assert.equal(r.shards.lossOrDuplicate, 0);
  assert.equal(r.shards.ok, true);
});

test('forgenet-e2e: 9Router com 9 lanes × 3 saltos e pickLane determinístico', () => {
  const r = shared;
  const ro = r.router;
  assert.equal(ro.lanes, 9);
  assert.equal(ro.hopsPerLane, 3);
  assert.equal(ro.seed, 'forge-9router-v1');
  assert.equal(ro.lanesValid, true);
  assert.equal(ro.lanePickOk, true);
  assert.ok(ro.lanesUsed.length <= ROUTER_LANES, 'sync nunca excede as 9 lanes');
});

test('forgenet-e2e: sync LoRA entrega os deltas byte a byte no destino', () => {
  const r = shared;
  const s = r.loraSync;
  assert.equal(s.adaptersCount, 3);
  assert.equal(s.allVerified, true);
  assert.equal(s.registryMatch, true);
  for (const a of s.adapters) {
    assert.equal(a.verified, true);
    assert.equal(a.byteIdentical, true);
    assert.equal(a.weightsHashMatched, true);
    assert.equal(a.hops, 3);
  }
});

test('forgenet-e2e: código fonte AI↔AI lacrado, decifrado byte a byte e tamper rejeitado', () => {
  const r = shared;
  const a = r.ai2ai;
  assert.equal(a.alg, 'ECDH-x25519/AES-256-GCM');
  assert.equal(a.byteIdentical, true);
  assert.equal(a.tamperRejected, true);
  assert.equal(a.ivHex.length, AI2AI_IV_BYTES * 2); // IV de 12 bytes (24 hex)
  assert.equal(a.ok, true);
  assert.ok(a.bytes > 0);
  assert.match(a.plainSha, /^[0-9a-f]{64}$/);
});

test('forgenet-e2e: determinismo estrutural — duas execuções, mesmo relatório', () => {
  const p1 = structuralProjection(shared);
  const p2 = structuralProjection(runForgeNetE2E({ tasks: TASKS, difficulty: 2 }));
  assert.deepEqual(p1, p2, 'campos voláteis (timestamps/chaves efêmeras) não podem entrar na projeção');
  assert.equal(p1.ok, true);
});

test('forgenet-e2e: carga vazia ou mineQuotas excessivas são rejeitadas', () => {
  assert.throws(() => runForgeNetE2E({ tasks: [] }), /tasks deve ser array não vazio/);
  assert.throws(() => runForgeNetE2E({ tasks: TASKS.slice(0, 10), mineQuotas: [40, 16, 8] }), /mineQuotas excedem a carga/);
});

test('forgenet-e2e: difficulty 4 de produção — execução completa verde (1×, não 12×)', () => {
  const r = runForgeNetE2E({ tasks: TASKS }); // default = DEFAULT_DIFFICULTY
  assert.equal(r.ledger.difficulty, 4);
  assert.equal(r.ok, true);
  assert.equal(r.ledger.valid, true);
  assert.equal(r.fullnodes.converged, true);
  // mesma estrutura da execução difficulty 2: só difficulty/custo mudam
  const proj4 = structuralProjection(r);
  const proj2 = structuralProjection(shared);
  assert.equal(proj4.ledger.difficulty, 4);
  assert.equal(proj2.ledger.difficulty, 2);
  delete proj4.ledger.difficulty;
  delete proj2.ledger.difficulty;
  assert.deepEqual(proj4, proj2);
});
