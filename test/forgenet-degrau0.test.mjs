// Degrau 0 (auditoria 2026-12-25): identidade amarrada à chave + prova de
// posse, auth/bind do coordenador HTTP, poison job, syncFrom forjado,
// Studio (escape/CSP/selo/feed/assinatura), budget LOD0, persistência, MCP.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  JobCoordinator, JobWorker, createNodeIdentity, nodeIdFromPublicKeyPem,
  signNodeProof, signedReceipt, verifyReceipt, runJob, sha256,
} from '../src/forgenet/jobs.mjs';
import { createCoordinatorServer, RemoteWorker } from '../src/forgenet/transport.mjs';
import { ForgeFullNode } from '../src/forgenet/node.mjs';
import { blockHash } from '../src/forgenet/ledger.mjs';
import { createAssetServer } from '../src/mcp/servers.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
function miniGlb() {
  const gltf = { asset: { version: '2.0' }, meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: [{ count: 4 }, { count: 6 }], materials: [{}] };
  const json = Buffer.from(JSON.stringify(gltf));
  const pad = (4 - (json.length % 4)) % 4;
  const chunk = Buffer.concat([json, Buffer.alloc(pad, 0x20)]);
  const head = Buffer.alloc(20);
  head.write('glTF', 0, 'ascii'); head.writeUInt32LE(2, 4);
  head.writeUInt32LE(20 + chunk.length, 8); head.writeUInt32LE(chunk.length, 12);
  head.write('JSON', 16, 'ascii');
  return Buffer.concat([head, chunk]);
}
const payload = () => ({ file: 'mini.glb', dataB64: miniGlb().toString('base64') });
const register = (coord, identity, capacity = null) => {
  const { nonce } = coord.issueChallenge();
  return coord.registerNode({ nodeId: identity.nodeId, publicKeyPem: identity.publicKeyPem, capacity,
    proof: signNodeProof(identity, 'register', { nonce }) });
};

// --- 2. identidade ---
test('identidade: nodeId é hash da chave; id livre ou de outra chave é recusado', () => {
  const id = createNodeIdentity();
  assert.equal(nodeIdFromPublicKeyPem(id.publicKeyPem), id.nodeId);
  const coord = new JobCoordinator();
  const { nonce } = coord.issueChallenge();
  assert.throws(() => coord.registerNode({ nodeId: 'node-qualquer', publicKeyPem: id.publicKeyPem,
    proof: signNodeProof(id, 'register', { nonce }) }), /não corresponde/);
  assert.throws(() => coord.registerNode({ nodeId: id.nodeId, publicKeyPem: 'não é pem',
    proof: { nonce: 'x', timestamp: Date.now(), signature: 'AA==' } }), /chave pública/);
});

test('identidade: sem prova de posse ou com prova de outra chave não registra; nonce não repete', () => {
  const coord = new JobCoordinator();
  const id = createNodeIdentity(); const other = createNodeIdentity();
  assert.throws(() => coord.registerNode({ nodeId: id.nodeId, publicKeyPem: id.publicKeyPem }), /prova de posse/);
  const { nonce } = coord.issueChallenge();
  assert.throws(() => coord.registerNode({ nodeId: id.nodeId, publicKeyPem: id.publicKeyPem,
    proof: signNodeProof(other, 'register', { nonce }) }), /prova de posse/);
  // nonce consumido na tentativa falha? não: prova válida com o mesmo nonce ainda entra uma vez
  const proof = signNodeProof(id, 'register', { nonce });
  coord.registerNode({ nodeId: id.nodeId, publicKeyPem: id.publicKeyPem, proof });
  assert.throws(() => coord.registerNode({ nodeId: id.nodeId, publicKeyPem: id.publicKeyPem, proof }), /prova de posse|nonce/);
});

test('identidade: re-registro legítimo não zera reputação; sobrescrita por atacante é impossível', () => {
  const coord = new JobCoordinator();
  const victim = new JobWorker().register(coord);
  coord.submit({ type: 'asset.hash', payload: payload() });
  assert.equal(victim.workOnce(coord).accepted, true);
  assert.equal(coord.stats().nodes[0].jobsDone, 1);
  const attacker = createNodeIdentity();
  // atacante tentando assumir o nodeId da vítima com a própria chave: id não bate com a chave
  const { nonce } = coord.issueChallenge();
  assert.throws(() => coord.registerNode({ nodeId: victim.identity.nodeId, publicKeyPem: attacker.publicKeyPem,
    proof: signNodeProof(attacker, 'register', { nonce }) }), /não corresponde/);
  // vítima re-registra (restart) com prova: contadores preservados
  register(coord, victim.identity);
  assert.equal(coord.stats().nodes.find((n) => n.nodeId === victim.identity.nodeId).jobsDone, 1);
});

