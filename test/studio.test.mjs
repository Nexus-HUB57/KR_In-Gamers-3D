// Testes da Forge3D Studio — roda com: node --test test/studio.test.mjs
// Contratos: prefilter de envmap (RE envmapgen), Poisson-disk (RE hyper3d),
// auditor G100 (convenções 9-17 + loader do jogo), skills (formato
// rodin3d-skills), MCP (protocolo do W1) e o pipeline blueprint→cena.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { gaussianKernel, radiusForSigma, roughnessToSigma, prefilterFace, prefilterCubemap, CUBE_FACES } from '../src/studio/envmap.mjs';
import { poissonDisk, minDistance } from '../src/studio/poisson.mjs';
import { parseGlb, auditGlb, auditPath, G100_BUDGETS } from '../src/studio/audit.mjs';
import { listSkills, readSkill, runSkill, compileBlueprint, packORM, lightingRecipe, optimizePlan, STUDIO_SKILLS } from '../src/studio/skills.mjs';
import { createMcpServer, PROTOCOL_VERSION } from '../src/mcp/server.mjs';
import { createAssetServer, createSceneServer, createValidateServer } from '../src/mcp/servers.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');

// ── envmap (engenharia reversa do LTASG) ────────────────────────────────────

test('envmap: kernel gaussiano normalizado (fórmula do ltasgblur.rs)', () => {
  const k = gaussianKernel(2, 1.0);
  assert.equal(k.length, 5);
  assert.ok(Math.abs(k.reduce((a, b) => a + b, 0) - 1) < 1e-9, 'kernel deve somar 1');
  assert.ok(k[2] > k[1] && k[1] > k[0], 'kernel deve decair monotonicamente');
  assert.throws(() => gaussianKernel(-1, 1), TypeError);
  assert.throws(() => gaussianKernel(1, 0), TypeError);
});

test('envmap: radiusForSigma e roughnessToSigma respeitam os contratos', () => {
  assert.equal(radiusForSigma(0.5), 2); // ceil(1.5)
  assert.throws(() => roughnessToSigma(1.5), RangeError);
  assert.throws(() => roughnessToSigma(-0.1), RangeError);
  assert.equal(roughnessToSigma(0), 0.5); // piso do kernel útil
  assert.ok(roughnessToSigma(1) === 8 && roughnessToSigma(0.5) === 2); // σ = r²·maxSigma
});

test('envmap: prefilter preserva energia no rótulo 0 e blur reduz o contraste', () => {
  const size = 8;
  const face = new Uint8Array(size * size * 4);
  for (let i = 0; i < face.length; i += 4) { face[i] = 255; face[i + 3] = 255; } // vermelho puro
  const r0 = prefilterFace({ data: face, size, sigma: 0.5 });
  const mean0 = [...r0.data].filter((_, i) => i % 4 === 0).reduce((a, b) => a + b, 0) / (size * size);
  assert.ok(Math.abs(mean0 - 255) < 6, 'blur não pode escurecer a média (energia preservada)');
  // face com checkerboard: blur suaviza
  const chk = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) chk[(y * size + x) * 4] = (x + y) % 2 ? 255 : 0;
  const r1 = prefilterFace({ data: chk, size, sigma: 2 });
  const lo = Math.min(...[...r1.data].filter((_, i) => i % 4 === 0));
  const hi = Math.max(...[...r1.data].filter((_, i) => i % 4 === 0));
  assert.ok(hi - lo < 255, 'blur deve reduzir o contraste');
  assert.throws(() => prefilterFace({ data: new Uint8Array(3), size, sigma: 1 }), RangeError);
});

test('envmap: prefilterCubemap é determinístico e exige as 6 faces', () => {
  const mk = () => {
    const face = new Uint8Array(4 * 4 * 4).fill(128);
    return Object.fromEntries(CUBE_FACES.map((k) => [k, Uint8Array.from(face)]));
  };
  const a = prefilterCubemap({ faces: mk(), size: 4, roughness: 0.8 });
  const b = prefilterCubemap({ faces: mk(), size: 4, roughness: 0.8 });
  for (const f of CUBE_FACES) assert.deepEqual([...a.faces[f]], [...b.faces[f]]);
  assert.throws(() => prefilterCubemap({ faces: { px: new Uint8Array(64) }, size: 4, roughness: 0.5 }), TypeError);
});

// ── poisson (engenharia reversa do PoissonDiskSampler) ─────────────────────

