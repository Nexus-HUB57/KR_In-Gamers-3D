// ForgeNet · E2E consolidado — a cadeia nativa completa numa passada única
//
// Compõe TODAS as subcamadas de src/forgenet/ end to end, sem deps, sem rede,
// sem vendor:
//
//   1. Ledger PoW      — mempool → blocos SHA-256 (difficulty 4, ≤ 16 tarefas)
//                        com FTOK emitido só por trabalho útil validado
//   2. Tamper check    — payload adulterado rejeitado pela validação da cadeia
//   3. Fullnodes       — trio real (onion v3, mempool, PoW, pareamento, sync da
//                        cadeia mais longa VÁLIDA, reorg honesto)
//   4. Scheduler       — cota ponderada por flops nas lanes do pool, invariante 1×
//   5. Fatiamento x122 — round-robin determinístico, desvio ≤ 1, nada perdido
//   6. 9Router         — 9 lanes onion v3 de 3 saltos sobre os 17 nós do pool
//   7. Sync LoRA       — deltas atravessam as lanes, weightsHash byte a byte
//   8. AI↔AI           — código fonte lacrado (ECDH x25519 → HKDF-SHA256 →
//                        AES-256-GCM, IV determinístico) e tamper rejeitado
//
// SYSTEMIC_PARAMS expõe os parâmetros nativos sistêmicos LIDOS DAS CONSTANTES
// VIVAS do código (nunca cópias literais) — é a âncora anti-alucinação do
// README: se um parâmetro nativo mudar, este objeto muda junto e o gate
// `npm run forgenet:e2e` fica vermelho até a doc ser revalidada.
//
// Determinismo estrutural: duas execuções produzem o mesmo relatório
// estrutural (timestamps e chaves efêmeras ficam fora da projeção).

import { ForgeLedger, FTOK_PER_TASK, DEFAULT_DIFFICULTY, BLOCK_MAX_TASKS, sha256 } from './ledger.mjs';
import { schedule } from './scheduler.mjs';
import { LoraRegistry, ONION_V3_RE, CIRCUIT_HOPS, SESSION_ID_HEX } from './lora-tor.mjs';
import {
  buildNineRouter, pickLane, onionAddress, agentKeyPair, sharedSessionKey,
  sealSource, openSource, syncLoraThroughRouter,
  ROUTER_LANES, AI2AI_ALG, ROUTER_SEED, AI2AI_KDF_SALT, AI2AI_KEY_BYTES, AI2AI_IV_BYTES,
} from './router.mjs';
import { WORKFLOW_SCALE, shardWorkload } from '../agentic/compute.mjs';
import { materializePool, spinFullnodes, POOL_FULLNODE_IDS } from '../agentic/pool.mjs';

// ── Parâmetros nativos sistêmicos (fonte viva: constantes exportadas) ────────
export const SYSTEMIC_PARAMS = Object.freeze({
  ledger: Object.freeze({
    hash: 'sha256',
    difficulty: DEFAULT_DIFFICULTY,            // PoW: hash do bloco começa com '0'.repeat(4)
    blockMaxTasks: BLOCK_MAX_TASKS,            // mempool → bloco
    ftokPerTask: FTOK_PER_TASK,                // emissão só por trabalho útil em bloco validado
    genesisPrevHash: '0'.repeat(64),           // gênese: 64 zeros, isenta de PoW
    genesisExemptFromPoW: true,
  }),
  scheduler: Object.freeze({
    strategy: 'weighted',
    quotaFormula: 'max(1, round(flops/Σflops × tarefas))',
    leftovers: 'nó menos carregado',
    etaFormula: 'ceil(costFlops / flops × 1000) ms',
  }),
  onion: Object.freeze({
    version: 3,
    pattern: ONION_V3_RE.source,               // ^[a-z2-7]{56}\.onion$
    hopsPerCircuit: CIRCUIT_HOPS,
    sessionIdHex: SESSION_ID_HEX,
  }),
  router: Object.freeze({
    lanes: ROUTER_LANES,
    hopsPerLane: CIRCUIT_HOPS,
    seed: ROUTER_SEED,
    lanePick: 'sha256("pick:"+chave)[0:8hex] mod lanes',
  }),
  ai2ai: Object.freeze({
    alg: AI2AI_ALG,
    kdf: 'HKDF-SHA256',
    kdfSalt: AI2AI_KDF_SALT,
    sessionKeyBytes: AI2AI_KEY_BYTES,
    ivBytes: AI2AI_IV_BYTES,
    ivPolicy: 'sha256(sessionId|lane|plainSha)[0:24hex] — determinístico',
    integrity: 'tag GCM + sha256(plaintext) + weightsHash',
  }),
  lora: Object.freeze({
    adapterId: 'sha256(baseModel|rank|alpha|weightsHash)[0:24hex]',
    weightsHashHexChars: 64,
    rankAlphaMin: 1,
  }),
  scale: Object.freeze({
    workflowScale: WORKFLOW_SCALE,             // x122 shards
    shardDeviationMax: 1,
  }),
});

