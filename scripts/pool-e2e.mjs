#!/usr/bin/env node
// Loop perpétuo · pool do núcleo de processamento nativo — gate executável E2E
//
// Mesmo espírito de scripts/studio-validate.mjs e scripts/investment-validate.mjs:
// sequência fixa de gates, exit 0 = verdes / 1 = qualquer vermelho, artefato de
// prova versionado (.forge/pool.json). Zero deps, zero rede, zero vendor.
//
// Gates:
//   1. pool_materialization — frota pós-aporte materializada: 17 nós (8+9), 142 slots-flop
//   2. fullnode_trio        — 3 fullnodes ForgeNet com onion v3 válido + pareamento sem self-peer
//   3. pow_mining           — blocos minerados com PoW SHA-256 (difficulty 4) e cadeia válida
//   4. chain_sync           — sincronização da cadeia mais longa: alturas convergem, tip único
//   5. weighted_schedule    — carga 77/77 alocada 1× com cota proporcional aos flops
//   6. shard_invariant      — x122 shards: nada perdido, nada duplicado, desvio ≤ 1
//   7. acceleration         — capacityIndex 64→2414 (×37.719), lanes 8→17, makespan pós < pré
//   8. proof_artifact       — .forge/pool.json gravado com o resumo estrutural

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runPoolE2E, buildTasks, materializePool, spinFullnodes, onionFor, POOL_FULLNODE_IDS } from '../src/agentic/pool.mjs';
import { isValidOnion } from '../src/forgenet/lora-tor.mjs';
import { ForgeFullNode } from '../src/forgenet/node.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const ARTIFACT = join(ROOT, '.forge', 'pool.json');

const gates = [];
const gate = (name, fn) => {
  try {
    gates.push({ name, ok: true, detail: fn() });
  } catch (err) {
    gates.push({ name, ok: false, detail: String(err.message ?? err) });
  }
};

// carga real: índice das 77 libs do registro (mesma fonte do fabric-rebalance)
const libraries = JSON.parse(readFileSync(join(ROOT, 'data', 'libraries.json'), 'utf8'));
const libList = Array.isArray(libraries) ? libraries : libraries.libraries ?? [];
const tasks = buildTasks(libList.map((l, i) => l.id ?? String(i)));

const state = runPoolE2E({ tasks, difficulty: 4, mineQuotas: [40, 16, 8] });

// ── Gate 1: materialização do pool ───────────────────────────────────────────
gate('pool_materialization', () => {
  const p = materializePool();
  if (state.pool.nodes !== 17) throw new Error(`nós ${state.pool.nodes} ≠ 17`);
  if (state.pool.totalFlops !== 142) throw new Error(`slots-flop ${state.pool.totalFlops} ≠ 142`);
  const areas = Object.keys(p.byArea);
  for (const expected of ['baseline', 'gpu-forging', 'fullnodes', 'lora-tor']) {
    if (!areas.includes(expected)) throw new Error(`área ausente no pool: ${expected}`);
  }
  return `17 nós (8 fabric + 9 aporte) · 142 slots-flop · áreas: ${areas.map((a) => `${a} ${p.byArea[a].nodes}n/${p.byArea[a].flops}f`).join(' · ')}`;
});

// ── Gate 2: trio de fullnodes (onion v3 + sem self-peer) ─────────────────────
gate('fullnode_trio', () => {
  const trio = spinFullnodes({ difficulty: 2 });
  for (const n of trio) {
    if (!isValidOnion(n.onion)) throw new Error(`onion v3 inválido: ${n.id}`);
    if (n.peers.size !== 2) throw new Error(`${n.id} deveria ter 2 pares, tem ${n.peers.size}`);
  }
  let rejected = false;
  try { trio[0].addPeer(trio[0]); } catch { rejected = true; }
  if (!rejected) throw new Error('self-peer não foi rejeitado pelo fullnode');
  return `onion v3 válidos (${POOL_FULLNODE_IDS.map((id) => `${id} → ${onionFor(id).slice(0, 12)}…`).join(', ')}) · 2 pares cada · self-peer rejeitado`;
});

// ── Gate 3: mineração PoW real (proof-of-useful-work) ────────────────────────
gate('pow_mining', () => {
  const f = state.fullnodes;
  if (!f.valid) throw new Error('cadeia inválida após a mineração');
  const mined = f.blocksMined.reduce((s, b) => s + b, 0);
  if (mined < 5) throw new Error(`esperados ≥ 5 blocos no trio, minerados ${mined}`);
  const ftok = f.ftokAfterSync[0];
  if (ftok !== 40) throw new Error(`fullnode-01 deveria creditar 40 FTOK (40 tarefas × 1), tem ${ftok}`);
  return `blocos minerados: ${f.blocksMined.join(' + ')} = ${mined} (PoW difficulty 4) · cadeias válidas · FTOK do minerador da cadeia vencedora: ${ftok}`;
});