test('poisson: determinístico por seed e respeita a distância mínima', () => {
  const a = poissonDisk({ width: 100, height: 100, radius: 10, seed: 57 });
  const b = poissonDisk({ width: 100, height: 100, radius: 10, seed: 57 });
  assert.deepEqual(a.points, b.points, 'mesma seed → mesmos pontos');
  const c = poissonDisk({ width: 100, height: 100, radius: 10, seed: 1 });
  assert.notDeepEqual(a.points, c.points, 'seed diferente → amostras diferentes');
  const md = minDistance(a.points);
  assert.ok(md >= 10 * 0.99, `distância mínima real ${md.toFixed(2)} ≥ radius·0.99`);
  assert.ok(a.points.every((p) => p.x >= 0 && p.x <= 100 && p.y >= 0 && p.y <= 100), 'pontos dentro do domínio');
  assert.throws(() => poissonDisk({ width: 0, height: 10, radius: 1 }), RangeError);
});

// ── auditor GLB (contrato de arquivo + G100) ────────────────────────────────

function parseGlbOf(rel) {
  return readFileSync(join(root, rel));
}

test('audit: container GLB válido (magic, versão 2, chunks alinhados)', () => {
  const { doc, bin } = parseGlb(parseGlbOf('assets/SM_Barril_CIGKV.glb'));
  assert.equal(doc.asset.generator, 'forge3d-glb-export');
  assert.equal(doc.asset.version, '2.0');
  assert.ok(bin && bin.length > 0);
  assert.equal(doc.materials.length, 1);
  assert.equal(doc.images[0].mimeType, 'image/png');
});

test('audit: barril passa no orçamento G100 completo (espelho do teste do jogo)', () => {
  const r = auditGlb(parseGlbOf('assets/SM_Barril_CIGKV.glb'), { name: 'SM_Barril_CIGKV' });
  assert.equal(r.ok, true, `erros: ${r.errors.join('; ')}`);
  assert.deepEqual(r.stats.trisByLod, [1592, 1135, 458, 148]);
  assert.equal(r.stats.texture.width, 512);
  assert.equal(r.stats.pivotDeviationY, 0);
  assert.deepEqual(r.stats.lods, ['SM_Barril_CIGKV_LOD0', 'SM_Barril_CIGKV_LOD1', 'SM_Barril_CIGKV_LOD2', 'SM_Barril_CIGKV_LOD3']);
});

test('audit: lote dos 10 assets verdes com WARN honesto no hummer (pivô 2.7 cm)', () => {
  const { report } = auditPath(join(root, 'assets'));
  assert.equal(report.audited, 10);
  assert.equal(report.failed, 0, JSON.stringify(report.results.filter((r) => !r.ok)));
  const apache = report.results.find((r) => r.name.includes('Apache'));
  assert.ok(apache.ok, `Apache fora do contrato: ${apache.errors.join('; ')}`);
  assert.ok(apache.stats.trisByLod[0] <= 3500, 'Apache acima do teto hero declarado');
  const ossadas = report.results.filter((r) => /Ossada|Ossos/.test(r.name));
  assert.equal(ossadas.length, 5, '5 variantes de ossada auditadas');
  assert.ok(ossadas.every((r) => r.ok), 'ossada fora do contrato de auditoria');
  const hummer = report.results.find((r) => r.name.includes('Hummer'));
  assert.ok(hummer.warns.some((w) => w.includes('pivô')), 'desvio de pivô deve virar WARN');
});

test('audit: rejeita GLB fora do contrato', () => {
  assert.throws(() => parseGlb(Buffer.from('não é um glb')), TypeError);
  const fake = Buffer.from('not-a-glb-at-all');
  const r = auditGlb(fake, { name: 'fake' });
  assert.equal(r.ok, false);
  assert.ok(r.errors.length > 0);
});

// ── skills (formato rodin3d-skills) ───────────────────────────────────────

test('skills: 4 pacotes válidos com frontmatter e seções obrigatórias', () => {
  const skills = listSkills();
  assert.deepEqual(skills.map((s) => s.name).sort(), [...STUDIO_SKILLS].sort());
  for (const s of skills) {
    assert.equal(s.valid, true, `${s.name}: ${s.errors.join('; ')}`);
    assert.ok(s.version, `${s.name} sem metadata.version`);
  }
  for (const n of STUDIO_SKILLS) {
    const d = readSkill(n);
    for (const sec of ['## Overview', '## Quick Start', '## Parameter Reference', '## Usage Recipes', '## Error Handling']) {
      assert.ok(d.body.includes(sec), `${n} sem ${sec}`);
    }
  }
});