test('claim exige prova assinada do próprio nó (string não basta)', () => {
  const coord = new JobCoordinator();
  const a = new JobWorker().register(coord);
  const impostor = createNodeIdentity();
  coord.submit({ type: 'asset.hash', payload: payload() });
  assert.throws(() => coord.claim(a.identity.nodeId), /prova/);
  assert.throws(() => coord.claim(a.identity.nodeId,
    signNodeProof({ ...impostor, nodeId: a.identity.nodeId }, 'claim')), /prova/);
  const job = coord.claim(a.identity.nodeId, signNodeProof(a.identity, 'claim'));
  assert.equal(job.claimedBy, a.identity.nodeId);
});

test('recibo tem timestamp+nonce, replay é recusado e lease expirado não completa', () => {
  let now = Date.now();
  const coord = new JobCoordinator({ leaseMs: 100, now: () => now });
  const w = new JobWorker().register(coord);
  const job = coord.submit({ type: 'asset.hash', payload: payload() });
  coord.claim(w.identity.nodeId, signNodeProof(w.identity, 'claim', { timestamp: now }));
  const { result, resultHash, execMs } = runJob(job);
  const { receipt, signature } = signedReceipt(w.identity, { jobId: job.id, resultHash, execMs, timestamp: now });
  assert.ok(receipt.timestamp === now && receipt.nonce);
  now += 200; // lease expirou
  const late = coord.complete(w.identity.nodeId, job.id, { result, ...receipt, signature });
  assert.equal(late.accepted, false); assert.match(late.reason, /lease/);
  assert.equal(job.status, 'queued');
  // novo claim + mesmo recibo (nonce já visto) não passa
  coord.claim(w.identity.nodeId, signNodeProof(w.identity, 'claim', { timestamp: now }));
  const replay = coord.complete(w.identity.nodeId, job.id, { result, ...receipt, signature });
  assert.equal(replay.accepted, false);
  // recibo fresco fecha
  const fresh = signedReceipt(w.identity, { jobId: job.id, resultHash, execMs, timestamp: now });
  assert.equal(coord.complete(w.identity.nodeId, job.id, { result, ...fresh.receipt, signature: fresh.signature }).accepted, true);
  assert.equal(job.receipt.timestamp, now); assert.ok(job.receipt.nonce);
});

// --- 3. poison ---
test('submit valida schema/tipo/tamanho/GLB: poison não entra na fila', () => {
  const coord = new JobCoordinator({ maxPayloadBytes: 4096 });
  assert.throws(() => coord.submit({ type: 'asset.measure', payload: { dataB64: Buffer.from('veneno').toString('base64') } }), /payload inválido/);
  assert.throws(() => coord.submit({ type: 'asset.hash', payload: {} }), /dataB64/);
  assert.throws(() => coord.submit({ type: 'asset.hash', payload: { dataB64: 'não-é-base64!!' } }), /base64/);
  assert.throws(() => coord.submit({ type: 'asset.hash', payload: { dataB64: Buffer.alloc(8192).toString('base64') } }), /excede/);
  assert.throws(() => coord.submit({ type: 'asset.budget', payload: payload() }), /budgetTriangles/);
  assert.throws(() => coord.submit({ type: 'asset.budget', payload: { ...payload(), budgetTriangles: -1 } }), /budgetTriangles/);
  assert.throws(() => coord.submit({ type: 'asset.hash', payload: { ...payload(), extra: 1 } }), /campo não permitido/);
  assert.equal(coord.stats().jobs.queued, 0);
});

test('worker não morre com job inválido: erro contabilizado, teto de tentativas, fila anda', () => {
  const coord = new JobCoordinator();
  const w = new JobWorker().register(coord);
  const poison = coord.submit({ type: 'asset.measure', payload: payload() });
  poison.payload = { dataB64: Buffer.from('veneno').toString('base64') }; // corrompido pós-submit
  const good = coord.submit({ type: 'asset.hash', payload: payload() });
  const done = w.drain(coord);
  assert.equal(done, 1);
  assert.equal(good.status, 'done');
  assert.equal(poison.status, 'failed');
  assert.ok(poison.attempts >= 3);
  const node = coord.stats().nodes[0];
  assert.ok(node.jobsFailed >= 3, `jobsFailed=${node.jobsFailed}`);
  assert.equal(coord.stats().jobs.failed, 1);
});

