#!/usr/bin/env node
// Loop perpétuo · TICK 2 — channel-relay (cron do GitHub Actions a cada 1 h)
// Reestabelece conexões: lê .forge/heartbeat.json, escaneia o inventário de
// workflows (.github/workflows) e grava .forge/relay-plan.json com o plano de
// re-dispatch para qualquer canal/workflow adormecido (limiar: 3 anos).
// Uso: node scripts/channel-relay.mjs [--revive <workflow> ...]
import { mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { reestablishPlan, dispatchPayload } from '../src/agentic/relay.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const now = Date.now();

// inventário de workflows versionados no repo
const wfDir = join(root, '.github', 'workflows');
const inventory = existsSync(wfDir)
  ? readdirSync(wfDir)
      .filter((f) => f.endsWith('.yml') || f.endsWith('.yaml'))
      .map((f) => ({ name: f.replace(/\.ya?ml$/, ''), path: `.github/workflows/${f}` }))
  : [];

// estado do heartbeat (fonte da verdade do loop)
const hbPath = join(root, '.forge', 'heartbeat.json');
const state = existsSync(hbPath) ? JSON.parse(readFileSync(hbPath, 'utf8')) : { tick: 0, plan: [], connections: [] };

// reativação forçada por CLI: --revive ci --revive shader-gate ...
const argv = process.argv.slice(2);
const forced = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--revive' && argv[i + 1]) forced.push(dispatchPayload({ workflow: argv[++i] }));
}

// plano = (plano do heartbeat: dormência >3 anos) ∪ (reativações forçadas)
const plan = [...(state.plan ?? []), ...forced];
const out = {
  generatedAt: new Date(now).toISOString(),
  baseTick: Number(state.tick) || 0,
  loop: 'perpetuo',
  workflowsScanned: inventory.map((w) => w.name),
  plan,
  status: plan.length > 0 ? 'reestabelecendo-conexoes' : 'todas-conexoes-ativas',
};
const forgeDir = join(root, '.forge');
mkdirSync(forgeDir, { recursive: true });
writeFileSync(join(forgeDir, 'relay-plan.json'), JSON.stringify(out, null, 2) + '\n');

console.log(`relay: ${out.status} — ${plan.length} re-dispatch(s) planejado(s) sobre ${inventory.length} workflow(s)`);
