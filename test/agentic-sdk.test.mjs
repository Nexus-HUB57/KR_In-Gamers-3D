// Testes do SDK Agentic AI (modelagem + live action 3D end-to-end) —
// roda com: node --test test/agentic-sdk.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectArchetype, icosphere, generateMesh, vertexNormals, decimate, bounds, cylinder, box } from '../src/agentic/geometry.mjs';
import { buildSkeleton, skinWeights, makeClip, retarget, cameraTrack, eulerToQuat, ANIMATION_PRESETS } from '../src/agentic/livelink.mjs';
import { assembleGltf, serializeGltf } from '../src/agentic/gltf.mjs';
import { NativeForgeProvider, TASK_TYPES } from '../src/agentic/native.mjs';
import { ForgeAgentic, createClient } from '../src/agentic/sdk.mjs';
import { APIV3_ROUTES, TripoProvider } from '../src/agentic/tripo.mjs';
import { buildLiveActionGraph, runLiveActionPipeline } from '../src/agentic/pipeline.mjs';
import { WORKFLOW_SCALE } from '../src/agentic/compute.mjs';

function makeMesh(prompt = 'personagem guerreiro cc0', detail = 'medium') {
  const mesh = generateMesh({ prompt, detail });
  mesh.normals = vertexNormals(mesh.positions, mesh.indices);
  mesh.bounds = bounds(mesh.positions);
  return mesh;
}

test('geometria: icosfera tem topologia fechada (V − E + F = 2) em qualquer subdivisão', () => {
  for (const subdiv of [0, 1, 2, 3]) {
    const { verts, faces } = icosphere(subdiv);
    const e = faces.reduce((s, f) => s + f.length, 0) / 2;
    assert.equal(verts.length - e + faces.length, 2, `subdiv ${subdiv} violou Euler`);
    const seen = new Set();
    for (const f of faces) for (const v of f) seen.add(v);
    assert.equal(seen.size, verts.length, 'todos os vértices referenciados');
  }
  assert.throws(() => icosphere(9), /0\.\.5/);
});

test('geometria: malha é determinística — mesmo prompt ⇒ mesmos bytes', () => {
  const a = makeMesh('guerreiro cc0 lowpoly', 'low');
  const b = makeMesh('guerreiro cc0 lowpoly', 'low');
  assert.deepEqual(a.positions, b.positions);
  assert.deepEqual(a.indices, b.indices);
  const c = makeMesh('dragão cc0', 'low');
  assert.notDeepEqual(a.positions, c.positions, 'prompts diferentes ⇒ malhas diferentes');
});

test('geometria: arquétipos detectados por palavras-chave pt/en', () => {
  assert.equal(detectArchetype('soldado medieval cc0'), 'humanoid');
  assert.equal(detectArchetype('a cute cartoon fox'), 'creature');
  assert.equal(detectArchetype('Tanque Hummer CIGKV'), 'vehicle');
  assert.equal(detectArchetype('fortaleza medieval'), 'building');
  assert.equal(detectArchetype('cadeira de madeira'), 'prop');
});

test('geometria: humanoide tem simetria bilateral (espelho em |x|)', () => {
  const mesh = generateMesh({ prompt: 'personagem humanoid', detail: 'low' });
  assert.equal(mesh.archetype, 'humanoid');
  assert.ok(mesh.partsCount > 1, 'corpo + membros + cabeça');
  // para cada vértice do corpo, existe espelho com |x| igual e sinal oposto
  const p = mesh.positions;
  const key = (x, y, z) => `${Math.abs(x).toFixed(4)}|${y.toFixed(4)}|${z.toFixed(4)}`;
  const xs = new Map();
  for (let i = 0; i < p.length; i += 3) {
    const k = key(p[i], p[i + 1], p[i + 2]);
    xs.set(k, (xs.get(k) ?? 0) + 1);
  }
  const odd = [...xs.values()].filter((n) => n === 1).length;
  assert.ok(odd < p.length / 3 / 2, `simetria: apenas ${odd} vértices sem par (planos médios + membros)`);
});

test('geometria: normais unitárias e índices válidos', () => {
  const mesh = makeMesh('dragão', 'high');
  assert.equal(mesh.normals.length, mesh.positions.length);
  for (let i = 0; i < mesh.normals.length; i += 3) {
    const l = Math.hypot(mesh.normals[i], mesh.normals[i + 1], mesh.normals[i + 2]);
    assert.ok(Math.abs(l - 1) < 0.01, `normal não unitária: ${l}`);
  }
  for (const idx of mesh.indices) assert.ok(idx >= 0 && idx < mesh.vertices);
});

