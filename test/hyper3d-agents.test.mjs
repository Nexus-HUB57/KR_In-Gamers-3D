// Testes da ponte dos Agentes AI Hyper3D + investimento estrutural 1 BTC
// — roda com: node --test test/hyper3d-agents.test.mjs
//
// Contratos RE: registro com allowlist + capability check (ForMesh3D),
// upload-contract e secureUrl (hyper3d-cli), surface Rodin (form-schema),
// alocação de investimento em frações de BTC sem inventar preço fiat.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { HYPER3D_AGENTS, listAgents, runAgent, validateUpload, validateRemoteEndpoint, UPSTREAM_CONTRACT } from '../src/studio/agents.mjs';
import { allocateInvestment, expansionProfile, withFiatReport, BASELINE_NODES } from '../src/bait/investment.mjs';
import { ORCHESTRATORS, VENDOR_POLICY, getOrchestrator } from '../src/agentic/orchestrators.mjs';
import { runSkill } from '../src/studio/skills.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');

// ── registro de agentes ──────────────────────────────────────────────────────

test('agentes: registro ≥ 7 com ids únicos e metadados RE completos', () => {
  const agents = listAgents();
  assert.ok(agents.length >= 7, `esperado ≥ 7 agentes, atual ${agents.length}`);
  const ids = agents.map((a) => a.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const a of agents) {
    assert.ok(a.source && a.role && a.native && a.params.length > 0, `${a.id} sem metadados RE`);
  }
  const idsOk = ['rodin-text-to-3d', 'rodin-image-to-3d', 'rodin-rigging', 'rodin-agentic-e2e', 'rodin-polygen', 'formesh-mesh-postprocess', 'formesh-asset-ingest'];
  for (const id of idsOk) assert.ok(ids.includes(id), `agente ausente: ${id}`);
});

test('agentes: dispatcher falha honesta para id desconhecido', () => {
  assert.throws(() => runAgent('não-existe'), /disponíveis/);
});

test('agentes: rodin-text-to-3d forja cena nativa dentro do G100 (surface Rodin)', () => {
  const r = runAgent('rodin-text-to-3d', { prompt: 'torreta de defesa do CIGKV', seed: 57, quality: 'medium', geometry_file_format: 'glb' });
  assert.equal(r.ok, true);
  assert.equal(r.archetype, 'prop');
  assert.equal(r.scene.inScene[0], 'SM_Hyper3D_Agent_LOD0');
  assert.ok(r.withinBudget);
  for (let i = 1; i < r.lodPlan.length; i++) assert.ok(r.lodPlan[i].actualTris < r.lodPlan[i - 1].actualTris);
  // formato não-nativo é declarado como diferido (não fake de exportação)
  const d = runAgent('rodin-text-to-3d', { prompt: 'prop', geometry_file_format: 'usdz' });
  assert.equal(d.deferred_format, 'usdz');
});

test('agentes: capability check rejeita params inválidos antes de executar', () => {
  const cap = runAgent('rodin-image-to-3d', { images: [] });
  assert.equal(cap.ok, false);
  assert.equal(cap.stage, 'capability_check');
  const cap5 = runAgent('rodin-image-to-3d', { images: Array.from({ length: 6 }, () => 'x.png') });
  assert.ok(cap5.reason.includes('5 imagens'));
  const poly = runAgent('rodin-polygen', { taskId: 'nat_abc', face_limit: 2 });
  assert.ok(poly.reason.includes('face_limit'));
});

test('agentes: rodin-rigging exige client nativo injetado (zero rede por construção)', () => {
  const r = runAgent('rodin-rigging', { taskId: 'nat_abc', animation: 'preset:walk' });
  assert.equal(r.ok, false);
  assert.ok(r.reason.includes('client nativo'));
  // com stub client injetado, o fluxo check→rig→retarget acontece
  const stub = {
    check_riggable: (id) => ({ task_id: id, riggable: true, rig_type: 'biped' }),
    rig_model: (id, o) => ({ task_id: `${id}_rig`, rig_type: o.rig_type }),
    retarget_animation: (id, anim) => ({ task_id: `${id}_anim`, animation: anim }),
  };
  const ok = runAgent('rodin-rigging', { taskId: 'nat_abc', animation: 'preset:walk' }, { client: stub });
  assert.equal(ok.ok, true);
  assert.equal(ok.rig.rig_type, 'biped');
  assert.equal(ok.retarget.animation, 'preset:walk');
});

test('agentes: formesh-asset-ingest audita o barril e rejeita GLB inválido', () => {
  const buf = readFileSync(join(root, 'assets/SM_Barril_CIGKV.glb'));
  const ok = runAgent('formesh-asset-ingest', { buffer: buf, name: 'SM_Barril_CIGKV', upload: { kind: 'model', filename: 'barril.glb', sizeBytes: buf.length } });
  assert.equal(ok.ok, true);
  assert.equal(ok.audit.ok, true);
  assert.equal(ok.upload.accepted, true);
  const bad = runAgent('formesh-asset-ingest', { buffer: Buffer.from('lixo') });
  assert.equal(bad.ok, false);
  assert.ok(bad.reason.includes('GLB inválido'));
});