// ── Carga padrão do gate: índice das 77 libs (mesma fonte do fabric-rebalance) ──
export function defaultTasks(ids) {
  return ids.map((id, i) => ({ id: `idx-${id}`, type: 'asset-index', costFlops: 800 + (i % 7) * 120 }));
}

// ── Execução end-to-end da cadeia ForgeNet completa ──────────────────────────
export function runForgeNetE2E({ tasks, difficulty = DEFAULT_DIFFICULTY, mineQuotas = [40, 16, 8], loraAdapterNames = ['battle-royale-prop', 'hummer-vehicle', 'cigkv-texture'] } = {}) {
  if (!Array.isArray(tasks) || tasks.length === 0) throw new TypeError('tasks deve ser array não vazio');
  if (mineQuotas.reduce((s, q) => s + q, 0) > tasks.length) throw new RangeError('mineQuotas excedem a carga');

  const pool = materializePool();
  const tasksById = Object.fromEntries(tasks.map((t) => [t.id, t]));

  // 1) Ledger PoW: mempool → blocos (teto de tarefas por bloco respeitado)
  const ledger = new ForgeLedger({ difficulty });
  for (const t of tasks) ledger.submitTask({ type: t.type ?? 'asset-index', payload: { lib: t.id }, submitter: 'forgenet-e2e' });
  const blocks = [];
  while (ledger.mempool.length > 0) blocks.push(ledger.mineBlock('forgenet-e2e'));
  const ledgerValid = ledger.validate();
  const blockCapRespected = blocks.every((b) => b.tasks.length <= BLOCK_MAX_TASKS);
  const rewardMathOk = blocks.every((b) => b.reward === b.tasks.length * FTOK_PER_TASK);

  // 2) Tamper check: payload adulterado derruba a validação (num ledger rascunho)
  const scratch = new ForgeLedger({ difficulty });
  scratch.submitTask({ type: 'lora-finetune', payload: { rank: 16 } });
  scratch.mineBlock('scratch');
  scratch.chain[1].tasks[0].payload.rank = 64; // adulteração deliberada
  const tamperRejected = scratch.validate() === false;

  // 3) Trio de fullnodes: PoW próprio → sync da cadeia mais longa válida
  const trio = spinFullnodes({ difficulty });
  const [fnA, fnB, fnC] = trio;
  const bounds = [mineQuotas[0], mineQuotas[0] + mineQuotas[1], mineQuotas[0] + mineQuotas[1] + mineQuotas[2]];
  const shares = [tasks.slice(0, bounds[0]), tasks.slice(bounds[0], bounds[1]), tasks.slice(bounds[1], bounds[2])];
  shares.forEach((share, i) => {
    for (const t of share) trio[i].submitTask({ type: t.type ?? 'asset-index', payload: { lib: t.id }, submitter: 'forgenet-e2e' });
  });
  for (const n of trio) while (n.ledger.mempool.length) n.mineBatch(BLOCK_MAX_TASKS);
  const heightsBeforeSync = trio.map((n) => n.ledger.chain.length - 1);
  const adoptedB = fnB.syncFrom(fnA);
  const adoptedC = fnC.syncFrom(fnB); // B já carrega a cadeia mais longa de A
  const heightsAfterSync = trio.map((n) => n.ledger.chain.length - 1);
  const tips = [...new Set(trio.map((n) => n.ledger.chain[n.ledger.chain.length - 1].hash))];
  const fullnodesValid = trio.every((n) => n.ledger.validate());
  const converged = heightsAfterSync.every((h) => h === heightsAfterSync[0]) && tips.length === 1 && fullnodesValid;

  // 4) Scheduler ponderado nas 17 lanes do pool (invariante 1×, sem perda/dup)
  const plan = schedule(tasks, pool.nodes);
  const allocated = plan.flatMap((p) => p.tasks);
  const scheduleOk = allocated.length === tasks.length
    && new Set(allocated).size === tasks.length
    && tasks.every((t) => tasksById[t.id] !== undefined);
  const heavy = plan.find((p) => p.node === 'gpu-forja-01');
  const light = plan.find((p) => p.node === 'baseline-01');
  const weightedOk = Boolean(heavy && light && heavy.tasks.length > light.tasks.length);

  // 5) Fatiamento x122 com invariante
  const shards = shardWorkload(tasks, WORKFLOW_SCALE);
  const flat = shards.flat();
  const shardUnique = new Set(flat.map((t) => t.id)).size;
  const shardSizes = shards.map((s) => s.length);
  const shardDeviation = Math.max(...shardSizes) - Math.min(...shardSizes);
  const shardOk = shards.length === WORKFLOW_SCALE
    && flat.length === tasks.length && shardUnique === tasks.length
    && shardDeviation <= 1;

  // 6) 9Router sobre os 17 nós do pool + pickLane determinístico
  const poolNodes = pool.nodes.map((n) => ({ id: n.id, onion: onionAddress(n.id) }));
  const router = buildNineRouter(poolNodes);
  const lanesValid = router.lanes.length === ROUTER_LANES
    && router.lanes.every((l) => l.hops.length === CIRCUIT_HOPS);
  const lanePickOk = pickLane(router, 'forgenet-e2e:stable').lane.id
    === pickLane(router, 'forgenet-e2e:stable').lane.id;

  // 7) Sync de deltas LoRA via lanes (weightsHash byte a byte)
  const sender = { id: 'orx-hyper3d', onion: onionAddress('gpu-forja-01'), keyPair: agentKeyPair(), registry: new LoraRegistry() };
  const receiver = { id: 'orx-miner', onion: onionAddress('fullnode-01'), keyPair: agentKeyPair(), registry: new LoraRegistry() };
  for (const name of loraAdapterNames) {
    sender.registry.register({
      baseModel: 'forge3d-base-3d',
      rank: 16,
      alpha: 32,
      weightsHash: sha256(`forge-lora-weights:${name}`),
      owner: sender.id,
    });
  }
  const loraSync = syncLoraThroughRouter({
    sourceRegistry: sender.registry,
    targetRegistry: receiver.registry,
    router,
    laneKey: 'forgenet-e2e',
    fromOnion: sender.onion,
    toOnion: receiver.onion,
    senderPriv: sender.keyPair.privateKey,
    receiverPub: receiver.keyPair.publicKey,
  });

  // 8) Código fonte AI↔AI lacrado: roundtrip byte a byte + tamper rejeitado
  const AI_SOURCE = [
    '// orx-hyper3d → orx-miner · delta sincronizado pelo 9Router (forgenet-e2e)',
    'export const nativeChain = {',
    `  difficulty: ${DEFAULT_DIFFICULTY},`,
    `  blockMaxTasks: ${BLOCK_MAX_TASKS},`,
    `  lanes: ${ROUTER_LANES},`,
    `  hopsPerLane: ${CIRCUIT_HOPS},`,
    `  workflowScale: ${WORKFLOW_SCALE},`,
    `  crypto: '${AI2AI_ALG}',`,
    "  doctrine: 'zero deps · zero rede · zero vendor',",
    '};',
  ].join('\n');
  const { lane: sourceLane } = pickLane(router, 'forgenet-e2e:source');
  const sessionKey = sharedSessionKey(sender.keyPair.privateKey, receiver.keyPair.publicKey, sourceLane.sessionId);
  const envelope = sealSource(AI_SOURCE, { keyHex: sessionKey, from: sender.onion, to: receiver.onion, lane: sourceLane.id, sessionId: sourceLane.sessionId });
  let openedCode = null;
  let aiTamperRejected = false;
  try {
    openedCode = openSource(envelope, sessionKey);
    try { openSource({ ...envelope, ct: `${envelope.ct.slice(0, -2)}00` }, sessionKey); } catch { aiTamperRejected = true; }
  } catch { /* roundtrip falhou — sinalizado abaixo */ }
  const ai2aiOk = openedCode === AI_SOURCE && aiTamperRejected
    && envelope.iv.length === AI2AI_IV_BYTES * 2;

  // ── Estado consolidado ──────────────────────────────────────────────────────
  const checks = {
    ledgerPow: ledgerValid && blockCapRespected && rewardMathOk,
    tamperRejected,
    fullnodeSync: converged,
    weightedSchedule: scheduleOk && weightedOk,
    shardInvariant: shardOk,
    routerLanes: lanesValid && lanePickOk,
    loraSync: loraSync.allVerified && receiver.registry.list().length === loraAdapterNames.length,
    ai2ai: ai2aiOk,
  };
  return {
    tick: 'forgenet-e2e',
    loop: 'perpetuo',
    params: SYSTEMIC_PARAMS,
    pool: {
      nodes: pool.nodes.length,
      baselineNodes: pool.baseline.length,
      addedNodes: pool.expansion.length,
      totalFlops: pool.totalFlops,
      byArea: pool.byArea,
    },
    ledger: {
      difficulty,
      tasks: tasks.length,
      blocksMined: blocks.length,
      height: ledger.chain.length - 1,
      blockCapRespected,
      rewardMathOk,
      valid: ledgerValid,
      tamperRejected,
      ftok: ledger.balance('forgenet-e2e'),
    },
    fullnodes: {
      ids: POOL_FULLNODE_IDS,
      heightsBeforeSync,
      heightsAfterSync,
      adoptedB,
      adoptedC,
      blocksMined: trio.map((n) => n.ledger.chain.filter((b) => b.miner === n.id).length),
      ftokAfterSync: trio.map((n) => n.ledger.balance(n.id)),
      valid: fullnodesValid,
      converged,
      tipHash: tips[0] ?? null,
    },
    schedule: {
      tasks: tasks.length,
      lanes: pool.nodes.length,
      plan: plan.map((p) => ({ node: p.node, tasks: p.tasks.length })),
      heavyTasks: heavy ? heavy.tasks.length : 0,
      lightTasks: light ? light.tasks.length : 0,
      ok: scheduleOk && weightedOk,
    },
    shards: {
      count: shards.length,
      deviation: shardDeviation,
      lossOrDuplicate: (tasks.length - flat.length) + (flat.length - shardUnique),
      scale: WORKFLOW_SCALE,
      ok: shardOk,
    },
    router: {
      lanes: router.lanes.length,
      hopsPerLane: router.hopsPerLane,
      seed: router.seed,
      lanesValid,
      lanePickOk,
      lanesUsed: loraSync.lanesUsed,
    },
    loraSync: {
      adapters: loraSync.adapters,
      adaptersCount: loraSync.adapters.length,
      allVerified: loraSync.allVerified,
      registryMatch: receiver.registry.list().length === loraAdapterNames.length,
      alg: loraSync.alg,
    },
    ai2ai: {
      alg: AI2AI_ALG,
      lane: envelope.lane,
      from: sender.id,
      to: receiver.id,
      bytes: envelope.bytes,
      plainSha: envelope.plainSha,
      ivHex: envelope.iv,
      byteIdentical: openedCode === AI_SOURCE,
      tamperRejected: aiTamperRejected,
      ok: ai2aiOk,
    },
    checks,
    ok: Object.values(checks).every(Boolean),
  };
}

