#!/usr/bin/env node
// Loop perpétuo · TICK 7 — brain-reexplora (Bot da AI Agêntico do CÉREBRO, fulltime)
// Reexploração empírica a cada 24 horas: povoa o cérebro com engenharia reversa
// das referências mundiais (77 libs + fontes CC0 + perfil Battle Royale),
// consolida o conhecimento e otimiza parâmetros/algoritmos de forma exponencial
// (população 2→4→8→…), executa o grafo agêntico E2E e persiste a memória em
// data/brain/state.json — o cérebro evolui cumulativamente, tick após tick.
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { ForgeBrainBot } from '../src/agentic/brainbot.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// ponte ForgeNet: minera blocos FTOK de trabalho útil quando o ledger está presente
let mine = null;
try {
  const { ForgeLedger } = await import('../src/forgenet/ledger.mjs');
  const ledger = new ForgeLedger({ difficulty: 4 });
  mine = (tasks) => {
    for (const t of tasks) {
      ledger.submitTask({ type: t.kind ?? 'asset-index', payload: { id: t.id } });
    }
    return ledger.mineBlock('orx-brain');
  };
  globalThis.__ledger = ledger;
} catch {
  mine = null; // degradação defensiva — nunca ocorre com src/forgenet presente
}

const bot = new ForgeBrainBot({
  root,
  seed: 'kr-cerebro-perpetuo',
  mine,
  statePath: join(root, 'data', 'brain', 'state.json'),
  reportPath: join(root, '.forge', 'brain.json'),
});

const prompt = process.argv[2] ?? undefined;
const report = await bot.tick(
  prompt
    ? { prompt }
    : {
        rules: [{ id: 'identidade-kr', ok: true }, { id: 'licenca-cc0-first', ok: true }],
        memories: [],
      }
);

if (!ForgeBrainBot.loopInvariant(report)) {
  console.error('FALHA: invariante do loop perpétuo do cérebro violada');
  process.exit(1);
}

const re = report.reexplore;
console.log(
  `brain-reexplora #${report.cycle} ok — refs=${report.brain.refs} algoritmos=${report.brain.algos} ` +
    `arestas=${report.brain.edges} top=${report.consolidate.top.length} ` +
    `reexplorou=${re.skipped ? `skip(24h:${re.day})` : `${re.explored} faceta=${re.facet}`} ` +
    `fitness=${report.optimize.fitness} avaliados=${report.optimize.evaluated} ` +
    `grafo=${report.graph.levels} niveis orquestradores=${report.orchestrators} ` +
    `x${report.compute.speedup} forgenet=${report.forgenet}`
);

// trilha de auditoria leve: últimos estados do cérebro em .forge (sem versionar memória completa duas vezes)
const brainDir = join(root, '.forge');
if (existsSync(join(brainDir, 'brain.json'))) {
  const prev = JSON.parse(readFileSync(join(brainDir, 'brain.json'), 'utf8'));
  console.log(`memoria: state=data/brain/state.json refs=${prev.brain.refs} ciclo=${prev.cycle}`);
}
