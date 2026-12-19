#!/usr/bin/env node
// Validador oficial do Studio Forge3D
// Uso: node scripts/validate.mjs
// Regras:
//   1) data/libraries.json deve conter EXATAMENTE 77 bibliotecas
//   2) ids, nomes e URLs únicos; campos obrigatórios presentes; categorias conhecidas
//   3) data/assets.json deve listar fontes de assets com nome, url e licença
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const fail = (msg) => { console.error('FALHA:', msg); process.exitCode = 1; };

const libs = JSON.parse(readFileSync(join(root, 'data', 'libraries.json'), 'utf8'));
const assets = JSON.parse(readFileSync(join(root, 'data', 'assets.json'), 'utf8'));

// 1) contagem exata (77 principais bibliotecas de modelagem 3D)
if (libs.libraries.length !== 77) {
  fail(`o registro deve ter exatamente 77 entradas (atual=${libs.libraries.length})`);
}
if (libs.count_target !== 77) fail('count_target deve ser 77');

// 2) integridade dos registros
const ids = new Set();
const urls = new Set();
const names = new Set();
const required = ['id', 'name', 'category', 'license', 'language', 'url', 'focus'];
for (const lib of libs.libraries) {
  const tag = lib.id ?? JSON.stringify(lib).slice(0, 40);
  for (const f of required) {
    if (typeof lib[f] !== 'string' || lib[f].trim() === '') fail(`${tag}: campo obrigatório ausente ou vazio '${f}'`);
  }
  if (!/^https:\/\//.test(lib.url ?? '')) fail(`${tag}: url deve ser HTTPS (${lib.url})`);
  if (ids.has(lib.id)) fail(`id duplicado: ${lib.id}`);
  if (urls.has(lib.url)) fail(`url duplicada: ${lib.url}`);
  if (names.has(String(lib.name).toLowerCase())) fail(`nome duplicado: ${lib.name}`);
  if (!libs.categories.includes(lib.category)) fail(`${lib.id}: categoria desconhecida '${lib.category}'`);
  ids.add(lib.id); urls.add(lib.url); names.add(String(lib.name).toLowerCase());
}

// 3) fontes de assets genuínos
if (!Array.isArray(assets.assets) || assets.assets.length === 0) fail('data/assets.json vazio');
for (const a of assets.assets) {
  if (!a.name || !a.url || !a.license) fail(`asset inválido: ${JSON.stringify(a).slice(0, 80)}`);
  if (!/^https:\/\//.test(a.url ?? '')) fail(`asset ${a.name}: url deve ser HTTPS`);
}
const cc0 = assets.assets.filter((a) => a.cc0 === true);
if (cc0.length < 3) fail('a Forge exige pelo menos 3 fontes CC0 (CC0-first)');

const cats = {};
for (const l of libs.libraries) cats[l.category] = (cats[l.category] ?? 0) + 1;

console.log('OK: 77 bibliotecas de modelagem 3D validadas');
for (const [c, n] of Object.entries(cats)) console.log(`  - ${c}: ${n}`);
console.log(`OK: ${assets.assets.length} fontes de assets validadas (${cc0.length} CC0-first)`);
if (process.exitCode === 1) process.exit(1);