// --- 4. syncFrom ---
const ONION_A = 'a'.repeat(56) + '.onion'; const ONION_B = 'b'.repeat(56) + '.onion';
function forgedNode(reward, { grindPow = false, difficulty = 2 } = {}) {
  const a = new ForgeFullNode({ id: 'a', onion: ONION_A, flops: 1, difficulty });
  const block = { index: 1, prevHash: a.ledger.chain[0].hash, timestamp: Date.now(), tasks: [], nonce: 0, miner: 'atacante', reward };
  block.hash = blockHash(block);
  if (grindPow) { while (!block.hash.startsWith('0'.repeat(difficulty))) { block.nonce++; block.hash = blockHash(block); } }
  a.ledger.chain.push(block);
  return a;
}
test('syncFrom rejeita cadeia forjada (reward inflado, sem PoW, PoW com reward errado, difficulty rebaixada)', () => {
  const b = () => new ForgeFullNode({ id: 'b', onion: ONION_B, flops: 1, difficulty: 2 });
  assert.equal(b().syncFrom(forgedNode(999999)), false);
  assert.equal(b().syncFrom(forgedNode(999999, { grindPow: true })), false, 'reward fora da regra mesmo com PoW');
  const low = forgedNode(0, { grindPow: true, difficulty: 0 });
  // bloco com hash válido mas sem PoW da dificuldade local (2)
  if (!low.ledger.chain[1].hash.startsWith('00')) assert.equal(b().syncFrom(low), false);
  const honest = new ForgeFullNode({ id: 'a', onion: ONION_A, flops: 1, difficulty: 2 });
  honest.submitTask({ type: 'render', payload: { x: 1 } }); honest.mineBatch();
  const target = b();
  assert.equal(target.syncFrom(honest), true);
  assert.equal(target.ledger.balance('a'), 1);
});

// --- 1. HTTP auth/bind/rate ---
async function withServer(opts, fn) {
  const { server, coordinator } = createCoordinatorServer(new JobCoordinator(), opts);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try { return await fn(`http://127.0.0.1:${server.address().port}`, coordinator, server); }
  finally { server.close(); }
}
const post = (url, path, body, headers = {}) => fetch(url + path, { method: 'POST',
  headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

test('HTTP: com token, sem/com token errado é 401 em tudo; health público não vaza stats', async () => {
  await withServer({ token: 'segredo-teste' }, async (url) => {
    assert.equal((await post(url, '/jobs', { type: 'asset.hash', payload: payload() })).status, 401);
    assert.equal((await post(url, '/jobs', { type: 'asset.hash', payload: payload() }, { authorization: 'Bearer errado' })).status, 401);
    assert.equal((await post(url, '/claim', { nodeId: 'x' })).status, 401);
    assert.equal((await fetch(url + '/jobs/job-x')).status, 401);
    const health = await fetch(url + '/health').then((r) => r.json());
    assert.equal(health.ok, true); assert.equal(health.nodes, undefined);
    const okRes = await post(url, '/jobs', { type: 'asset.hash', payload: payload() }, { authorization: 'Bearer segredo-teste' });
    assert.equal(okRes.status, 201);
    const remote = new RemoteWorker({ coordinatorUrl: url, token: 'segredo-teste' });
    await remote.register();
    assert.equal(await remote.drain(), 1);
    const noToken = new RemoteWorker({ coordinatorUrl: url, token: 'errado' });
    await assert.rejects(() => noToken.register(), /401/);
  });
});

test('HTTP: bind padrão é 127.0.0.1; 0.0.0.0 sem token é recusado, com token é explícito', async () => {
  const a = createCoordinatorServer(new JobCoordinator(), {});
  await new Promise((r) => a.server.listen(0, r));
  assert.equal(a.server.address().address, '127.0.0.1');
  a.server.close();
  const b = createCoordinatorServer(new JobCoordinator(), {});
  assert.throws(() => b.server.listen(0, '0.0.0.0'), /token/);
  const c = createCoordinatorServer(new JobCoordinator(), { token: 'x' });
  await new Promise((r) => c.server.listen(0, '0.0.0.0', r));
  assert.equal(c.server.address().address, '0.0.0.0');
  c.server.close();
});

test('HTTP: rate limit básico responde 429', async () => {
  await withServer({ rateLimit: { windowMs: 60_000, max: 3 } }, async (url) => {
    let last;
    for (let i = 0; i < 5; i++) last = await fetch(url + '/health');
    assert.equal(last.status, 429);
  });
});

test('HTTP: poison pós-submit não mata worker remoto nem trava a fila', async () => {
  await withServer({}, async (url, coordinator) => {
    const poison = coordinator.submit({ type: 'asset.measure', payload: payload() });
    poison.payload = { dataB64: Buffer.from('veneno').toString('base64') };
    coordinator.submit({ type: 'asset.hash', payload: payload() });
    const remote = new RemoteWorker({ coordinatorUrl: url });
    await remote.register();
    assert.equal(await remote.drain(), 1);
    assert.equal(poison.status, 'failed');
  });
});

// --- 5. budget LOD0 / Studio / feed ---
test('budget compara LOD0 com o teto (Apache real dentro de 3500; soma LODs reportada à parte)', () => {
  const glb = readFileSync(join(root, 'assets/SM_Apache.glb'));
  const { result } = runJob({ type: 'asset.budget', payload: { file: 'SM_Apache.glb', dataB64: glb.toString('base64'), budgetTriangles: 3500 } });
  assert.ok(result.trianglesTotalLods > 3500, `soma=${result.trianglesTotalLods}`);
  assert.ok(result.trianglesLod0 <= 3500, `lod0=${result.trianglesLod0}`);
  assert.equal(result.withinBudget, true);
  assert.ok(Array.isArray(result.trisByLod) && result.trisByLod[0] === result.trianglesLod0);
});

test('Studio: CSP, escape de HTML, selo local/data e estado vazio honesto do feed', () => {
  const html = readFileSync(join(root, 'panel/studio.html'), 'utf8');
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /const esc =/);
  assert.match(html, /local · 0 nós externos/);
  assert.match(html, /feed ausente/);
  // nenhum innerHTML interpolando dado sem esc(): toda interpolação em template de innerHTML passa por esc(
  for (const line of html.split('\n').filter((l) => l.includes('innerHTML'))) {
    for (const m of line.matchAll(/\$\{([^}]*)\}/g)) {
      assert.ok(m[1].startsWith('esc(') || m[1].includes('esc(') || /^\d+$/.test(m[1].trim()),
        `interpolação sem escape: ${line.trim()}`);
    }
  }
});

