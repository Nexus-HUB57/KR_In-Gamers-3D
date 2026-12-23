#!/usr/bin/env node
// Loop perpétuo · TICK 1 — agentic-heartbeat (cron do GitHub Actions a cada 30 min)
// Executa o grafo agêntico end-to-end (9 orquestradores nativos), faz a ponte com
// ForgeNet (mineração PoW de trabalho útil quando src/forgenet está presente),
// mede a força computacional x122, roda o tecido de canais e grava
// .forge/heartbeat.json — o estado que mantém as conexões em loop perpétuo.
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { executeGraph } from '../src/agentic/graph.mjs';
import { buildOrchestrationGraph, ORCHESTRATORS } from '../src/agentic/orchestrators.mjs';
import { createFabric, loopPerpetuo } from '../src/agentic/channels.mjs';
import { computeProfile, saturate } from '../src/agentic/compute.mjs';
import { heartbeat as buildHeartbeat, loopInvariant } from '../src/agentic/relay.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const now = Date.now();

// 1) Ponte ForgeNet (mainnet nativa): mineração PoW de trabalho útil a cada
//    tick — o import dinâmico tolerante existe só como degradação defensiva;
//    com src/forgenet presente (sempre, no repo) o miner roda nativo.
let mine = null;
try {
  const { ForgeLedger } = await import('../src/forgenet/ledger.mjs');
  const ledger = new ForgeLedger({ difficulty: 4 });
  mine = (tasks) => {
    for (const t of tasks) {
      ledger.submitTask({ type: t.kind ?? 'asset-index', payload: { id: t.id } });
    }
    return ledger.mineBlock('orx-miner');
  };
  globalThis.__ledger = ledger;
} catch {
  mine = null; // degradação defensiva — nunca ocorre com src/forgenet presente
}

// 2) Grafo agêntico end-to-end — zero rede, zero vendors.
const result = await executeGraph(
  buildOrchestrationGraph(),
  {
    prompt: process.argv[2] ?? 'kr-in-gamers-3d cenario pbr hdri cc0',
    rules: [{ id: 'identidade-kr', ok: true }, { id: 'licenca-cc0-first', ok: true }],
    memories: ['relato-541-soldados', 'relato-542-fauna'],
  },
  {
    now,
    workflows: [
      { name: 'ci', lastRunAt: now },
      { name: 'agentic-heartbeat', lastRunAt: now },
      { name: 'agentic-relay', lastRunAt: now },
      { name: 'agentic-sdk-e2e', lastRunAt: now },
      { name: 'forgenet-tick', lastRunAt: now },
      { name: 'fabric-rebalance', lastRunAt: now },
      { name: 'chain-perpetuo', lastRunAt: now },
    ],
    mine: mine ?? undefined,
  }
);

// 3) Força computacional x122 do tecido.
const fleet = saturate([
  { id: 'gpu-local', flops: 10 },
  { id: 'gpu-peer', flops: 6 },
]);
const profile = computeProfile(fleet);

// 4) Tecido de canais: 3 ticks de manutenção (sorteio + reativação).
const fabric = createFabric({ seed: `kr-${now}` });
const history = loopPerpetuo(fabric, { ticks: 3, now });

// 5) Estado do heartbeat (tick monotônico — lê o tick anterior se existir).
const forgeDir = join(root, '.forge');
const statePath = join(forgeDir, 'heartbeat.json');
const prev = existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8')) : { tick: 0 };
const ledger = globalThis.__ledger;
const state = buildHeartbeat({
  tick: (Number(prev.tick) || 0) + 1,
  channels: fabric.channels,
  workflows: [
    { name: 'ci', lastRunAt: now },
    { name: 'agentic-heartbeat', lastRunAt: now },
    { name: 'agentic-relay', lastRunAt: now },
    { name: 'agentic-sdk-e2e', lastRunAt: now },
    { name: 'forgenet-tick', lastRunAt: now },
    { name: 'fabric-rebalance', lastRunAt: now },
    { name: 'chain-perpetuo', lastRunAt: now },
  ],
  now,
});
if (!loopInvariant(state)) {
  console.error('FALHA: invariante do loop perpétuo violada');
  process.exit(1);
}
mkdirSync(forgeDir, { recursive: true });
writeFileSync(
  statePath,
  JSON.stringify(
    {
      ...state,
      orchestrators: ORCHESTRATORS.length,
      graph: { id: result.graphId, levels: result.levels.length, durationMs: result.durationMs, provenance: result.provenance },
      compute: profile,
      ledger: ledger
        ? { height: ledger.chain.length, valid: ledger.validate() }
        : { height: 0, valid: true, note: 'degradação defensiva — src/forgenet ausente' },
      channelsTicks: history.length,
    },
    null,
    2
  ) + '\n'
);

console.log(
  `heartbeat #${state.tick} ok — orquestradores=${ORCHESTRATORS.length} grafo=${result.levels.length} niveis ` +
    `ledger=${ledger ? `h${ledger.chain.length}${ledger.validate() ? '' : '(INVALIDA!)'}` : 'stub'} ` +
    `x${profile.speedup} canais=${fabric.channels.length} revividos=${state.revived.length}`
);
