// Camada Agentic · Pool do Núcleo de Processamento Nativo (pós-aporte 1 BTC)
//
// O plano do aporte (src/bait/investment.mjs) declara a frota expandida —
// 8 nós base + 9 nós novos = 17 nós, 142 slots-flop. Este módulo MATERIALIZA
// o pool e executa o ciclo completo end-to-end, 100% nativo (zero deps, zero
// rede, zero vendor):
//
//   1. materializa a frota real (baseline + aporte, áreas mapeadas)
//   2. escalona a carga com cota ponderada por flops (scheduler do ForgeNet)
//   3. fatia em x122 shards e verifica o invariante (nada perdido/duplicado)
//   4. sobe 3 fullnodes ForgeNet REAIS (onion v3, mempool, PoW SHA-256,
//      pareamento sem self-peer, sincronização de cadeia mais longa válida)
//   5. mede a aceleração de forma honesta: perfil do aporte (capacityIndex
//      64→2414, ×37.719) + makespan projetado pré vs pós (custo flops/slot,
//      determinístico — sem sleep, sem relógio de parede volátil)
//
// O makespan é PROJETADO por estimateEta (ms por slot-flop) — projeção de
// capacidade, não simulação; duas execuções produzem o mesmo relatório
// estrutural. Timestamps voláteis ficam só no artefato de prova
// (.forge/pool.json), como nos demais ticks do loop.

import { BASELINE_NODES, expansionNodes, expansionProfile } from '../bait/investment.mjs';
import { computeProfile, shardWorkload, WORKFLOW_SCALE } from './compute.mjs';
import { schedule, estimateEta } from '../forgenet/scheduler.mjs';
import { ForgeFullNode } from '../forgenet/node.mjs';
import { isValidOnion } from '../forgenet/lora-tor.mjs';
import { sha256 } from '../forgenet/ledger.mjs';

// ── Endereços onion v3 determinísticos ───────────────────────────────────────
// 56 chars base32 (a-z2-7) + '.onion' — formato validado por isValidOnion.
// Derivados por sha256 do id (a rede Tor real é R3+ no roadmap; aqui o
// endereço é identificabilidade determinística, não transporte).

const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567';

export function onionFor(id) {
  const digest = sha256(`forge-pool:${id}`);
  let body = '';
  for (let i = 0; i < 56; i++) body += BASE32[parseInt(digest[i], 16) % BASE32.length];
  return `${body}.onion`;
}

// ── Pool materializado (contrato: 17 nós / 142 slots-flop) ───────────────────

export const POOL_BASELINE_IDS = BASELINE_NODES.map((n) => n.id); // baseline-01..08
export const POOL_EXPANSION_IDS = expansionNodes().map((n) => n.id);

export function materializePool() {
  const baseline = BASELINE_NODES.map((n) => ({ ...n, area: 'baseline', origin: 'fabric' }));
  const expansion = expansionNodes().map((n) => ({ ...n, origin: 'aporte-1btc' }));
  const nodes = [...baseline, ...expansion];
  const totalFlops = nodes.reduce((s, n) => s + Math.max(1, Number(n.flops) || 1), 0);
  if (nodes.length !== 17) throw new Error(`pool deve ter 17 nós, materializados ${nodes.length}`);
  if (totalFlops !== 142) throw new Error(`pool deve somar 142 slots-flop, somados ${totalFlops}`);
  const byArea = {};
  for (const n of nodes) {
    byArea[n.area] ??= { nodes: 0, flops: 0 };
    byArea[n.area].nodes += 1;
    byArea[n.area].flops += n.flops;
  }
  return { baseline, expansion, nodes, totalFlops, byArea };
}

// ── Fullnodes ForgeNet reais do pool (trio do aporte) ────────────────────────

export const POOL_FULLNODE_IDS = ['fullnode-01', 'fullnode-02', 'fullnode-03'];

export function spinFullnodes({ difficulty = 4, replayWindow = null } = {}) {
  const specs = expansionNodes().filter((n) => POOL_FULLNODE_IDS.includes(n.id));
  if (specs.length !== 3) throw new Error(`trio de fullnodes incompleto no aporte: ${specs.length}`);
  // O7: replayWindow compartilhado por referência entre os 3 nós — id pago por
  // um fullnode do pool não re-minera nos outros (default null = pós-O1 intacto)
  const trio = specs.map((s) => new ForgeFullNode({ id: s.id, onion: onionFor(s.id), flops: s.flops, difficulty, replayWindow }));
  for (const n of trio) {
    if (!isValidOnion(n.onion)) throw new Error(`onion inválido para ${n.id}`);
    for (const peer of trio) if (peer !== n) n.addPeer(peer); // self-peer é rejeitado pelo próprio fullnode
  }
  return trio;
}

// ── Carga end-to-end (determinística por ids; custo cresce com o índice) ─────

export function buildTasks(ids) {
  if (!Array.isArray(ids) || ids.length === 0) throw new TypeError('ids deve ser array não vazio');
  return ids.map((id, i) => ({
    id: `idx-${id}`,
    type: 'asset-index',
    costFlops: 800 + (i % 7) * 120,
  }));
}

// ── Execução end-to-end do pool ──────────────────────────────────────────────
// mineQuotas: tarefas que cada fullnode registra no ledger via PoW
// (proof-of-useful-work). A sobra executa nas lanes de forja sem registro.

