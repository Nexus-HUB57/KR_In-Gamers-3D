// ZFORGE 3D — Testes: servidor MCP (JSON-RPC, tools, resources, prompts)
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { handleMessage, makeCtx, TOOLS } from '../src/mcp/server.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const TMP = mkdtempSync(join(tmpdir(), 'zforge-mcp-'));
const ctx = makeCtx({ cwd: TMP });
const snaptrap = JSON.parse(readFileSync(fileURLToPath(new URL('../examples/snaptrap.spec.json', import.meta.url)), 'utf8'));

const rpc = (method, params) => handleMessage({ jsonrpc: '2.0', id: 1, method, params }, ctx);
const payload = (res) => JSON.parse(res.result.content[0].text);

test('TOOLS exportadas: 8 ferramentas com inputSchema', () => {
  assert.equal(TOOLS.length, 8);
  for (const t of TOOLS) assert.ok(t.inputSchema && t.description && t.name.startsWith('zforge_'));
});

test('initialize: protocolo MCP e serverInfo', async () => {
  const r = await rpc('initialize', {});
  assert.equal(r.result.serverInfo.name, 'zforge3d');
  assert.equal(r.result.protocolVersion, '2024-11-05');
  assert.ok(r.result.capabilities.tools);
});

test('notifications: sem resposta (null)', async () => {
  assert.equal(await handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, ctx), null);
});

test('tools/list: 8 ferramentas', async () => {
  const r = await rpc('tools/list', {});
  assert.equal(r.result.tools.length, 8);
});

test('tools/call zforge_validate: spec válida e inválida', async () => {
  const ok = await rpc('tools/call', { name: 'zforge_validate', arguments: { spec: snaptrap } });
  assert.equal(payload(ok).valid, true);
  const bad = await rpc('tools/call', { name: 'zforge_validate', arguments: { spec: { name: 'x', parts: [] } } });
  assert.equal(payload(bad).valid, false);
  assert.ok(payload(bad).errors.length > 0);
});

test('tools/call zforge_spec_compile: compila e grava GLB', async () => {
  const r = await rpc('tools/call', {
    name: 'zforge_spec_compile',
    arguments: { spec: snaptrap, out: 'out/snaptrap.glb' },
  });
  const p = payload(r);
  assert.equal(p.saved, true);
  assert.ok(p.stats.bytes > 4000);
  assert.equal(p.stats.nodes, 25);

  const insp = await rpc('tools/call', { name: 'zforge_gltf_inspect', arguments: { path: 'out/snaptrap.glb' } });
  assert.equal(payload(insp).nodes, 25);
});

test('tools/call com erro interno: isError true, sem crash', async () => {
  const r = await rpc('tools/call', { name: 'zforge_spec_compile', arguments: { spec: { parts: [{ id: 'a', shape: { type: 'caju' } }], name: 'bad' } } });
  assert.equal(r.result.isError, true);
  assert.ok(payload(r).error.includes('shape'));
});

test('ferramenta desconhecida: isError amigável', async () => {
  const r = await rpc('tools/call', { name: 'zforge_nada', arguments: {} });
  assert.equal(r.result.isError, true);
});

test('tools/call zforge_rag_query: consulta o corpus nativo', async () => {
  const r = await rpc('tools/call', { name: 'zforge_rag_query', arguments: { query: 'como funciona metallic e roughness no gltf convenção ORM', k: 2 } });
  const p = payload(r);
  assert.ok(p.context.startsWith('CONTEXTO RECUPERADO'));
  assert.ok(p.chunks >= 20);
  assert.ok(p.sources[0].source.includes('pbr'), `top1: ${p.sources[0].source}`);
});

test('tools/call zforge_material_presets e zforge_primitives_catalog', async () => {
  const pres = payload(await rpc('tools/call', { name: 'zforge_material_presets', arguments: {} }));
  assert.ok(pres.length >= 15);
  const cat = payload(await rpc('tools/call', { name: 'zforge_primitives_catalog', arguments: {} }));
  assert.ok(cat.shapes.sphere && cat.shapes.lathe && cat.shapes.pivot);
  assert.ok(cat.modifiers.includes('displace'));
  assert.deepEqual(cat.animModes, ['pulse', 'sin', 'loop']);
});

test('resources: schema, presets e knowledge', async () => {
  const list = await rpc('resources/list', {});
  assert.equal(list.result.resources.length, 3);
  const schema = await rpc('resources/read', { uri: 'zforge://schema' });
  const parsed = JSON.parse(schema.result.contents[0].text);
  assert.equal(parsed.title, 'ZFORGE 3D AssetSpec v1');
  const know = await rpc('resources/read', { uri: 'zforge://knowledge' });
  const idx = JSON.parse(know.result.contents[0].text);
  assert.ok(idx.length >= 20);
  assert.equal(await (await rpc('resources/read', { uri: 'zforge://nada' })).error.code, -32602);
});

test('prompts: asset-authoring injeta a descrição', async () => {
  const list = await rpc('prompts/list', {});
  assert.equal(list.result.prompts[0].name, 'asset-authoring');
  const got = await rpc('prompts/get', { name: 'asset-authoring', arguments: { description: 'uma planta carnívora' } });
  assert.ok(got.result.messages[0].content.text.includes('planta carnívora'));
  assert.ok(got.result.messages[0].content.text.includes('AssetSpec'));
});

test('método desconhecido: -32601', async () => {
  const r = await rpc('blabla', {});
  assert.equal(r.error.code, -32601);
});

test.after(() => { try { rmSync(TMP, { recursive: true, force: true }); } catch {} });