test('skills: runSkill desconhecida falha com lista das disponíveis', () => {
  assert.throws(() => runSkill('não-existe'), /disponíveis/);
});

test('skills: neural-3d-recipe presets por estágio com quality draft', () => {
  const t = runSkill('neural-3d-recipe', { provider: 'trellis', seed: 57 });
  assert.equal(t.stage, 'shape');
  assert.equal(t.params.ssGuidanceStrength, 7.5);
  assert.equal(t.params.slatSamplingSteps, 12);
  assert.equal(t.params.meshSimplify, 0.95);
  assert.equal(t.params.seed, 57);
  const d = runSkill('neural-3d-recipe', { provider: 'hunyuan3d-2.1', quality: 'draft' });
  assert.equal(d.stage, 'texturing');
  assert.equal(d.params.paintResolution, 256);
  assert.equal(d.params.pbr, true);
  assert.throws(() => runSkill('neural-3d-recipe', { provider: 'x' }), /disponíveis/);
  assert.throws(() => runSkill('neural-3d-recipe', { quality: 'x' }), /disponíveis/);
  assert.throws(() => runSkill('neural-3d-recipe', { seed: -1 }), /inteiro ≥ 0/);
});

test('skills: rag-eval-recipe golden set verde no corpus nativo', () => {
  const r = runSkill('rag-eval-recipe', { k: 3 });
  assert.ok(r.chunks >= 20, `chunks ${r.chunks}`);
  assert.equal(r.queries, 13);
  assert.equal(r.hits, r.queries, `golden set vermelho: ${JSON.stringify(r.results.filter((x) => !x.hit))}`);
  assert.equal(r.recall, 1);
});

test('skills: blueprint-to-scene gera cena com plano LOD monotônico e metas atingidas', () => {
  const bp = compileBlueprint({ name: 'SM_Forge_Test', prompt: 'barril de guerra', seed: 57, detail: 'medium' });
  assert.equal(bp.archetype, 'prop');
  assert.equal(bp.scene.inScene.length, 1);
  assert.equal(bp.scene.inScene[0], 'SM_Forge_Test_LOD0');
  assert.equal(bp.lodPlan.length, 4);
  for (let i = 1; i < bp.lodPlan.length; i++) {
    assert.ok(bp.lodPlan[i].actualTris < bp.lodPlan[i - 1].actualTris, 'cadeia monotônica');
    assert.equal(bp.lodPlan[i].metTarget, true, 'degrau deve atingir o alvo');
  }
  assert.ok(bp.withinBudget, 'LOD0 dentro do G100');
  assert.ok(bp.export.data.length > 100, 'glTF base64 presente');
});

test('skills: pbr-material-recipe empacota ORM com fatores do pbr_orm.wgsl', () => {
  const r = packORM({ ao: 1, roughness: 0.75, metallic: 0.1, size: 2 });
  assert.deepEqual(r.ormFactors, [1, 0.75, 0.1, 1]);
  assert.equal(r.pixels.length, 2 * 2 * 3);
  assert.equal(r.pixels[0], 255); // AO=1 no canal R
  assert.equal(r.pixels[1], Math.round(0.75 * 255)); // Roughness no canal G
  assert.equal(r.pixels[2], Math.round(0.1 * 255)); // Metallic no canal B
  assert.throws(() => packORM({ roughness: 2 }), RangeError);
  assert.throws(() => packORM({ size: 0 }), RangeError);
});

test('skills: hdri-lighting-recipe é determinístico e o σ cresce com a roughness', () => {
  const a = lightingRecipe({ roughness: 0.5, lightCount: 8, seed: 57 });
  const b = lightingRecipe({ roughness: 0.5, lightCount: 8, seed: 57 });
  assert.deepEqual(a.lights, b.lights);
  assert.equal(a.lightCount, 8);
  assert.ok(a.lights.every((l) => Math.abs(Math.hypot(...l.direction) - 1) < 1e-6), 'direções normalizadas');
  const sigmas = a.env.mipSigmas.map((m) => m.sigma);
  for (let i = 1; i < sigmas.length; i++) assert.ok(sigmas[i] >= sigmas[i - 1], 'σ monotônico na roughness');
  assert.throws(() => lightingRecipe({ lightCount: 100 }), RangeError);
});