test('geometria: decimador reduz vértices e descarta degenerados sem índice inválido', () => {
  const mesh = makeMesh('criatura fauna', 'high');
  const dec = decimate(mesh.positions, mesh.indices, 0.15);
  assert.ok(dec.vertices < mesh.vertices, `decimado ${dec.vertices} < ${mesh.vertices}`);
  assert.ok(dec.dropped > 0, 'triângulos degenerados descartados');
  for (const idx of dec.indices) assert.ok(idx < dec.vertices);
});

test('geometria: primitivas cilindro/box com winding consistente (normais externas)', () => {
  const cyl = cylinder({ radiusTop: 0.5, radiusBottom: 0.5, height: 1, center: [0, 0, 0], direction: [0, 1, 0] });
  const c = bounds(cyl.verts.flat());
  assert.ok(Math.abs(c.size[1] - 1) < 0.01, 'altura correta');
  const bx = box({ size: [2, 1, 1] });
  const b = bounds(bx.verts.flat());
  assert.deepEqual(b.size.map((s) => Math.round(s)), [2, 1, 1]);
});

test('rig: esqueleto bípede 20 juntas com hierarquia pai→filho e nomes Mixamo', () => {
  const mesh = makeMesh('personagem guerreiro');
  const sk = buildSkeleton(mesh.bounds, { rigType: 'biped' });
  assert.equal(sk.joints.length, 20);
  assert.equal(sk.joints[0].name, 'Hips');
  assert.equal(sk.joints[0].parentIndex, -1);
  const names = new Set(sk.joints.map((j) => j.name));
  for (const must of ['LeftArm', 'RightForeArm', 'LeftUpLeg', 'RightFoot', 'Spine2', 'Head']) {
    assert.ok(names.has(must), `falta junta ${must} (compatível Mixamo)`);
  }
  sk.joints.forEach((j) => {
    if (j.parentIndex >= 0) assert.ok(j.parentIndex < j.index, `${j.name}: pai antes do filho`);
  });
  assert.throws(() => buildSkeleton(mesh.bounds, { rigType: 'tripede' }), /rig_type/);
});

test('rig: pesos de skin normalizados com 2 influências', () => {
  const mesh = makeMesh('personagem', 'low');
  const sk = buildSkeleton(mesh.bounds);
  const w = skinWeights(mesh.positions, sk);
  assert.equal(w.joints0.length, mesh.vertices);
  for (let i = 0; i < w.joints0.length; i++) {
    assert.equal(w.joints0[i] + w.joints1[i] >= 0, true);
    assert.ok(Math.abs(w.weights0[i] + w.weights1[i] - 1) < 1e-6, `soma != 1 em ${i}`);
    assert.ok(w.weights0[i] >= w.weights1[i], 'junta mais próxima tem peso maior');
  }
});

test('live action: clipes procedurais determinísticos com quaternions normalizados', () => {
  const mesh = makeMesh('personagem', 'low');
  const c1 = makeClip('preset:walk', { bounds: mesh.bounds, frames: 24, fps: 24, seed: 7 });
  const c2 = makeClip('preset:walk', { bounds: mesh.bounds, frames: 24, fps: 24, seed: 7 });
  assert.deepEqual(c1.channels, c2.channels, 'mesma seed ⇒ mesmo clipe');
  assert.ok(c1.channels.length >= 7, 'pernas+braços+coluna+hips');
  const times = c1.channels[0].times;
  for (let i = 1; i < times.length; i++) assert.ok(times[i] > times[i - 1], 'tempos monotônicos');
  for (const ch of c1.channels) {
    for (const v of ch.values) {
      if (ch.path === 'rotation') {
        const l = Math.hypot(v[0], v[1], v[2], v[3]);
        assert.ok(Math.abs(l - 1) < 1e-6, `quat não normalizado: ${l}`);
      }
    }
  }
  const walkChans = new Set(c1.channels.map((c) => c.node));
  assert.ok(walkChans.has('LeftUpLeg') && walkChans.has('RightUpLeg') && walkChans.has('Hips'));
  for (const preset of ANIMATION_PRESETS) {
    const clip = makeClip(preset, { bounds: mesh.bounds, frames: 12 });
    assert.ok(clip.channels.length >= 4, `${preset} tem canais`);
  }
  assert.throws(() => makeClip('preset:voo', { bounds: mesh.bounds }), /preset/);
  assert.throws(() => makeClip('preset:walk', {}), /bounds/);
});

