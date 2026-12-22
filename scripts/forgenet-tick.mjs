#!/usr/bin/env node
// Loop perpétuo · TICK 4 — forgenet-tick (cron do GitHub Actions a cada 15 min)
// Trabalho útil real: transforma o registro (77 bibliotecas + fontes CC0) em
// tarefas de índice no mempool, minera o bloco com PoW SHA-256 (dificuldade 4),
// valida a cadeia e grava .forge/ledger-state.json — cada tick = 1 bloco.
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { ForgeLedger } from '../src/forgenet/ledger.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const now = Date.now();

// mempool de trabalho útil: índice do registro 77 libs + auditoria CC0
const libraries = JSON.parse(readFileSync(join(root, 'data', 'libraries.json'), 'utf8'));
const assets = JSON.parse(readFileSync(join(root, 'data', 'assets.json'), 'utf8'));
const assetSources = Array.isArray(assets) ? assets : assets.assets ?? assets.sources ?? [];
const libTasks = (Array.isArray(libraries) ? libraries : libraries.libraries ?? []).map((l) => ({
  type: 'asset-index',
  payload: { id: l.id, category: l.category, license: l.license },
}));
const cc0Tasks = assetSources.map((a) => ({
  type: 'cc0-audit',
  payload: { id: a.id ?? a.name, license: a.license, cc0: Boolean(a.cc0) },
}));

const ledger = new ForgeLedger({ difficulty: 4 });
for (const t of [...libTasks, ...cc0Tasks]) ledger.submitTask(t);

// minera até esvaziar o mempool (blocos de até 16 tarefas, como no ledger)
const mined = [];
while (ledger.mempool.length > 0 && mined.length < 12) {
  mined.push(ledger.mineBlock('forgenet-tick'));
}

const valid = ledger.validate();
const forgeDir = join(root, '.forge');
mkdirSync(forgeDir, { recursive: true });
const state = {
  tick: 'forgenet-tick',
  at: new Date(now).toISOString(),
  loop: 'perpetuo',
  height: ledger.chain.length,
  blocksMined: mined.length,
  tasksIndexed: libTasks.length + cc0Tasks.length,
  valid,
  lastBlock: mined.length
    ? { index: mined[mined.length - 1].index, hash: mined[mined.length - 1].hash.slice(0, 16), reward: mined[mined.length - 1].reward }
    : null,
  ftok: { 'forgenet-tick': ledger.balance('forgenet-tick') },
};
writeFileSync(join(forgeDir, 'ledger-state.json'), JSON.stringify(state, null, 2) + '\n');

console.log(`forgenet-tick: altura=${ledger.chain.length} blocos=${mined.length} tarefas=${state.tasksIndexed} valid=${valid} ftok=${state.ftok['forgenet-tick']}`);
if (!valid) process.exit(1);
