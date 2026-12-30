// Higgins SM_LanchaDesembarque_Arukheea — primeiro artefato da Ponte
// SERE: procedência recalculada, nascimento via nomear, medição real
// e auditoria do contrato de asset. Veredito de Lucas no G100 é camada
// separada (trava 3) — este teste não declara entrega no jogo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditGlb, parseGlb } from '../src/studio/audit.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const glbPath = join(root, 'assets', 'SM_LanchaDesembarque_Arukheea.glb');
const glb = readFileSync(glbPath);
const sha256 = (b) => createHash('sha256').update(b).digest('hex');

test('higgins: GLB íntegro, medido e dentro do teto da ponte', () => {
  assert.equal(glb.length, 534908);
  assert.equal(sha256(glb), 'b4c636bcf539df50ba9208ae571c410f0b793fbd18022872fe4b1b66ec7bca86');
  const r = auditGlb(glb, { name: 'SM_LanchaDesembarque_Arukheea.glb' });
  assert.deepEqual(r.errors, []);
  assert.equal(r.ok, true);
  assert.deepEqual(r.stats.trisByLod, [2066, 1430, 1250, 454]); // casco+rampa
  assert.equal(r.stats.materials.length, 1);
  assert.deepEqual(r.stats.texture, { width: 512, height: 512 });
});

test('higgins: cena só LOD0, rampa articulada e animação do protocolo', () => {
  const { doc } = parseGlb(glb);
  const sceneNames = doc.scenes[0].nodes.map((i) => doc.nodes[i].name);
  assert.deepEqual(sceneNames, ['SM_LanchaDesembarque_LOD0']);
  const ramp = doc.nodes.find((n) => n.name === 'SM_LanchaDesembarque_Rampa_LOD0');
  assert.deepEqual(ramp.translation, [0, 0.18, -5.32]);
  assert.equal(ramp.extras.articulada, true);
  assert.equal(doc.animations[0].name, 'rampa_abre_15s_protocolo');
  assert.equal(doc.extras.receita, 'forge_lancha_desembarque');
});

test('higgins: convite da ponte nomeado e registro EVA coerentes', () => {
  const convite = JSON.parse(readFileSync(
    join(root, 'agents', 'Agente_Eva', 'SERE', 'convite_lancha_desembarque.json'), 'utf8'));
  assert.equal(convite.estado, 'nomeado');
  assert.equal(convite.blob_sha, sha256(glb)); // procedência recalculada
  assert.equal(convite.nascimento.via_nomear, true);
  assert.equal(convite.nascimento.nome_oficial, 'RUGEBALEPOKABIMIPA');
  assert.equal(convite.nascimento.indice, 36);
  const registro = JSON.parse(readFileSync(join(root, 'panel', 'eva-registro.json'), 'utf8'));
  const asset = registro.registro.find((a) => a.file === 'SM_LanchaDesembarque_Arukheea.glb' && a.tipo === 'asset');
  assert.equal(asset.nome, 'RUGEBALEPOKABIMIPA');
  assert.equal(asset.hash, convite.fingerprint);
  assert.equal(asset.blobSha, convite.blob_sha);
  assert.equal(registro.alocacoes, 40);
  assert.equal(new Set(registro.registro.map((a) => a.nome)).size, 40);
});