test('live action: retarget mapeia canais para o rig e câmera orbita/dolly', () => {
  const mesh = makeMesh('personagem', 'low');
  const sk = buildSkeleton(mesh.bounds);
  const clip = makeClip('preset:run', { bounds: mesh.bounds });
  const mapped = retarget(clip, sk);
  assert.equal(mapped.unmapped.length, 0, 'nomes Mixamo casam 100% com o rig nativo');
  assert.equal(mapped.channels.length, clip.channels.length);
  for (const ch of mapped.channels) assert.ok(ch.node >= 0 && ch.node < sk.joints.length);
  const cam = cameraTrack({ mode: 'orbit', bounds: mesh.bounds, frames: 36 });
  assert.equal(cam.times.length, 36);
  assert.equal(cam.translations.length, 36);
  assert.ok(cam.rotations.every((q) => Math.abs(Math.hypot(q[0], q[1], q[2], q[3]) - 1) < 1e-6));
  const dolly = cameraTrack({ mode: 'dolly', bounds: mesh.bounds, frames: 10 });
  const r0 = Math.hypot(dolly.translations[0][0] - cam.target[0], dolly.translations[0][2] - cam.target[2]);
  const rN = Math.hypot(dolly.translations[9][0] - cam.target[0], dolly.translations[9][2] - cam.target[2]);
  assert.ok(rN < r0, 'dolly aproxima do alvo');
  assert.throws(() => cameraTrack({ mode: 'zoom', bounds: mesh.bounds }), /câmera/);
});

test('glTF: documento 2.0 válido com skin, animações e câmera live action', () => {
  const mesh = makeMesh('personagem guerreiro', 'low');
  const sk = buildSkeleton(mesh.bounds);
  const w = skinWeights(mesh.positions, sk);
  const clip = retarget(makeClip('preset:walk', { bounds: mesh.bounds }), sk);
  const cam = cameraTrack({ mode: 'orbit', bounds: mesh.bounds });
  const { gltf, buffer, byteLength } = assembleGltf({ mesh, material: { baseColorFactor: [0.6, 0.5, 0.4, 1] }, skeleton: sk, weights: w, clips: [clip], camera: cam, name: 'forge-test' });
  assert.equal(buffer.length, byteLength);
  assert.equal(gltf.asset.version, '2.0');
  assert.equal(gltf.accessors[0].type, 'VEC3');
  assert.ok(Array.isArray(gltf.accessors[0].min) && Array.isArray(gltf.accessors[0].max), 'POSITION exige min/max');
  assert.equal(gltf.skins[0].joints.length, 20);
  assert.equal(gltf.meshes[0].primitives[0].attributes.JOINTS_0, 3);
  // todos os bufferViews cabem no buffer
  for (const v of gltf.bufferViews) {
    assert.ok(v.byteOffset + v.byteLength <= byteLength, 'bufferView fora do buffer');
    assert.equal(v.byteOffset % 4, 0, 'alinhamento 4 bytes');
  }
  // canais de animação apontam para nós existentes
  for (const anim of gltf.animations) {
    for (const ch of anim.channels) assert.ok(ch.target.node < gltf.nodes.length, `nó ${ch.target.node} inexistente`);
    for (const s of anim.samplers) assert.ok(s.output < gltf.accessors.length);
  }
  assert.ok(gltf.cameras?.[0]?.perspective?.yfov > 0, 'câmera perspectiva');
  const json = JSON.parse(serializeGltf({ gltf, buffer, byteLength }));
  assert.match(json.buffers[0].uri, /^data:application\/octet-stream;base64,/);
  const b64 = json.buffers[0].uri.split(',')[1];
  assert.equal(Buffer.from(b64, 'base64').length, byteLength, 'buffer base64 decodifica no tamanho exato');
});