test('skills: gltf-optimization audita o barril e recomenda a cadeia G100', () => {
  const r = optimizePlan({ buffer: parseGlbOf('assets/SM_Barril_CIGKV.glb'), name: 'SM_Barril_CIGKV' });
  assert.equal(r.withinBudget, true);
  assert.equal(r.audit.ok, true);
  assert.equal(r.recommendedLods[0], 1592);
  assert.ok(r.suggestion.includes('nada a fazer'));
  const over = optimizePlan({ buffer: parseGlbOf('assets/SM_Barril_CIGKV.glb'), name: 'x', targetTris: 500 });
  assert.equal(over.withinBudget, false);
  assert.ok(over.suggestion.includes('decimar'));
});

// ── MCP (protocolo do W1, servidores da Studio) ──────────────────────────

test('mcp: núcleo genérico exige name/version/tools e responde o protocolo do W1', async () => {
  assert.throws(() => createMcpServer({ version: '1' }), TypeError);
  const s = createMcpServer({ name: 'x', version: '1', tools: [{ name: 't', inputSchema: {} }], callTool: async () => ({}) });
  const init = await s.handleMessage({ jsonrpc: '2.0', id: 1, method: 'initialize' }, {});
  assert.equal(init.result.protocolVersion, PROTOCOL_VERSION);
  assert.equal(init.result.serverInfo.name, 'x');
  assert.equal(await s.handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, {}), null);
  const bad = await s.handleMessage({ jsonrpc: '2.0', id: 2, method: 'método/estranho' }, {});
  assert.equal(bad.error.code, -32601);
  const call = await s.handleMessage({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 't' } }, {});
  assert.ok(call.result.content[0].text.includes('ok'));
});

const MCP_SERVERS = [
  ['forge-asset-mcp', createAssetServer],
  ['forge-scene-mcp', createSceneServer],
  ['forge-validate-mcp', createValidateServer],
];

for (const [label, factory] of MCP_SERVERS) {
  test(`mcp ${label}: handshake + tools/list + tools/call`, async () => {
    const s = factory();
    const ctx = { cwd: root };
    const init = await s.handleMessage({ jsonrpc: '2.0', id: 1, method: 'initialize' }, ctx);
    assert.equal(init.result.serverInfo.name, label);
    const tl = await s.handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, ctx);
    assert.ok(tl.result.tools.length >= 3, `${label} precisa de ≥ 3 tools`);
    assert.ok(tl.result.tools.every((t) => t.name.startsWith('studio_')), `tools do ${label} no namespace studio_`);
    const tool = tl.result.tools[0];
    const call = await s.handleMessage({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: tool.name, arguments: tool.name === 'studio_list_sources' ? {} : tool.name === 'studio_check_naming' ? { names: ['SM_X_LOD0'] } : tool.name === 'studio_blueprint_to_scene' ? { blueprint: { name: 'SM_Forge_McpTest', prompt: 'prop', seed: 1 } } : tool.name === 'studio_pack_orm' ? {} : {} } }, ctx);
    assert.equal(call.result.isError, undefined, `${tool.name} falhou: ${call.result.content?.[0]?.text}`);
    const rl = await s.handleMessage({ jsonrpc: '2.0', id: 4, method: 'resources/list' }, ctx);
    assert.ok(rl.result.resources.length >= 1);
  });
}

test('mcp: forge-validate-mcp executa skill e falha em skill inválida', async () => {
  const s = createValidateServer();
  const ctx = { cwd: root };
  const bad = await s.handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'studio_run_skill', arguments: { name: 'não-existe' } } }, ctx);
  assert.equal(bad.result.isError, true);
  const naming = await s.handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'studio_check_naming', arguments: { names: ['sem_prefixo', 'SM_Certo_LOD0'] } } }, ctx);
  const out = JSON.parse(naming.result.content[0].text);
  assert.equal(out.allOk, false);
  assert.ok(out.findings[0].issues[0].includes('SM_'));
});

test('mcp: forge-asset-mcp audita o barril com orçamento customizado', async () => {
  const s = createAssetServer();
  const ctx = { cwd: root };
  const call = await s.handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'studio_audit_glb', arguments: { path: 'assets/SM_Barril_CIGKV.glb', budgets: { trisLod0: 100 } } } }, ctx);
  const out = JSON.parse(call.result.content[0].text);
  assert.equal(out.ok, false, 'com teto 100 o barril deve falhar honestamente');
  assert.ok(out.errors.some((e) => e.includes('G100')));
});
