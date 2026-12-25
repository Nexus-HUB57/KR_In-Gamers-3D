// ForgeNet jobs genuínos: worker executa, coordenador verifica por
// re-execução, recibo assinado, transporte HTTP com worker remoto.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JobCoordinator, JobWorker, createNodeIdentity, measureGlb, measureCapacity, runJob, signNodeProof, signedReceipt, sha256 } from '../src/forgenet/jobs.mjs';
import { createCoordinatorServer, RemoteWorker } from '../src/forgenet/transport.mjs';

// GLB mínimo válido: 1 mesh, 1 primitiva indexada com 6 índices = 2 triângulos.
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

test('measureGlb mede de verdade (2 tris, 4 vértices) e rejeita não-GLB', () => {
  const m = measureGlb(miniGlb());
  assert.equal(m.triangles, 2); assert.equal(m.vertices, 4); assert.equal(m.meshes, 1);
  assert.equal(m.sha256, sha256(miniGlb()));
  assert.throws(() => measureGlb(Buffer.from('roblox')), /não é GLB/);
});

test('capacidade é medida, não declarada', () => {
  const c = measureCapacity({ rounds: 200 });
  assert.ok(c.hashPerSec > 0 && c.measuredMs > 0);
});

test('fluxo completo: submit -> claim -> executa -> verifica -> done', () => {
  const coord = new JobCoordinator();
  const worker = new JobWorker().register(coord);
  const job = coord.submit({ type: 'asset.measure', payload: payload() });
  const r = worker.workOnce(coord);
  assert.equal(r.accepted, true);
  assert.equal(job.status, 'done');
  assert.equal(job.receipt.result.triangles, 2);
  assert.equal(job.receipt.verifiedBy, 're-execution');
  assert.equal(coord.stats().nodes[0].jobsDone, 1);
});

test('worker mentiroso (resultado forjado) é rejeitado e job volta pra fila', () => {
  const coord = new JobCoordinator();
  const liar = new JobWorker().register(coord);
  const job = coord.submit({ type: 'asset.measure', payload: payload() });
  const claimed = coord.claim(liar.identity.nodeId, signNodeProof(liar.identity, 'claim'));
  const fake = { triangles: 999999 };
  const { receipt, signature } = signedReceipt(liar.identity, { jobId: job.id, resultHash: sha256(JSON.stringify(fake)), execMs: 1 });
  const r = coord.complete(liar.identity.nodeId, job.id, { result: fake, ...receipt, signature });
  assert.equal(r.accepted, false);
  assert.equal(job.status, 'queued');
  assert.equal(coord.stats().nodes[0].jobsRejected, 1);
  // nó honesto pega o mesmo job e fecha
  const honest = new JobWorker().register(coord);
  assert.equal(honest.workOnce(coord).accepted, true);
  assert.equal(job.receipt.result.triangles, 2);
});

test('assinatura de outro nó não passa', () => {
  const coord = new JobCoordinator();
  const a = new JobWorker().register(coord);
  const job = coord.submit({ type: 'asset.hash', payload: payload() });
  coord.claim(a.identity.nodeId, signNodeProof(a.identity, 'claim'));
  const { result, resultHash, execMs } = runJob(job);
  const stranger = createNodeIdentity();
  const { receipt, signature } = signedReceipt({ ...stranger, nodeId: a.identity.nodeId }, { jobId: job.id, resultHash, execMs });
  const r = coord.complete(a.identity.nodeId, job.id, { result, ...receipt, signature });
  assert.equal(r.accepted, false);
});

test('lease expirado devolve job para outro nó', () => {
  let now = Date.now();
  const coord = new JobCoordinator({ leaseMs: 100, now: () => now });
  const a = new JobWorker().register(coord); const b = new JobWorker().register(coord);
  const job = coord.submit({ type: 'asset.hash', payload: payload() });
  assert.equal(coord.claim(a.identity.nodeId, signNodeProof(a.identity, 'claim', { timestamp: now })).id, job.id);
  assert.equal(coord.claim(b.identity.nodeId, signNodeProof(b.identity, 'claim', { timestamp: now })), null);
  now += 200;
  assert.equal(coord.claim(b.identity.nodeId, signNodeProof(b.identity, 'claim', { timestamp: now })).id, job.id);
});

test('budget: dentro e fora do orçamento', () => {
  const coord = new JobCoordinator(); const w = new JobWorker().register(coord);
  const ok = coord.submit({ type: 'asset.budget', payload: { ...payload(), budgetTriangles: 3500 } });
  const no = coord.submit({ type: 'asset.budget', payload: { ...payload(), budgetTriangles: 1 } });
  w.drain(coord);
  assert.equal(ok.receipt.result.withinBudget, true);
  assert.equal(no.receipt.result.withinBudget, false);
});

test('transporte HTTP: worker remoto (outro processo lógico) fecha job do Studio', async () => {
  const { server, coordinator } = createCoordinatorServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    const submit = await fetch(url + '/jobs', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'asset.measure', payload: payload() }) }).then((r) => r.json());
    const remote = new RemoteWorker({ coordinatorUrl: url });
    await remote.register();
    assert.equal(await remote.drain(), 1);
    const got = await fetch(`${url}/jobs/${submit.id}`).then((r) => r.json());
    assert.equal(got.status, 'done');
    assert.equal(got.receipt.result.triangles, 2);
    assert.equal(got.receipt.nodeId, remote.identity.nodeId);
    const health = await fetch(url + '/health').then((r) => r.json());
    assert.equal(health.jobs.done, 1);
    assert.equal(health.nodes.length, 1);
  } finally { server.close(); }
});
