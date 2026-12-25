// ForgeNet · transporte HTTP do coordenador de jobs.
// Qualquer máquina com Node vira nó worker apontando para a URL do
// coordenador — é assim que nós REAIS distribuídos entram (LAN ou internet).
// Honesto: o coordenador é central hoje; isto não é P2P permissionless.
//
// Degrau 0 (auditoria 2026-12-25): bind padrão 127.0.0.1 — escutar fora do
// loopback (0.0.0.0/LAN) exige token explícito (FORGENET_TOKEN no ambiente
// ou opção `token`); com token, toda rota (menos /health mínimo) exige
// Authorization: Bearer com comparação timing-safe; rate limit por IP;
// corpo com teto. HTTP puro: token em rede aberta exige TLS/reverse proxy
// na frente — não expor direto à internet.
import { createServer } from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { JobCoordinator, JobWorker, createNodeIdentity, measureCapacity, runJob, signNodeProof, signedReceipt } from './jobs.mjs';

const MAX_BODY_BYTES = 24 * 1024 * 1024; // payload teto 16MB em base64 + margem
const LOOPBACK = new Set(['127.0.0.1', '::1', 'localhost']);

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0; let over = false;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY_BYTES) { over = true; chunks.length = 0; }
      else if (!over) chunks.push(c);
    });
    req.on('end', () => {
      if (over) return reject(Object.assign(new Error('corpo excede o teto'), { status: 413 }));
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch { reject(Object.assign(new Error('JSON inválido'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}
const send = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };

// Comparação timing-safe: hash dos dois lados p/ comprimento fixo.
function tokenOk(expected, header) {
  if (!expected) return true;
  const given = typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : '';
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return given.length > 0 && timingSafeEqual(a, b);
}

export function createCoordinatorServer(coordinator = new JobCoordinator(), {
  token = process.env.FORGENET_TOKEN || null,
  rateLimit = { windowMs: 60_000, max: 600 },
  onMutate = null,
} = {}) {
  const hits = new Map(); // ip -> {windowStart, count}
  const rateOk = (ip) => {
    const now = Date.now();
    const h = hits.get(ip);
    if (!h || now - h.windowStart >= rateLimit.windowMs) { hits.set(ip, { windowStart: now, count: 1 }); return true; }
    h.count++;
    return h.count <= rateLimit.max;
  };

  const server = createServer(async (req, res) => {
    try {
      if (!rateOk(req.socket.remoteAddress ?? '?')) return send(res, 429, { error: 'rate limit excedido' });
      const url = new URL(req.url, 'http://localhost');
      const authed = tokenOk(token, req.headers.authorization);
      if (req.method === 'GET' && url.pathname === '/health') {
        // Público só o mínimo; stats/nós só com token (ou loopback sem token).
        return send(res, 200, authed
          ? { ok: true, service: 'forgenet-coordinator', auth: token ? 'token' : 'loopback-sem-token', ...coordinator.stats() }
          : { ok: true, service: 'forgenet-coordinator' });
      }
      if (!authed) return send(res, 401, { error: 'token ausente ou inválido' });
      if (req.method === 'POST' && url.pathname === '/challenge') return send(res, 200, coordinator.issueChallenge());
      if (req.method === 'POST' && url.pathname === '/nodes') {
        const b = await readBody(req); const n = coordinator.registerNode(b); onMutate?.();
        return send(res, 200, { nodeId: n.nodeId, capacity: n.capacity, jobsDone: n.jobsDone, jobsRejected: n.jobsRejected, jobsFailed: n.jobsFailed });
      }
      if (req.method === 'POST' && url.pathname === '/jobs') {
        const b = await readBody(req); const j = coordinator.submit(b); onMutate?.();
        return send(res, 201, { id: j.id, status: j.status });
      }
      if (req.method === 'POST' && url.pathname === '/claim') {
        const b = await readBody(req); const job = coordinator.claim(b.nodeId, b.proof); onMutate?.();
        return send(res, 200, { job });
      }
      if (req.method === 'POST' && url.pathname === '/complete') {
        const b = await readBody(req); const r = coordinator.complete(b.nodeId, b.jobId, b); onMutate?.();
        return send(res, 200, r);
      }
      if (req.method === 'POST' && url.pathname === '/fail') {
        const b = await readBody(req); const r = coordinator.fail(b.nodeId, b.jobId, b); onMutate?.();
        return send(res, 200, r);
      }
      if (req.method === 'GET' && url.pathname.startsWith('/jobs/')) {
        const job = coordinator.jobs.get(decodeURIComponent(url.pathname.slice(6)));
        return job ? send(res, 200, { id: job.id, status: job.status, attempts: job.attempts, failure: job.failure, receipt: job.receipt })
          : send(res, 404, { error: 'job desconhecido' });
      }
      return send(res, 404, { error: 'rota desconhecida' });
    } catch (e) { return send(res, e.status ?? 400, { error: String(e.message || e) }); }
  });

  // Bind seguro por construção: sem host = 127.0.0.1 (não 0.0.0.0); host
  // fora do loopback sem token é recusado aqui, não por convenção do script.
  const rawListen = server.listen.bind(server);
  server.listen = (port, host, cb) => {
    if (typeof host === 'function') { cb = host; host = undefined; }
    const bind = host ?? '127.0.0.1';
    if (!LOOPBACK.has(bind) && !token) {
      throw new Error(`bind ${bind} fora do loopback exige token (FORGENET_TOKEN) — recusado`);
    }
    return rawListen(port, bind, cb);
  };
  return { server, coordinator, authEnabled: Boolean(token) };
}

// Worker remoto: roda em OUTRA máquina/processo, fala só HTTP com o coordenador.
// Registro com prova de posse (challenge assinado), claim/fail assinados,
// recibo com timestamp+nonce. Job inválido vira /fail contabilizado — o
// worker não morre e a fila anda.
export class RemoteWorker {
  constructor({ coordinatorUrl, identity = createNodeIdentity(), capacity = null, token = process.env.FORGENET_TOKEN || null }) {
    if (!coordinatorUrl) throw new TypeError('coordinatorUrl obrigatória');
    this.base = coordinatorUrl.replace(/\/$/, '');
    this.identity = identity;
    this.capacity = capacity ?? measureCapacity();
    this.token = token;
  }
  async #post(path, body) {
    const headers = { 'content-type': 'application/json' };
    if (this.token) headers.authorization = `Bearer ${this.token}`;
    const r = await fetch(this.base + path, { method: 'POST', headers, body: JSON.stringify(body) });
    if (!r.ok) {
      const detail = await r.json().catch(() => ({}));
      throw new Error(`${path} -> HTTP ${r.status}${detail.error ? ': ' + detail.error : ''}`);
    }
    return r.json();
  }
  async register() {
    const { nonce } = await this.#post('/challenge', {});
    return this.#post('/nodes', {
      nodeId: this.identity.nodeId, publicKeyPem: this.identity.publicKeyPem, capacity: this.capacity,
      proof: signNodeProof(this.identity, 'register', { nonce }),
    });
  }
  async workOnce() {
    const { job } = await this.#post('/claim', {
      nodeId: this.identity.nodeId, proof: signNodeProof(this.identity, 'claim'),
    });
    if (!job) return null;
    let out;
    try { out = runJob(job); } catch (e) {
      return this.#post('/fail', {
        nodeId: this.identity.nodeId, jobId: job.id, reason: String(e.message || e),
        ...signNodeProof(this.identity, 'fail', { extra: job.id }),
      });
    }
    const { receipt, signature } = signedReceipt(this.identity,
      { jobId: job.id, resultHash: out.resultHash, execMs: out.execMs });
    return this.#post('/complete', { nodeId: this.identity.nodeId, jobId: job.id, result: out.result, ...receipt, signature });
  }
  async drain(max = 1000) {
    let done = 0;
    for (let i = 0; i < max * 4 + 10 && done < max; i++) {
      const r = await this.workOnce();
      if (!r) break;
      if (r.accepted) done++;
      else if (!r.failed) break;
    }
    return done;
  }
}
export { JobWorker };
