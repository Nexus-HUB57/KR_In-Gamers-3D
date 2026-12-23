#!/usr/bin/env node
// Loop perpétuo · TICK 9 — forgenet-e2e (cron do GitHub Actions a cada 6 h)
// Gate consolidado da ForgeNet: roda a cadeia nativa COMPLETA end to end numa
// passada única e ancora os PARÂMETROS NATIVOS SISTÊMICOS nas constantes vivas
// do código (src/forgenet/e2e.mjs → SYSTEMIC_PARAMS). Prova em
// .forge/forgenet-e2e.json, exit 0/1. Zero deps, zero rede, zero vendor.
//
// Gates:
//   1. params_sistemicos   — constantes nativas conferidas contra valores de referência
//   2. ledger_pow          — mempool → blocos PoW SHA-256 (difficulty 4, ≤ 16 tarefas), FTOK = trabalho útil
//   3. tamper_rejection    — payload adulterado derruba a validação da cadeia
//   4. fullnode_sync       — trio real converge na cadeia mais longa VÁLIDA (tip único, reorg honesto)
//   5. weighted_schedule   — carga 1× nas 17 lanes, cota ponderada por flops
//   6. shard_invariant     — x122 shards: nada perdido/duplicado, desvio ≤ 1
//   7. router_lanes        — 9 lanes × 3 saltos onion v3, pickLane determinístico
//   8. lora_ai2ai          — deltas LoRA byte a byte + código fonte AI↔AI (ECDH x25519/AES-256-GCM) + tamper rejeitado
//   9. proof_artifact      — .forge/forgenet-e2e.json gravado e conferido
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runForgeNetE2E, SYSTEMIC_PARAMS } from '../src/forgenet/e2e.mjs';
import { FTOK_PER_TASK, DEFAULT_DIFFICULTY, BLOCK_MAX_TASKS } from '../src/forgenet/ledger.mjs';
import { ROUTER_LANES, AI2AI_ALG, ROUTER_SEED, AI2AI_KDF_SALT, AI2AI_KEY_BYTES, AI2AI_IV_BYTES } from '../src/forgenet/router.mjs';
import { WORKFLOW_SCALE } from '../src/agentic/compute.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const ARTIFACT = join(ROOT, '.forge', 'forgenet-e2e.json');

const gates = [];
const gate = (name, fn) => {
  try {
    gates.push({ name, ok: true, detail: fn() });
  } catch (err) {
    gates.push({ name, ok: false, detail: String(err.message ?? err) });
  }
};

// carga real: índice das 77 libs do registro (mesma fonte do fabric-rebalance e pool-e2e)
const libraries = JSON.parse(readFileSync(join(ROOT, 'data', 'libraries.json'), 'utf8'));
const libList = Array.isArray(libraries) ? libraries : libraries.libraries ?? [];
const tasks = libList.map((l, i) => ({ id: `idx-${l.id ?? String(i)}`, type: 'asset-index', costFlops: 800 + (i % 7) * 120 }));

const state = runForgeNetE2E({ tasks });