export function runPoolE2E({ tasks, difficulty = 4, mineQuotas = [40, 16, 8] } = {}) {
  if (!Array.isArray(tasks) || tasks.length === 0) throw new TypeError('tasks deve ser array não vazio');
  if (mineQuotas.reduce((s, q) => s + q, 0) > tasks.length) throw new RangeError('mineQuotas excedem a carga');
  const pool = materializePool();
  const nodesById = Object.fromEntries(pool.nodes.map((n) => [n.id, n]));
  const tasksById = Object.fromEntries(tasks.map((t) => [t.id, t]));

  // 1) escalonamento ponderado nas 17 lanes do pool
  const plan = schedule(tasks, pool.nodes);
  const allocated = plan.flatMap((p) => p.tasks);
  if (allocated.length !== tasks.length || new Set(allocated).size !== tasks.length) {
    throw new Error('invariante do escalonamento violada (perda/duplicata)');
  }

  // 2) fatiamento x122 com invariante
  const shards = shardWorkload(tasks, WORKFLOW_SCALE);
  const flat = shards.flat();
  const shardUnique = new Set(flat.map((t) => t.id)).size;
  const shardLossOrDuplicate = (tasks.length - flat.length) + (flat.length - shardUnique);
  const shardSizes = shards.map((s) => s.length);
  const shardDeviation = Math.max(...shardSizes) - Math.min(...shardSizes);

  // 3) makespan projetado determinístico (pré = só nós base; pós = pool cheio)
  const makespan = (nodePlan, fleet) => Math.max(...nodePlan.map((p) => {
    const node = fleet.find((x) => x.id === p.node);
    return p.tasks.reduce((s, id) => s + estimateEta(tasksById[id], node), 0);
  }));
  const makespanAfter = makespan(plan, pool.nodes);
  const makespanBefore = makespan(schedule(tasks, pool.baseline), pool.baseline);
  const measuredSpeedup = Number((makespanBefore / makespanAfter).toFixed(3));

  // 4) fullnodes reais: mempool → PoW → cadeia mais longa válida
  const trio = spinFullnodes({ difficulty });
  const [fnA, fnB, fnC] = trio;
  const bounds = [mineQuotas[0], mineQuotas[0] + mineQuotas[1], mineQuotas[0] + mineQuotas[1] + mineQuotas[2]];
  const shares = [tasks.slice(0, bounds[0]), tasks.slice(bounds[0], bounds[1]), tasks.slice(bounds[1], bounds[2])];
  shares.forEach((share, i) => {
    for (const t of share) trio[i].submitTask({ type: t.type, payload: { lib: t.id }, submitter: 'pool-e2e' });
  });
  for (const n of trio) while (n.ledger.mempool.length) n.mineBatch(16);
  const heightsBeforeSync = trio.map((n) => n.ledger.chain.length - 1);
  const blocksMined = trio.map((n) => n.ledger.chain.filter((b) => b.miner === n.id).length); // contagem pré-sync (órfãos contam como trabalho feito)

  const adoptedB = fnB.syncFrom(fnA);
  const adoptedC = fnC.syncFrom(fnB); // B já carrega a cadeia mais longa de A
  const heights = trio.map((n) => n.ledger.chain.length - 1);
  const tips = [...new Set(trio.map((n) => n.ledger.chain[n.ledger.chain.length - 1].hash))];
  const allValid = trio.every((n) => n.ledger.validate());
  const converged = heights.every((h) => h === heights[0]) && tips.length === 1 && allValid;
  const ftokAfterSync = trio.map((n) => n.ledger.balance(n.id));

  // 5) perfil do aporte (aceleração FULLNODE declarada e medida)
  const profile = expansionProfile();

  return {
    tick: 'pool-e2e',
    loop: 'perpetuo',
    pool: {
      nodes: pool.nodes.length,
      baselineNodes: pool.baseline.length,
      addedNodes: pool.expansion.length,
      totalFlops: pool.totalFlops,
      byArea: pool.byArea,
    },
    schedule: {
      tasks: tasks.length,
      lanes: pool.nodes.length,
      plan: plan.map((p) => ({ node: p.node, flops: nodesById[p.node].flops, tasks: p.tasks.length })),
    },
    shards: {
      count: shards.length,
      deviation: shardDeviation,
      lossOrDuplicate: shardLossOrDuplicate,
      scale: WORKFLOW_SCALE,
    },
    fullnodes: {
      ids: POOL_FULLNODE_IDS,
      onionValid: true,
      heightsBeforeSync,
      heightsAfterSync: heights,
      adoptedB,
      adoptedC,
      blocksMined,
      ftokAfterSync,
      valid: allValid,
      converged,
      tipHash: tips[0] ?? null,
      reorgNote: 'adoção da cadeia mais longa descarta blocos órfãos de B/C (comportamento honesto estilo Bitcoin)',
    },
    acceleration: {
      before: profile.before,
      after: profile.after,
      growthFactor: profile.growthFactor,
      capacityIndexGain: profile.capacityIndexGain,
      saturated: profile.saturated,
      makespanBeforeMs: makespanBefore,
      makespanAfterMs: makespanAfter,
      measuredSpeedup,
      note: 'speedup nominal = lanes (8→17); speedup medido = makespan ponderado pré/pós; capacityIndex ×37.719 é o ganho de força do pool',
    },
  };
}