// projeção estrutural: campos voláteis (timestamps, hashes de bloco, chaves
// efêmeras) ficam fora — duas execuções devem produzir exatamente este objeto
export function structuralProjection(report) {
  return {
    ok: report.ok,
    pool: { nodes: report.pool.nodes, totalFlops: report.pool.totalFlops },
    ledger: {
      difficulty: report.ledger.difficulty,
      tasks: report.ledger.tasks,
      blocksMined: report.ledger.blocksMined,
      blockCapRespected: report.ledger.blockCapRespected,
      rewardMathOk: report.ledger.rewardMathOk,
      valid: report.ledger.valid,
      tamperRejected: report.ledger.tamperRejected,
      ftok: report.ledger.ftok,
    },
    fullnodes: {
      heightsBeforeSync: report.fullnodes.heightsBeforeSync,
      heightsAfterSync: report.fullnodes.heightsAfterSync,
      adoptedB: report.fullnodes.adoptedB,
      adoptedC: report.fullnodes.adoptedC,
      blocksMined: report.fullnodes.blocksMined,
      ftokAfterSync: report.fullnodes.ftokAfterSync,
      converged: report.fullnodes.converged,
    },
    schedule: {
      tasks: report.schedule.tasks,
      lanes: report.schedule.lanes,
      plan: report.schedule.plan,
      heavyTasks: report.schedule.heavyTasks,
      lightTasks: report.schedule.lightTasks,
      ok: report.schedule.ok,
    },
    shards: report.shards,
    router: {
      lanes: report.router.lanes,
      hopsPerLane: report.router.hopsPerLane,
      seed: report.router.seed,
      lanesValid: report.router.lanesValid,
      lanePickOk: report.router.lanePickOk,
      lanesUsedCount: report.router.lanesUsed.length,
    },
    loraSync: {
      adaptersCount: report.loraSync.adaptersCount,
      allVerified: report.loraSync.allVerified,
      registryMatch: report.loraSync.registryMatch,
      alg: report.loraSync.alg,
    },
    ai2ai: {
      alg: report.ai2ai.alg,
      lane: report.ai2ai.lane,
      bytes: report.ai2ai.bytes,
      plainSha: report.ai2ai.plainSha,
      byteIdentical: report.ai2ai.byteIdentical,
      tamperRejected: report.ai2ai.tamperRejected,
      ok: report.ai2ai.ok,
    },
    checks: report.checks,
  };
}