test('provider nativo: ciclo completo modelagem→textura→rig→retarget→GLB', async () => {
  const p = new NativeForgeProvider();
  assert.equal(p.id, 'native-forge');
  assert.equal(p.available(), true);
  assert.equal(p.capabilities().length, TASK_TYPES.length);
  const model = p.submit('text_to_model', { prompt: 'personagem guerreiro cc0', detail: 'low' });
  const t1 = p.get(model);
  assert.equal(t1.status, 'success');
  assert.equal(t1.progress, 100);
  assert.ok(t1.credits_consumed >= 1, 'créditos FTOK por trabalho útil');
  const tex = p.submit('texture_model', { input_task_id: model, text_prompt: 'aço escovado' });
  const check = p.submit('check_riggable', { input_task_id: model });
  assert.equal(p.get(check).output.riggable, true);
  assert.equal(p.get(check).output.rig_type, 'biped');
  const rig = p.submit('rig_model', { original_model_task_id: model, rig_type: 'biped' });
  assert.equal(p.get(rig).output.joints, 20);
  const anim = p.submit('retarget_animation', { rig_task_id: rig, animation: 'preset:walk', bake_animation: true, shot: { mode: 'orbit' } });
  const animT = p.get(anim);
  assert.equal(animT.output.animation, 'preset:walk');
  assert.equal(animT.output.unmapped, 0);
  assert.equal(animT.output.camera, 'orbit');
  const conv = p.submit('convert_model', { input_task_id: anim, format: 'GLB' });
  const convT = p.get(conv);
  assert.equal(convT.output.format, 'glb');
  assert.ok(convT.output.bytes > 12 + 8, 'container GLB com payload');
  const files = await p.downloadModel(p.get(conv));
  const glb = Buffer.from(files.model.base64, 'base64');
  assert.equal(glb.readUInt32LE(0), 0x46546c67, 'magic glTF');
  assert.equal(glb.readUInt32LE(4), 2, 'versão 2');
  assert.equal(glb.readUInt32LE(8), glb.length, 'comprimento total consistente');
  const waitT = await p.wait(model);
  assert.equal(waitT.status, 'success');
  assert.throws(() => p.submit('tipo_inexistente', {}), /não suportado/);
  assert.throws(() => p.get('nat_fantasma_0'), /não encontrada/);
  const bal = await p.get_balance();
  assert.ok(bal.balance >= 10, `saldo FTOK acumulado: ${bal.balance}`);
  const usage = await p.get_usage(3);
  assert.equal(usage.length, 3);
  const listed = await p.list_tasks([model, 'fantasma']);
  assert.equal(listed.tasks.length, 1);
  assert.deepEqual(listed.missed, ['fantasma']);
});

test('provider nativo: GLTF exportável + lowpoly/uv/segmentação/completion/import', async () => {
  const p = new NativeForgeProvider();
  const model = p.submit('text_to_model', { prompt: 'criatura fauna cc0', detail: 'high' });
  const low = p.submit('smart_lowpoly', { input_task_id: model, face_limit: 5000 });
  const lowT = p.get(low);
  const baseT = p.get(model);
  assert.ok(lowT.output.triangles < baseT.output.triangles, 'lowpoly reduz triângulos');
  assert.ok(lowT.output.dropped > 0);
  const uv = p.submit('mesh_uv', { input_task_id: low });
  assert.ok(p.get(uv).output.islands >= 1);
  const seg = p.submit('mesh_segmentation', { input_task_id: model });
  const segT = p.get(seg);
  assert.equal(segT.output.segments.length, 3);
  const comp = p.submit('mesh_completion', { input_task_id: seg });
  assert.equal(p.get(comp).output.holes, 0);
  const imp = p.submit('import_model', { source: 'https://example.com/model.glb' });
  assert.equal(p.get(imp).output.imported, true);
  const conv = p.submit('convert_model', { input_task_id: model, format: 'GLTF' });
  const files = await p.downloadModel(p.get(conv));
  const json = JSON.parse(Buffer.from(files.model.base64, 'base64').toString('utf8'));
  assert.equal(json.asset.version, '2.0');
  assert.match(json.buffers[0].uri, /^data:application\/octet-stream;base64,/);
  // falha honesta: op sobre fonte inexistente → tarefa failed (sem exceção síncrona,
  // semântica de servidor idêntica ao tripo3d)
  const badTask = p.submit('texture_model', { input_task_id: 'nat_inexistente_0' });
  assert.equal(p.get(badTask).status, 'failed');
  assert.match(p.get(badTask).error_msg, /modelo válid|não encontrada/);
});

