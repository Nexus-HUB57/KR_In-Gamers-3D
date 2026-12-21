#!/usr/bin/env node
// Loop perpétuo · TICK 5 — fabric-rebalance (cron do GitHub Actions a cada hora)
// Escalonador reativo: distribui as tarefas do tick entre os nós da frota
// (cota ponderada por flops), satura o paralelismo em x122 lanes e grava
// .forge/fabric.json com o perfil de força computacional do workflow.
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { schedule, estimateEta } from '../src/forgenet/scheduler.mjs';
import { shardWorkload, computeProfile, saturate, WORKFLOW_SCALE } from '../src/agentic/compute.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const now = Date.now();

// frota: nós base do ledger-state (se existir) + lanes locais até x122
let baseNodes = [{ id: 'gpu-local', flops: 10 }, { id: 'gpu-peer', flops: 6 }];
const ledgerPath = join(root, '.forge', 'ledger-state.json');
if (existsSync(ledgerPath)) {
  const st = JSON.parse(readFileSync(ledgerPath, 'utf8'));
  baseNodes.push({ id: `gpu-block-${st.height}`, flops: 4 + Math.min(st.height, 20) });
}

// carga: tarefas sintéticas do registro 77 libs (índice distribuído)
const libraries = JSON.parse(readFileSync(join(root, 'data', 'libraries.json'), 'utf8'));
const libList = Array.isArray(libraries) ? libraries : libraries.libraries ?? [];
const tasks = libList.map((l, i) => ({ id: `idx-${l.id ?? i}`, type: 'asset-index', costFlops: 800 + (i % 7) * 120 }));

const plan = schedule(tasks, baseNodes);
const fleet = saturate(baseNodes, 2);
const profile = computeProfile(fleet);
const shards = shardWorkload(tasks, WORKFLOW_SCALE);
const etaSample = estimateEta(tasks[0], baseNodes[0]);

const forgeDir = join(root, '.forge');
mkdirSync(forgeDir, { recursive: true });
const state = {
  tick: 'fabric-rebalance',
  at: new Date(now).toISOString(),
  loop: 'perpetuo',
  nodes: baseNodes.map((n) => n.id),
  tasksScheduled: tasks.length,
  plan: plan.map((p) => ({ node: p.node, tasks: p.tasks.length })),
  etaSampleMs: etaSample,
  shards: shards.length,
  compute: profile,
};
writeFileSync(join(forgeDir, 'fabric.json'), JSON.stringify(state, null, 2) + '\n');

console.log(`fabric-rebalance: nós=${baseNodes.length} tarefas=${tasks.length} shards=${shards.length} x${profile.speedup} capacity=${profile.capacityIndex} eta0=${etaSample}ms`);
