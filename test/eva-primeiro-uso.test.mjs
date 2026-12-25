// EVA · primeiro uso real: scripts/eva-primeiro-uso.mjs aloca nomes
// oficiais (nomear, single-writer) para assets + jobs em berçário
// temporário, idempotente e sem colisão; o registro versionado e o
// Studio exibem os nomes. Token = nome; nada de BAIT/KRC.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const glbs = readdirSync(join(root, 'assets')).filter((f) => f.endsWith('.glb')).sort();

function rodar(db, out) {
  execFileSync('node', [join(root, 'scripts', 'eva-primeiro-uso.mjs'),
    '--db', db, '--out', out], { encoding: 'utf8' });
  return JSON.parse(readFileSync(out, 'utf8'));
}

test('primeiro uso: assets + jobs nomeados, únicos e idempotentes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'eva-primeiro-uso-'));
  const db = join(dir, 'bercario.db');
  const out = join(dir, 'registro.json');
  const r1 = rodar(db, out);
  assert.equal(r1.assets, glbs.length);
  assert.equal(r1.alocacoes, glbs.length * 4); // 1 asset + 3 jobs por GLB
  assert.equal(new Set(r1.registro.map((a) => a.nome)).size, r1.alocacoes);
  assert.equal(r1.registro.filter((a) => a.tipo === 'asset').length, glbs.length);
  assert.equal(r1.registro.filter((a) => a.tipo === 'job').length, glbs.length * 3);
  for (const a of r1.registro) {
    assert.match(a.hash, /^[0-9a-f]{64}$/);
    assert.match(a.fingerprint, /^[0-9a-f]{64}$/);
    assert.equal(a.jaExistia, false);
  }
  const r2 = rodar(db, out);
  assert.deepEqual(r2.registro.map((a) => a.nome), r1.registro.map((a) => a.nome));
  assert.ok(r2.registro.every((a) => a.jaExistia === true));
  // berçário novo, mesma ordem -> mesmos nomes (backup reproduzível)
  const r3 = rodar(join(dir, 'bercario2.db'), join(dir, 'registro2.json'));
  assert.deepEqual(r3.registro.map((a) => a.nome), r1.registro.map((a) => a.nome));
});

test('registro versionado bate com a alocação determinística e o Studio exibe', () => {
  const versionado = JSON.parse(readFileSync(join(root, 'panel', 'eva-registro.json'), 'utf8'));
  assert.equal(versionado.alocacoes, glbs.length * 4);
  assert.equal(new Set(versionado.registro.map((a) => a.nome)).size, versionado.alocacoes);
  const feed = JSON.parse(readFileSync(join(root, 'panel', 'forgenet-studio-feed.json'), 'utf8'));
  assert.equal(feed.evaRegistro.alocacoes, versionado.alocacoes);
  assert.equal(feed.jobs, glbs.length * 3);
  assert.ok(feed.results.every((r) => r.evaOficialAsset?.nome && r.evaOficialJob?.nome));
  assert.ok(feed.results.filter((r) => r.type === 'eva.name')
    .every((r) => r.status === 'done' && r.result?.nome));
  const studio = readFileSync(join(root, 'panel', 'studio.html'), 'utf8');
  assert.match(studio, /evaTable/);
  assert.match(studio, /nome EVA do job \(oficial\)/);
});