// ── Gate 4: sincronização da cadeia mais longa ───────────────────────────────
gate('chain_sync', () => {
  const f = state.fullnodes;
  if (!f.adoptedB || !f.adoptedC) throw new Error(`adoção falhou (B=${f.adoptedB}, C=${f.adoptedC})`);
  if (!f.converged) throw new Error('trio não convergiu (altura/tip divergentes)');
  if (!f.heightsAfterSync.every((h) => h === f.heightsAfterSync[0])) throw new Error(`alturas divergentes: ${f.heightsAfterSync.join(', ')}`);
  return `alturas ${f.heightsBeforeSync.join('/')} → ${f.heightsAfterSync.join('/')} (cadeia mais longa venceu) · tip único ${f.tipHash.slice(0, 16)}… · reorg honesto: órfãos de B/C descartados`;
});

// ── Gate 5: escalonamento ponderado nas lanes do pool ────────────────────────
gate('weighted_schedule', () => {
  const s = state.schedule;
  const total = s.plan.reduce((a, p) => a + p.tasks, 0);
  if (total !== s.tasks) throw new Error(`alocadas ${total} ≠ ${s.tasks} tarefas`);
  const heavy = s.plan.find((p) => p.node === 'gpu-forja-01');
  const light = s.plan.find((p) => p.node === 'baseline-01');
  if (!heavy || !light) throw new Error('nós de referência ausentes no plano');
  if (heavy.tasks <= light.tasks) throw new Error(`cota não é ponderada: forja ${heavy.tasks} ≤ base ${light.tasks}`);
  return `${total}/${s.tasks} tarefas em ${s.lanes} lanes · cota ponderada: gpu-forja-01 (24f) = ${heavy.tasks} vs baseline-01 (1f) = ${light.tasks}`;
});

// ── Gate 6: invariante do fatiamento x122 ────────────────────────────────────
gate('shard_invariant', () => {
  const sh = state.shards;
  if (sh.count !== 122) throw new Error(`shards ${sh.count} ≠ 122`);
  if (sh.lossOrDuplicate !== 0) throw new Error(`perda/duplicata no fatiamento: ${sh.lossOrDuplicate}`);
  if (sh.deviation > 1) throw new Error(`desvio entre shards ${sh.deviation} > 1`);
  return `122 shards · desvio ${sh.deviation} ≤ 1 · nenhuma tarefa perdida ou duplicada em ${state.schedule.tasks}`;
});

// ── Gate 7: aceleração FULLNODE (declarada + medida) ─────────────────────────
gate('acceleration', () => {
  const a = state.acceleration;
  if (a.before.capacityIndex !== 64 || a.after.capacityIndex !== 2414) throw new Error(`capacityIndex ${a.before.capacityIndex}→${a.after.capacityIndex} ≠ 64→2414`);
  if (a.growthFactor !== 37.719) throw new Error(`growth ${a.growthFactor} ≠ ×37.719`);
  if (a.before.lanes !== 8 || a.after.lanes !== 17) throw new Error(`lanes ${a.before.lanes}→${a.after.lanes} ≠ 8→17`);
  if (a.makespanAfterMs >= a.makespanBeforeMs) throw new Error(`makespan pós (${a.makespanAfterMs}ms) deveria ser < pré (${a.makespanBeforeMs}ms)`);
  if (!(a.measuredSpeedup > 1)) throw new Error('speedup medido deveria ser > 1');
  return `capacityIndex 64→2414 (×37.719) · lanes 8→17 · makespan ${a.makespanBeforeMs}→${a.makespanAfterMs} ms (speedup medido ×${a.measuredSpeedup}) · teto x122 intacto (saturated=false)`;
});

// ── Gate 8: artefato de prova ────────────────────────────────────────────────
gate('proof_artifact', () => {
  const doc = { schema_version: 1, ...state, at: new Date().toISOString() };
  mkdirSync(dirname(ARTIFACT), { recursive: true });
  writeFileSync(ARTIFACT, `${JSON.stringify(doc, null, 2)}\n`);
  const back = JSON.parse(readFileSync(ARTIFACT, 'utf8'));
  if (back.pool.nodes !== 17 || back.shards.count !== 122 || !back.fullnodes.converged) {
    throw new Error('artefato gravado diverge do estado do pool');
  }
  return `.forge/pool.json gravado e conferido (17 nós · 122 shards · fullnodes convergidos)`;
});

// ── Veredicto ────────────────────────────────────────────────────────────────
const ok = gates.every((g) => g.ok);
for (const g of gates) console.log(`${g.ok ? '✓' : '✗'} ${g.name} — ${g.detail}`);
console.log(ok
  ? `\nPOOL GREEN → ${ARTIFACT.replace(ROOT + '/', '')} — pool do núcleo nativo executado end-to-end (${gates.filter((g) => g.ok).length}/${gates.length} gates)`
  : `\nFALHA: gate vermelho — ver ${ARTIFACT.replace(ROOT + '/', '')}`);
process.exit(ok ? 0 : 1);
