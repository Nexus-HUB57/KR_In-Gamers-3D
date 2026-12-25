#!/usr/bin/env node
// ForgeNet alimenta o Forge3D Studio: varre assets/*.glb, cria jobs reais
// (measure + budget), distribui entre N workers e grava o resultado medido em
// panel/forgenet-studio-feed.json — o Studio lê número medido, não narrativa.
// O feed exporta assinatura + recibo completo + chave pública do nó, para
// qualquer um verificar offline (verifyReceipt). Selo honesto: execução
// LOCAL neste processo, 0 nós externos medidos.
// Uso: node scripts/forgenet-studio-feed.mjs [--workers 3] [--budget 3500]
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JobCoordinator, JobWorker, sha256 } from '../src/forgenet/jobs.mjs';
import { sugestaoParaHash } from '../src/eva/eva.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? Number(args[i + 1]) : dflt; };
const workers = Math.max(1, opt('--workers', 3));
const budget = opt('--budget', 3500);

const assetsDir = join(root, 'assets');
const glbs = existsSync(assetsDir) ? readdirSync(assetsDir).filter((f) => f.endsWith('.glb')).sort() : [];
const coordinator = new JobCoordinator();
const submitted = [];
// Sugestão EVA por asset: nome determinístico derivado do SHA-256 do
// arquivo. É sugestão, não alocação — alocação oficial é só via registro
// EVA (agents/Agente_Eva/agente_eva.py nomear, single-writer).
const evaPorArquivo = new Map();
// Registro oficial EVA (primeiro uso real): nomes alocados via nomear
// por scripts/eva-primeiro-uso.mjs, exportados em panel/eva-registro.json.
// Sem registro, o feed diz isso (null) — sugestão nunca vira oficial.
const registroPath = join(root, 'panel', 'eva-registro.json');
const evaRegistro = existsSync(registroPath)
  ? JSON.parse(readFileSync(registroPath, 'utf8')) : null;
const oficialAsset = new Map();
const oficialJob = new Map();
for (const a of evaRegistro?.registro ?? []) {
  if (a.tipo === 'asset') oficialAsset.set(a.file, a);
  if (a.tipo === 'job') oficialJob.set(`${a.file}:${a.jobType}`, a);
}
for (const file of glbs) {
  const bytes = readFileSync(join(assetsDir, file));
  const sugestao = sugestaoParaHash(sha256(bytes));
  evaPorArquivo.set(file, sugestao);
  const dataB64 = bytes.toString('base64');
  submitted.push({ file, job: coordinator.submit({ type: 'asset.measure', payload: { file, dataB64 } }) });
  submitted.push({ file, job: coordinator.submit({ type: 'asset.budget', payload: { file, dataB64, budgetTriangles: budget } }) });
  // Job eva.name real por asset: deriva a certidão da sugestão
  // (dia/slot do hash) com recibo assinado + re-execução, como os demais.
  submitted.push({ file, job: coordinator.submit({ type: 'eva.name', payload: { dia: sugestao.dia, slot: sugestao.slot } }) });
}
const pool = Array.from({ length: workers }, () => new JobWorker().register(coordinator));
const pubByNode = new Map(pool.map((w) => [w.identity.nodeId, w.identity.publicKeyPem]));
// round-robin real entre workers até esvaziar a fila
let progress = true;
while (progress) { progress = false; for (const w of pool) { if (w.workOnce(coordinator)?.accepted) progress = true; } }

const results = submitted.map(({ file, job }) => ({
  file, type: job.type, status: job.status,
  eva: evaPorArquivo.get(file) ?? null,
  evaOficialAsset: oficialAsset.get(file) ?? null,
  evaOficialJob: oficialJob.get(`${file}:${job.type}`) ?? null,
  nodeId: job.receipt?.nodeId ?? null, execMs: job.receipt?.execMs ?? null,
  resultHash: job.receipt?.resultHash ?? null, result: job.receipt?.result ?? null,
  // assinatura não é mais descartada: recibo completo + chave p/ verificar
  signature: job.receipt?.signature ?? null,
  receipt: job.receipt ? {
    jobId: job.receipt.jobId, nodeId: job.receipt.nodeId, resultHash: job.receipt.resultHash,
    execMs: job.receipt.execMs, timestamp: job.receipt.timestamp, nonce: job.receipt.nonce,
  } : null,
  publicKeyPem: job.receipt ? (pubByNode.get(job.receipt.nodeId) ?? null) : null,
  verifiedBy: job.receipt?.verifiedBy ?? null,
}));
const feed = {
  generatedAt: new Date().toISOString(), source: 'forgenet-studio-feed',
  scope: 'local', externalNodes: 0,
  honest: 'local · 0 nós externos medidos — coordenador + workers neste processo; nó externo entra via scripts/forgenet-node.mjs worker --coordinator <url> com FORGENET_TOKEN',
  budgetTriangles: budget, budgetBasis: 'LOD0 (trianglesLod0), não a soma dos LODs',
  evaRegistro: evaRegistro ? {
    generatedAt: evaRegistro.generatedAt, alocacoes: evaRegistro.alocacoes,
    registro: evaRegistro.registro,
  } : null,
  assets: glbs.length, jobs: results.length,
  stats: coordinator.stats(), results,
};
mkdirSync(join(root, 'panel'), { recursive: true });
writeFileSync(join(root, 'panel', 'forgenet-studio-feed.json'), JSON.stringify(feed, null, 2) + '\n');
console.log(`forgenet-studio-feed: assets=${glbs.length} jobs=${results.length} done=${feed.stats.jobs.done} workers=${workers} scope=local externalNodes=0`);
if (feed.stats.jobs.done !== results.length) process.exit(1);
