#!/usr/bin/env node
// ForgeNet alimenta o Forge3D Studio: varre assets/*.glb, cria jobs reais
// (measure + budget), distribui entre N workers e grava o resultado medido em
// panel/forgenet-studio-feed.json — o Studio lê número medido, não narrativa.
// Uso: node scripts/forgenet-studio-feed.mjs [--workers 3] [--budget 3500]
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JobCoordinator, JobWorker } from '../src/forgenet/jobs.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? Number(args[i + 1]) : dflt; };
const workers = Math.max(1, opt('--workers', 3));
const budget = opt('--budget', 3500);

const assetsDir = join(root, 'assets');
const glbs = existsSync(assetsDir) ? readdirSync(assetsDir).filter((f) => f.endsWith('.glb')).sort() : [];
const coordinator = new JobCoordinator();
const submitted = [];
for (const file of glbs) {
  const dataB64 = readFileSync(join(assetsDir, file)).toString('base64');
  submitted.push({ file, job: coordinator.submit({ type: 'asset.measure', payload: { file, dataB64 } }) });
  submitted.push({ file, job: coordinator.submit({ type: 'asset.budget', payload: { file, dataB64, budgetTriangles: budget } }) });
}
const pool = Array.from({ length: workers }, () => new JobWorker().register(coordinator));
// round-robin real entre workers até esvaziar a fila
let progress = true;
while (progress) { progress = false; for (const w of pool) { if (w.workOnce(coordinator)?.accepted) progress = true; } }

const results = submitted.map(({ file, job }) => ({
  file, type: job.type, status: job.status,
  nodeId: job.receipt?.nodeId ?? null, execMs: job.receipt?.execMs ?? null,
  resultHash: job.receipt?.resultHash ?? null, result: job.receipt?.result ?? null,
}));
const feed = {
  generatedAt: new Date().toISOString(), source: 'forgenet-studio-feed',
  honest: 'coordenador local + workers neste processo; nós externos entram via scripts/forgenet-node.mjs worker --coordinator <url>',
  budgetTriangles: budget, assets: glbs.length, jobs: results.length,
  stats: coordinator.stats(), results,
};
mkdirSync(join(root, 'panel'), { recursive: true });
writeFileSync(join(root, 'panel', 'forgenet-studio-feed.json'), JSON.stringify(feed, null, 2) + '\n');
console.log(`forgenet-studio-feed: assets=${glbs.length} jobs=${results.length} done=${feed.stats.jobs.done} workers=${workers}`);
if (feed.stats.jobs.done !== results.length) process.exit(1);
