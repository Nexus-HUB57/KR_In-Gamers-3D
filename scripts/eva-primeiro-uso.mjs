#!/usr/bin/env node
// EVA · primeiro uso real: nomear assets e jobs do Forge3D.
//
// Consumidor real do `nomear` (governança: agents/Agente_Eva/
// GOVERNANCA_BEN57.md, próximo passo 1). Para cada assets/*.glb aloca
// um nome oficial tipo=asset (hash = SHA-256 do arquivo) e um nome
// tipo=job por job do Studio feed (asset.measure, asset.budget,
// eva.name; hash = SHA-256 de "<hashDoAsset>:<tipoDoJob>").
//
// A alocação é single-writer no berçário SQLite da EVA, FORA do git
// (--db, padrão $EVA_BERCARIO_DB ou .eva-bercario.db na raiz, no
// .gitignore). O que entra no git é a exportação auditável
// panel/eva-registro.json — ela é o backup versionado do registro:
// se o berçário sumir, os nomes oficiais são os deste arquivo e
// reexecutar com berçário novo na mesma ordem reproduz os mesmos
// nomes (alocação sequencial determinística, idempotente por
// tipo+rótulo+hash). Token = nome/identificador; nada de BAIT/KRC.
//
// Uso: node scripts/eva-primeiro-uso.mjs [--db <path>] [--out <path>]
//      [--assets-dir <path>]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256 } from '../src/forgenet/jobs.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : dflt;
};
const db = resolve(opt('--db', process.env.EVA_BERCARIO_DB || join(root, '.eva-bercario.db')));
const out = resolve(opt('--out', join(root, 'panel', 'eva-registro.json')));
const assetsDir = resolve(opt('--assets-dir', join(root, 'assets')));
export const JOB_TYPES_STUDIO = ['asset.measure', 'asset.budget', 'eva.name'];

function nomear(tipo, rotulo, hash) {
  const stdout = execFileSync('python3', [
    join(root, 'agents', 'Agente_Eva', 'agente_eva.py'),
    'nomear', '--db', db, '--tipo', tipo, '--rotulo', rotulo, '--hash', hash,
  ], { encoding: 'utf8' });
  const cert = JSON.parse(stdout);
  return {
    tipo, rotulo, hash,
    nome: cert.token, dia: cert.dia, slot: cert.slot, indice: cert.indice,
    fingerprint: cert.fingerprint, jaExistia: cert.alocacao.ja_existia,
  };
}

const glbs = existsSync(assetsDir)
  ? readdirSync(assetsDir).filter((f) => f.endsWith('.glb')).sort() : [];
if (glbs.length === 0) {
  console.error(`eva-primeiro-uso: nenhum .glb em ${assetsDir}`);
  process.exit(1);
}
mkdirSync(dirname(db), { recursive: true });
const alocacoes = [];
for (const file of glbs) {
  const hash = sha256(readFileSync(join(assetsDir, file)));
  alocacoes.push({ file, ...nomear('asset', file.replace(/\.glb$/, ''), hash) });
  for (const type of JOB_TYPES_STUDIO) {
    const jobHash = sha256(Buffer.from(`${hash}:${type}`));
    alocacoes.push({ file, jobType: type, ...nomear('job', `${file}:${type}`, jobHash) });
  }
}
const nomes = new Set(alocacoes.map((a) => a.nome));
if (nomes.size !== alocacoes.length) {
  console.error('eva-primeiro-uso: colisão de nome oficial — abortando sem gravar');
  process.exit(1);
}
const registro = {
  generatedAt: new Date().toISOString(),
  source: 'eva-primeiro-uso',
  honest: 'nomes oficiais alocados via nomear (single-writer) no berçário SQLite fora do git; este JSON versionado é a exportação/backup do registro. Token = nome/identificador, sem relação com BAIT/KRC.',
  bercario: 'fora do git (--db / $EVA_BERCARIO_DB / .eva-bercario.db)',
  assets: glbs.length,
  alocacoes: alocacoes.length,
  registro: alocacoes,
};
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(registro, null, 2) + '\n');
const novas = alocacoes.filter((a) => !a.jaExistia).length;
console.log(`eva-primeiro-uso: assets=${glbs.length} alocacoes=${alocacoes.length} novas=${novas} jaExistiam=${alocacoes.length - novas} unicos=${nomes.size} out=${out}`);
for (const a of alocacoes) console.log(`  ${a.tipo} ${a.rotulo} -> ${a.nome}`);