test('agentes: formesh-mesh-postprocess emite pacote de engine (LOD+colisão+bake)', () => {
  const buf = readFileSync(join(root, 'assets/SM_Barril_CIGKV.glb'));
  const r = runAgent('formesh-mesh-postprocess', { buffer: buf, name: 'SM_Barril_CIGKV' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.plan.audit.stats.trisByLod, [1592, 1135, 458, 148]);
  assert.equal(r.package.collision.prefix, 'UCX_');
  assert.ok(r.package.engineProfiles.includes('unreal-5.8'));
  assert.ok(r.package.lods.length === 4);
});

// ── contratos upstream (RE: form-schema + upload-contract + assets.py) ──────

test('upstream: glb é o formato default e quality/material/condition_mode casam com o form-schema', () => {
  assert.equal(UPSTREAM_CONTRACT.default_geometry_file_format, 'glb');
  assert.deepEqual(UPSTREAM_CONTRACT.quality, ['high', 'medium', 'low', 'extra-low']);
  assert.deepEqual(UPSTREAM_CONTRACT.condition_mode, ['concat', 'fuse']);
  assert.deepEqual(UPSTREAM_CONTRACT.material, ['PBR', 'Shaded']);
  assert.equal(UPSTREAM_CONTRACT.max_images_per_task, 5);
  assert.ok(UPSTREAM_CONTRACT.mesh_formats.includes('.glb'));
});

test('upstream: validateUpload aplica tetos por tipo e allowlist de extensão', () => {
  assert.equal(validateUpload({ kind: 'model', filename: 'a.glb', sizeBytes: 128 * 1024 ** 2 }).accepted, true);
  assert.throws(() => validateUpload({ kind: 'mesh', filename: 'a.glb', sizeBytes: 201 * 1024 ** 2 }), /200 MiB/);
  assert.throws(() => validateUpload({ kind: 'model', filename: 'x.exe', sizeBytes: 1 }), /allowlist/);
  assert.throws(() => validateUpload({ kind: 'image', filename: 'a.png', sizeBytes: 26 * 1024 ** 2 }), /25 MiB/);
  assert.throws(() => validateUpload({ kind: 'thumb', filename: 'a.png', sizeBytes: 1 }), /desconhecido/);
});

test('upstream: validateRemoteEndpoint é HTTPS-only exceto localhost (padrão secureUrl)', () => {
  assert.equal(validateRemoteEndpoint('https://api.hyper3d.com/api/mcp').transport, 'https');
  assert.equal(validateRemoteEndpoint('http://localhost:3000/mcp').transport, 'http-local');
  assert.throws(() => validateRemoteEndpoint('http://api.hyper3d.com'), /HTTPS/);
  assert.throws(() => validateRemoteEndpoint('https://user:pass@api.hyper3d.com'), /credenciais/);
});

// ── investimento estrutural (1 BTC autorizado) ───────────────────────────────

test('investimento: frações somam exatamente 1 BTC e compliance bloqueia custódia/câmbio', () => {
  const plan = allocateInvestment({ btc: 1 });
  const sum = plan.lines.reduce((a, l) => a + l.btc, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9, `soma ${sum}`);
  assert.equal(plan.compliance.custody, false);
  assert.equal(plan.compliance.exchange, false);
  assert.equal(plan.compliance.fiat_price_invented, false);
  assert.throws(() => allocateInvestment({ btc: 0 }), RangeError);
  assert.throws(() => allocateInvestment({ btc: -1 }), RangeError);
});

test('investimento: expansão da frota cresce a força computacional (growth > 1×)', () => {
  const prof = expansionProfile({ baseline: BASELINE_NODES });
  assert.ok(prof.growthFactor > 1, `growth ${prof.growthFactor}`);
  assert.ok(prof.after.nodes > prof.before.nodes);
  assert.equal(prof.scaleCeiling, 122);
  // determinístico: mesma entrada → mesmo resultado
  const again = expansionProfile({ baseline: BASELINE_NODES });
  assert.equal(prof.growthFactor, again.growthFactor);
});

test('investimento: relatório fiat é opcional e informado pelo operador (nunca inventado)', () => {
  const plan = allocateInvestment({ btc: 1 });
  assert.equal(withFiatReport(plan, null).fiat, undefined);
  const rep = withFiatReport(plan, 100000);
  assert.equal(rep.fiat.totalUsd, 100000);
  assert.ok(rep.fiat.note.includes('operador'));
  assert.throws(() => withFiatReport(plan, -5), RangeError);
});

test('investimento: artefato versionado data/economy/investment-1btc.json confere com o plano', () => {
  const path = join(root, 'data/economy/investment-1btc.json');
  assert.ok(existsSync(path));
  const doc = JSON.parse(readFileSync(path, 'utf8'));
  assert.equal(doc.totalBtc, 1);
  assert.equal(doc.lines.length, 5);
  assert.ok(doc.computeExpansion.growthFactor > 1);
  assert.equal(doc.compliance.custody, false);
});

// ── integração: orquestrador + skill + MCP ───────────────────────────────────

test('integração: orx-hyper3d despacha agentes com vendor local-native', async () => {
  assert.ok(ORCHESTRATORS.length >= 11, `orquestradores: ${ORCHESTRATORS.length}`);
  const orx = getOrchestrator('orx-hyper3d');
  assert.ok(orx, 'orx-hyper3d ausente');
  assert.equal(orx.vendor, VENDOR_POLICY.vendor);
  const r = await orx.run({ agent: 'rodin-text-to-3d', params: { prompt: 'barril', seed: 57 } });
  assert.equal(r.gate, 'hyper3d');
  assert.equal(r.ok, true);
  const catalog = await orx.run({});
  assert.equal(catalog.dispatched, null);
  assert.ok(catalog.catalog.length >= 7);
});

test('integração: skill hyper3d-agent-bridge expõe o catálogo e executa agente', () => {
  const s = runSkill('hyper3d-agent-bridge');
  assert.equal(s.skill, 'hyper3d-agent-bridge');
  assert.ok(s.agents.length >= 7);
  assert.equal(s.result, null);
  const r = runSkill('hyper3d-agent-bridge', { agent: 'rodin-text-to-3d', params: { prompt: 'prop', seed: 1 } });
  assert.equal(r.result.ok, true);
});