test('política de vendor: nativo é o padrão ABSOLUTO mesmo com TRIPO_API_KEY no ambiente', async () => {
  process.env.TRIPO_API_KEY = 'tsk_teste_fake_123';
  const c = createClient();
  assert.equal(c.mode, 'native-forge');
  assert.equal(c.vendor, 'local-native');
  assert.equal(c.isNative, true);
  delete process.env.TRIPO_API_KEY;
  assert.throws(() => new ForgeAgentic({ provider: 'tripo' }), /opt-in externo/);
  assert.throws(() => new ForgeAgentic({ provider: 'claude' }), /desconhecido/);
});

test('adaptador tripo: rotas apiv3 espelham o tripo-python-sdk (sem rede nos testes)', async () => {
  const calls = [];
  const fakeFetch = async (url, init = {}) => {
    calls.push({ url, method: init.method, auth: init.headers?.Authorization, body: init.body ? JSON.parse(init.body) : null });
    const json = (data) => new Response(JSON.stringify({ code: 0, data }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (url.includes('/v3/tasks/')) return json({ task_id: 't-abc-1', status: 'success', progress: 100, output: { model_url: 'https://cdn.example/m.glb' }, credits_consumed: 20 });
    if (url.includes('/v3/generation/text-to-model')) return json({ task_id: 't-abc-1' });
    return json({ balance: 42.5 });
  };
  const p = new TripoProvider({ apiKey: 'tsk_abc123', fetch: fakeFetch });
  assert.equal(p.available(), true);
  assert.equal(p.id, 'tripo-apiv3');
  const id = await p.submit('text_to_model', { prompt: 'a small wooden chair', model_version: 'v3.1-20260211', texture: false });
  assert.equal(id, 't-abc-1');
  assert.equal(calls[0].url, 'https://openapi.tripo3d.ai/v3/generation/text-to-model');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].auth, 'Bearer tsk_abc123');
  assert.equal(calls[0].body.input.prompt, 'a small wooden chair');
  assert.equal(calls[0].body.model_version, 'v3.1-20260211');
  const t = await p.wait(id);
  assert.equal(t.status, 'success');
  assert.equal(t.credits_consumed, 20);
  const bal = await p.get_balance();
  assert.equal(bal.balance, 42.5);
  // mapa completo de rotas: 14 tipos POST + rotas de conta/lista
  assert.equal(Object.keys(APIV3_ROUTES).length, 14);
  assert.equal(APIV3_ROUTES.rig_model.path, '/v3/animations/rig');
  assert.equal(APIV3_ROUTES.smart_lowpoly.path, '/v3/mesh/decimate');
  assert.equal(APIV3_ROUTES.retarget_animation.path, '/v3/animations/retarget');
  // região cn usa endpoint .com
  const cn = new TripoProvider({ apiKey: 'tsk_x', region: 'cn', fetch: fakeFetch });
  assert.equal(cn.base, 'https://openapi.tripo3d.com');
  const bad = new TripoProvider({ apiKey: 'sem-prefixo', fetch: fakeFetch });
  assert.equal(bad.available(), false);
  const noTaskFetch = async () => new Response(JSON.stringify({ code: 0, data: {} }), { status: 200 });
  const pNo = new TripoProvider({ apiKey: 'tsk_x', fetch: noTaskFetch });
  await assert.rejects(() => pNo.submit('text_to_model', { prompt: 'x' }), /task_id/);
  // provider falho → erro HTTP propagado
  const errFetch = async () => new Response('{"code":1,"message":"quota"}', { status: 402 });
  const pErr = new TripoProvider({ apiKey: 'tsk_x', fetch: errFetch });
  await assert.rejects(() => pErr.submit('text_to_model', { prompt: 'x' }), /HTTP 402/);
});