// ── Gate 1: parâmetros nativos sistêmicos (âncora anti-alucinação) ───────────
gate('params_sistemicos', () => {
  const expected = {
    'ledger.ftokPerTask': [SYSTEMIC_PARAMS.ledger.ftokPerTask, 1],
    'ledger.difficulty': [SYSTEMIC_PARAMS.ledger.difficulty, 4],
    'ledger.blockMaxTasks': [SYSTEMIC_PARAMS.ledger.blockMaxTasks, 16],
    'router.lanes': [SYSTEMIC_PARAMS.router.lanes, 9],
    'router.hopsPerLane': [SYSTEMIC_PARAMS.router.hopsPerLane, 3],
    'router.seed': [SYSTEMIC_PARAMS.router.seed, 'forge-9router-v1'],
    'ai2ai.alg': [SYSTEMIC_PARAMS.ai2ai.alg, 'ECDH-x25519/AES-256-GCM'],
    'ai2ai.kdfSalt': [SYSTEMIC_PARAMS.ai2ai.kdfSalt, 'forge-ai2ai-v1'],
    'ai2ai.sessionKeyBytes': [SYSTEMIC_PARAMS.ai2ai.sessionKeyBytes, 32],
    'ai2ai.ivBytes': [SYSTEMIC_PARAMS.ai2ai.ivBytes, 12],
    'scale.workflowScale': [SYSTEMIC_PARAMS.scale.workflowScale, 122],
    'scale.shardDeviationMax': [SYSTEMIC_PARAMS.scale.shardDeviationMax, 1],
    'onion.pattern': [SYSTEMIC_PARAMS.onion.pattern, '^[a-z2-7]{56}\\.onion$'],
  };
  const divergent = Object.entries(expected).filter(([k, [got, want]]) => got !== want);
  if (divergent.length > 0) {
    throw new Error(`parâmetros nativos divergentes: ${divergent.map(([k, [got, want]]) => `${k}=${got}≠${want}`).join(', ')}`);
  }
  // constantes importadas são a MESMA fonte viva (nada de cópia literal)
  if (FTOK_PER_TASK !== 1 || DEFAULT_DIFFICULTY !== 4 || BLOCK_MAX_TASKS !== 16) throw new Error('constantes do ledger divergem dos valores de referência');
  if (ROUTER_LANES !== 9 || ROUTER_SEED !== 'forge-9router-v1' || AI2AI_KDF_SALT !== 'forge-ai2ai-v1') throw new Error('constantes do router divergem dos valores de referência');
  if (AI2AI_ALG !== 'ECDH-x25519/AES-256-GCM' || AI2AI_KEY_BYTES !== 32 || AI2AI_IV_BYTES !== 12) throw new Error('constantes AI↔AI divergem dos valores de referência');
  if (WORKFLOW_SCALE !== 122) throw new Error(`WORKFLOW_SCALE ${WORKFLOW_SCALE} ≠ 122`);
  return `13 parâmetros nativos sistêmicos conferidos contra as constantes vivas (FTOK 1 · difficulty 4 · bloco 16 · 9 lanes × 3 saltos · x122 · ${AI2AI_ALG} · HKDF ${AI2AI_KEY_BYTES}B · IV ${AI2AI_IV_BYTES}B)`;
});

// ── Gate 2: ledger PoW ────────────────────────────────────────────────────────
gate('ledger_pow', () => {
  const l = state.ledger;
  if (!l.valid) throw new Error('cadeia inválida');
  if (!l.blockCapRespected) throw new Error('teto de tarefas por bloco violado');
  if (!l.rewardMathOk) throw new Error('reward ≠ tasks × FTOK_PER_TASK em algum bloco');
  if (l.ftok !== l.tasks) throw new Error(`FTOK ${l.ftok} ≠ trabalho útil ${l.tasks}`);
  return `${l.blocksMined} blocos (difficulty ${l.difficulty}, ≤ ${BLOCK_MAX_TASKS} tarefas/bloco) · ${l.tasks} tarefas úteis · FTOK=${l.ftok} (1/tarefa) · altura ${l.height}`;
});

// ── Gate 3: rejeição de adulteração ──────────────────────────────────────────
gate('tamper_rejection', () => {
  if (!state.ledger.tamperRejected) throw new Error('payload adulterado NÃO derrubou a validação');
  return 'payload adulterado rejeitado: hash do bloco diverge → validate()=false (integridade por SHA-256 encadeado)';
});

// ── Gate 4: sync do trio de fullnodes ────────────────────────────────────────
gate('fullnode_sync', () => {
  const f = state.fullnodes;
  if (!f.converged) throw new Error(`trio não convergiu (alturas ${f.heightsAfterSync.join('/')})`);
  if (!f.adoptedB || !f.adoptedC) throw new Error(`adoção da cadeia mais longa falhou (B=${f.adoptedB}, C=${f.adoptedC})`);
  if (!f.valid) throw new Error('cadeia do trio inválida após o sync');
  return `alturas ${f.heightsBeforeSync.join('/')} → ${f.heightsAfterSync.join('/')} · tip único ${f.tipHash.slice(0, 16)}… · blocos ${f.blocksMined.join('+')} · FTOK pós-sync ${f.ftokAfterSync.join('/')} · reorg honesto`;
});