test('feed do Studio existe no repo, é local datado e assinatura do recibo verifica', () => {
  const feed = JSON.parse(readFileSync(join(root, 'panel/forgenet-studio-feed.json'), 'utf8'));
  assert.equal(feed.scope, 'local');
  assert.equal(feed.externalNodes, 0);
  assert.ok(!Number.isNaN(Date.parse(feed.generatedAt)));
  assert.ok(feed.results.length > 0);
  for (const r of feed.results) {
    assert.equal(r.status, 'done');
    assert.ok(r.signature && r.publicKeyPem && r.receipt?.nonce && r.receipt?.timestamp,
      `resultado sem assinatura/recibo: ${r.file} ${r.type}`);
    assert.equal(verifyReceipt(r.publicKeyPem, r.receipt, r.signature), true);
    assert.equal(r.receipt.resultHash, r.resultHash);
    if (r.type === 'asset.budget') assert.equal(typeof r.result.trianglesLod0, 'number');
  }
});

// --- persistência + MCP ---
test('persistência: serialize/deserialize preserva recibos/contadores e devolve claim à fila', () => {
  const coord = new JobCoordinator();
  const w = new JobWorker().register(coord);
  const done = coord.submit({ type: 'asset.hash', payload: payload() });
  const pending = coord.submit({ type: 'asset.hash', payload: payload() });
  assert.equal(w.workOnce(coord).accepted, true);
  coord.claim(w.identity.nodeId, signNodeProof(w.identity, 'claim')); // claim sem completar
  const restored = JobCoordinator.deserialize(JSON.parse(JSON.stringify(coord.serialize())));
  assert.equal(restored.jobs.get(done.id).status, 'done');
  assert.ok(restored.jobs.get(done.id).receipt.signature);
  assert.equal(restored.jobs.get(pending.id).status, 'queued');
  assert.equal(restored.stats().nodes[0].jobsDone, 1);
  const w2 = new JobWorker({ identity: w.identity });
  assert.equal(w2.workOnce(restored).accepted, true);
});

test('MCP: resolveAssetPath não lê fora do repo', async () => {
  const s = createAssetServer();
  const ctx = { cwd: root };
  const call = (path) => s.handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: { name: 'studio_audit_glb', arguments: { path } } }, ctx);
  assert.equal((await call('/etc/hostname')).result.isError, true);
  assert.equal((await call('../../etc/hostname')).result.isError, true);
  assert.equal((await call('assets/SM_Barril_CIGKV.glb')).result.isError, undefined);
});