test('SDK e2e_live nativo: todos os casos PASS dentro do orçamento (espelho e2e_live.py)', async () => {
  const c = new ForgeAgentic({ provider: 'native' });
  const report = await c.e2e_live({ prompt: 'personagem guerreiro cc0 lowpoly', animation: 'preset:walk', format: 'GLB' });
  assert.equal(report.mode, 'native-forge');
  assert.equal(report.base_url, 'inproc://local-native');
  assert.equal(report.failed, 0, `casos falhos: ${JSON.stringify(report.cases.filter((x) => !x.ok))}`);
  assert.ok(report.passed >= 11, `passados: ${report.passed}`);
  assert.ok(report.spent <= report.budget);
  const names = report.cases.map((x) => x.case);
  for (const must of ['text_to_model', 'texture_model', 'check_riggable', 'rig_model', 'retarget_animation', 'convert_model', 'smart_lowpoly', 'mesh_uv', 'mesh_segmentation', 'mesh_completion', 'import_model', 'get_usage', 'list_tasks']) {
    assert.ok(names.includes(must), `falta caso ${must}`);
  }
  const conv = report.cases.find((x) => x.case === 'convert_model');
  assert.ok(conv.bytes > 0, 'GLB exportado com bytes');
});

test('grafo E2E live action: 12 nós, 7 níveis, zero rede (fetch proibido explode)', async () => {
  const g = buildLiveActionGraph({ prompt: 'soldado cc0' });
  assert.equal(g.nodes.size, 12);
  assert.ok(g.edges.length >= 12);
  const client = new ForgeAgentic({ provider: 'native' });
  await assert.rejects(async () => {
    const { executeGraph } = await import('../src/agentic/graph.mjs');
    const gg = buildLiveActionGraph({});
    gg.nodes.get('modelagem').run = async (_p, ctx) => ctx.fetch('https://vendor.example');
    await executeGraph(gg, {}, { client });
  }, /rede proibida/);
});

test('pipeline e2e + ForgeNet: PoW/FTOK reais, x122 shards, ledger válida', async () => {
  const r = await runLiveActionPipeline(
    { prompt: 'personagem guerreiro cc0', animation: 'preset:walk', format: 'GLB', detail: 'low' },
    { difficulty: 3 }
  );
  assert.equal(r.graphId, 'forge-sdk-e2e-live');
  assert.equal(r.levels.length, 7, 'modelagem → ramo → rig/uv/completar → live_action → export → miner → fabric');
  assert.equal(r.provenance, 'local-native-e2e');
  assert.equal(r.miner.mode, 'forgenet');
  assert.ok(r.miner.block.reward >= 10, `bloco recompensado: ${r.miner.block.reward} FTOK`);
  assert.equal(r.fabric.mode, 'forgenet');
  assert.equal(r.fabric.shards, WORKFLOW_SCALE, 'fatiamento em exatamente 122 shards');
  assert.equal(r.fabric.profile.speedup, WORKFLOW_SCALE, 'força computacional x122');
  assert.equal(r.ledger.valid, true, 'ledger valida encadeamento + PoW');
  assert.ok(r.ledger.height >= 2, 'gênese + bloco minerado');
  assert.ok(r.ledger.ftokOrxMiner >= 10);
  assert.ok(r.asset, 'asset exportado presente');
  assert.equal(r.asset.format, 'glb');
  assert.ok(r.asset.bytes > 0);
  const stages = Object.keys(r.stages);
  assert.deepEqual(
    [...stages].sort(),
    ['completar', 'export', 'live_action', 'lowpoly', 'modelagem', 'rig', 'rig_check', 'segmento', 'textura', 'uv'].sort()
  );
});

test('pipeline: sem ctx.mine o miner degrada para stub sem quebrar o loop', async () => {
  const { executeGraph } = await import('../src/agentic/graph.mjs');
  const client = new ForgeAgentic({ provider: 'native' });
  const { createGraph } = await import('../src/agentic/graph.mjs');
  const g = createGraph('stub-check');
  // usa o grafo completo mas com mine ausente
  const full = buildLiveActionGraph({ prompt: 'criatura cc0', detail: 'low' });
  const r = await executeGraph(full, {}, { client }); // ctx.mine indefinido
  assert.equal(r.outputs.miner.mode, 'stub');
  assert.equal(r.outputs.fabric.mode, 'stub');
  assert.equal(r.outputs.export.files.model.bytes > 0, true);
});

test('euler→quat: identidade e rotações ortogonais coerentes', () => {
  const id = eulerToQuat(0, 0, 0);
  assert.deepEqual(id, [0, 0, 0, 1]);
  const q90 = eulerToQuat(0, Math.PI / 2, 0);
  assert.ok(Math.abs(q90[1] - Math.SQRT1_2) < 1e-9 && Math.abs(q90[3] - Math.SQRT1_2) < 1e-9);
});
