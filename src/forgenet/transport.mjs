// ForgeNet · transporte HTTP do coordenador de jobs.
// Qualquer máquina com Node vira nó worker apontando para a URL do
// coordenador — é assim que nós REAIS distribuídos entram (LAN ou internet).
// Honesto: o coordenador é central hoje; isto não é P2P permissionless.
import { createServer } from 'node:http';
import { JobCoordinator, JobWorker, createNodeIdentity, measureCapacity, runJob, signReceipt } from './jobs.mjs';

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > 64 * 1024 * 1024) reject(new Error('payload > 64MB')); else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}
const send = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };

export function createCoordinatorServer(coordinator = new JobCoordinator()) {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true, service: 'forgenet-coordinator', ...coordinator.stats() });
      if (req.method === 'POST' && url.pathname === '/nodes') { const b = await readBody(req); return send(res, 200, coordinator.registerNode(b)); }
      if (req.method === 'POST' && url.pathname === '/jobs') { const b = await readBody(req); const j = coordinator.submit(b); return send(res, 201, { id: j.id, status: j.status }); }
      if (req.method === 'POST' && url.pathname === '/claim') { const b = await readBody(req); return send(res, 200, { job: coordinator.claim(b.nodeId) }); }
      if (req.method === 'POST' && url.pathname === '/complete') { const b = await readBody(req); return send(res, 200, coordinator.complete(b.nodeId, b.jobId, b)); }
      if (req.method === 'GET' && url.pathname.startsWith('/jobs/')) {
        const job = coordinator.jobs.get(url.pathname.slice(6));
        return job ? send(res, 200, { id: job.id, status: job.status, receipt: job.receipt }) : send(res, 404, { error: 'job desconhecido' });
      }
      return send(res, 404, { error: 'rota desconhecida' });
    } catch (e) { return send(res, 400, { error: String(e.message || e) }); }
  });
  return { server, coordinator };
}

// Worker remoto: roda em OUTRA máquina/processo, fala só HTTP com o coordenador.
export class RemoteWorker {
  constructor({ coordinatorUrl, identity = createNodeIdentity(), capacity = null }) {
    if (!coordinatorUrl) throw new TypeError('coordinatorUrl obrigatória');
    this.base = coordinatorUrl.replace(/\/$/, '');
    this.identity = identity;
    this.capacity = capacity ?? measureCapacity();
  }
  async #post(path, body) {
    const r = await fetch(this.base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(`${path} -> HTTP ${r.status}`);
    return r.json();
  }
  async register() {
    return this.#post('/nodes', { nodeId: this.identity.nodeId, publicKeyPem: this.identity.publicKeyPem, capacity: this.capacity });
  }
  async workOnce() {
    const { job } = await this.#post('/claim', { nodeId: this.identity.nodeId });
    if (!job) return null;
    const { result, resultHash, execMs } = runJob(job);
    const receipt = { jobId: job.id, nodeId: this.identity.nodeId, resultHash, execMs };
    const signature = signReceipt(this.identity.privateKeyPem, receipt);
    return this.#post('/complete', { nodeId: this.identity.nodeId, jobId: job.id, result, resultHash, execMs, signature });
  }
  async drain(max = 1000) {
    let done = 0;
    while (done < max) { const r = await this.workOnce(); if (!r) break; if (r.accepted) done++; else break; }
    return done;
  }
}
export { JobWorker };