// ── Gate 5: escalonamento ponderado ──────────────────────────────────────────
gate('weighted_schedule', () => {
  const s = state.schedule;
  if (!s.ok) throw new Error('invariante do escalonamento violada (perda/duplicata ou cota não ponderada)');
  const total = s.plan.reduce((a, p) => a + p.tasks, 0);
  if (total !== s.tasks) throw new Error(`alocadas ${total} ≠ ${s.tasks} tarefas`);
  return `${total}/${s.tasks} tarefas em ${s.lanes} lanes · cota ponderada: gpu-forja-01 = ${s.heavyTasks} vs baseline-01 = ${s.lightTasks}`;
});

// ── Gate 6: invariante x122 ──────────────────────────────────────────────────
gate('shard_invariant', () => {
  const sh = state.shards;
  if (!sh.ok) throw new Error(`shards ${sh.count} ≠ ${WORKFLOW_SCALE} ou perda/duplicata`);
  return `${sh.count} shards · desvio ${sh.deviation} ≤ 1 · perda/duplicata ${sh.lossOrDuplicate}`;
});

// ── Gate 7: 9Router lanes ────────────────────────────────────────────────────
gate('router_lanes', () => {
  const r = state.router;
  if (!r.lanesValid) throw new Error(`lanes ${r.lanes} ≠ ${ROUTER_LANES} ou saltos ≠ ${SYSTEMIC_PARAMS.onion.hopsPerCircuit}`);
  if (!r.lanePickOk) throw new Error('pickLane não é determinístico');
  return `${r.lanes} lanes × ${r.hopsPerLane} saltos onion v3 sobre ${state.pool.nodes} nós · seed '${r.seed}' · pickLane determinístico · lanes usadas pela carga: ${r.lanesUsed.length}/${ROUTER_LANES}`;
});

// ── Gate 8: sync LoRA + código fonte AI↔AI ───────────────────────────────────
gate('lora_ai2ai', () => {
  const s = state.loraSync;
  const a = state.ai2ai;
  if (!s.allVerified) throw new Error('deltas LoRA não íntegros no destino');
  if (!s.registryMatch) throw new Error(`registro de destino com ${s.adaptersCount} adapters`);
  if (!a.byteIdentical) throw new Error('código fonte AI↔AI não é byte a byte');
  if (!a.tamperRejected) throw new Error('envelope adulterado não rejeitado pelo GCM');
  if (a.ivHex.length !== AI2AI_IV_BYTES * 2) throw new Error(`IV ${a.ivHex.length} hex ≠ ${AI2AI_IV_BYTES * 2}`);
  return `${s.adaptersCount} deltas LoRA (${s.lanesUsed?.length ?? state.router.lanesUsed.length} lanes) weightsHash byte a byte · ${a.alg} · ${a.bytes}B lacrados em ${a.lane} · IV ${AI2AI_IV_BYTES}B determinístico · tamper rejeitado`;
});

// ── Gate 9: artefato de prova ────────────────────────────────────────────────
gate('proof_artifact', () => {
  const doc = { schema_version: 1, ...state, at: new Date().toISOString() };
  mkdirSync(dirname(ARTIFACT), { recursive: true });
  writeFileSync(ARTIFACT, `${JSON.stringify(doc, null, 2)}\n`);
  const back = JSON.parse(readFileSync(ARTIFACT, 'utf8'));
  if (!back.ok || back.params.ledger.difficulty !== 4 || back.shards.count !== 122 || !back.fullnodes.converged) {
    throw new Error('artefato gravado diverge do estado E2E');
  }
  return `.forge/forgenet-e2e.json gravado e conferido (${state.pool.nodes} nós · ${state.ledger.blocksMined} blocos PoW · ${state.router.lanes} lanes · x122)`;
});

// ── Veredicto ────────────────────────────────────────────────────────────────
const ok = gates.every((g) => g.ok) && state.ok;
for (const g of gates) console.log(`${g.ok ? '✓' : '✗'} ${g.name} — ${g.detail}`);
console.log(ok
  ? `\nFORGENET E2E GREEN → ${ARTIFACT.replace(ROOT + '/', '')} — cadeia nativa completa end to end + parâmetros sistêmicos ancorados (${gates.filter((g) => g.ok).length}/${gates.length} gates)`
  : `\nFALHA: gate vermelho — ver ${ARTIFACT.replace(ROOT + '/', '')}`);
process.exit(ok ? 0 : 1);
