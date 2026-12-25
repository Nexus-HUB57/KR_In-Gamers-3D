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

test('TOOLS exportadas: 10 ferramentas com inputSchema', () => {
  assert.equal(TOOLS.length, 10);
  for (const t of TOOLS) {
    assert.ok(t.inputSchema && t.description && t.name.startsWith('zforge_'));
    // convenção MCP 2025-11-25: nome de tool em [A-Za-z0-9_-]
    assert.match(t.name, /^[A-Za-z0-9_-]{1,128}$/);
  }
});

test('initialize: negociação de protocolo — sem pedido → vigente; com pedido suportado → ecoa', async () => {
  const r = await rpc('initialize', {});
  assert.equal(r.result.serverInfo.name, 'zforge3d');
  // STATELESS 2026-07-28 é o default; cliente antigo continua suportado
  assert.equal(r.result.protocolVersion, '2026-07-28');
  const old = await rpc('initialize', { protocolVersion: '2024-11-05' });
  assert.equal(old.result.protocolVersion, '2024-11-05', 'compat 2024-11-05 preservada');
  const mid = await rpc('initialize', { protocolVersion: '2025-11-25' });
  assert.equal(mid.result.protocolVersion, '2025-11-25');
  assert.ok(old.result.capabilities.tools);
});

test('server/discover: descoberta STATELESS em uma viagem (tools/resources/prompts + ttlMs/cacheScope)', async () => {
  const r = await rpc('server/discover', {});
  const d = r.result;
  assert.equal(d.protocolVersion, '2026-07-28');
  assert.equal(d.serverInfo.name, 'zforge3d');
  assert.equal(d.tools.items.length, 10);
  assert.equal(d.resources.items.length, 3);
  assert.equal(d.prompts.items.length, 1);
  for (const k of ['tools', 'resources', 'prompts']) {
    assert.equal(typeof d[k].ttlMs, 'number');
    assert.equal(typeof d[k].cacheScope, 'string');
    assert.ok(d[k].cacheScope.startsWith('zforge3d@'));
  }
});

test('listas: ttlMs + cacheScope no tools/list, resources/list e prompts/list (cache por versão)', async () => {
  for (const m of ['tools/list', 'resources/list', 'prompts/list']) {
    const r = await rpc(m, {});
    assert.equal(typeof r.result.ttlMs, 'number', m);
    assert.equal(typeof r.result.cacheScope, 'string', m);
  }
});

test('MRTR: spec_compile sem spec → input_required (não isError); re-call com $input compila', async () => {
  const r1 = await rpc('tools/call', { name: 'zforge_spec_compile', arguments: {} });
  const ir = r1.result.inputRequired;
  assert.ok(ir, 'input_required presente no RESULTADO');
  assert.equal(ir.tool, 'zforge_spec_compile');
  assert.ok(ir.prompt);
  assert.equal(ir.schema.type, 'object');
  assert.equal(r1.result.isError, undefined, 'não é Tool Execution Error');
  // continuação STATELESS: a própria requisição carrega o estado via $input
  const r2 = await rpc('tools/call', { name: 'zforge_spec_compile', arguments: { $input: snaptrap, out: 'dist/mrtr.glb' } });
  const out = payload(r2);
  assert.equal(out.saved, true);
  assert.ok(out.stats.tris > 0);
});

test('notifications: sem resposta (null)', async () => {
  assert.equal(await handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, ctx), null);
});

test('tools/list: 10 ferramentas', async () => {
  const r = await rpc('tools/list', {});
  assert.equal(r.result.tools.length, 10);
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

test('tools/call zforge_validate_gltf: asset nativo verde e lixo rejeitado', async () => {
  const r = await rpc('tools/call', { name: 'zforge_validate_gltf', arguments: { path: 'out/snaptrap.glb' } });
  const p = payload(r);
  assert.equal(p.valid, true, `erros: ${JSON.stringify(p.errors)}`);
  assert.ok(p.stats.tris > 0);

  // arquivo corrompido: assinatura trocada
  const { readFileSync: rf, writeFileSync: wf } = await import('node:fs');
  const buf = rf(join(TMP, 'out/snaptrap.glb'));
  buf.writeUInt32LE(0x00000000, 0);
  wf(join(TMP, 'out/lixo.glb'), buf);
  const bad = await rpc('tools/call', { name: 'zforge_validate_gltf', arguments: { path: 'out/lixo.glb' } });
  const pb = payload(bad);
  assert.equal(pb.valid, false);
  assert.ok(pb.errors[0].includes('contêiner'));
});

test('tools/call zforge_optimize_gltf: relatório ACMR + gravação válida', async () => {
  const r = await rpc('tools/call', {
    name: 'zforge_optimize_gltf',
    arguments: { path: 'out/snaptrap.glb', out: 'out/snaptrap-opt.glb' },
  });
  const p = payload(r);
  assert.ok(p.primitivesConsidered > 0);
  assert.equal(typeof p.primitivesOptimized, 'number');
  assert.ok(p.saved);
  assert.equal(p.bytesAfter, p.bytesBefore); // in-place: tamanho preservado

  // saída continua válida
  const v = await rpc('tools/call', { name: 'zforge_validate_gltf', arguments: { path: 'out/snaptrap-opt.glb' } });
  assert.equal(payload(v).valid, true);

  // saída continua inspecionável com os MESMOS contadores
  const insp = await rpc('tools/call', { name: 'zforge_gltf_inspect', arguments: { path: 'out/snaptrap-opt.glb' } });
  assert.equal(payload(insp).nodes, 25);
  assert.equal(payload(insp).tris, payload(await rpc('tools/call', { name: 'zforge_gltf_inspect', arguments: { path: 'out/snaptrap.glb' } })).tris);
});

test('tools/call zforge_texture_bake: cascata PBR expõe meta F0/IOR', async () => {
  const r = await rpc('tools/call', {
    name: 'zforge_texture_bake',
    arguments: { preset: 'iron', size: 32, cascade: true, ior: 1.5, out: 'dist/cascade' },
  });
  const p = payload(r);
  assert.equal(p.baked, 3);
  assert.equal(p.cascade.enabled, true);
  assert.equal(p.cascade.f0Dielectric, 0.04);
  assert.equal(p.cascade.ior, 1.5);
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
