// ForgeNet · jobs produtivos do Forge3D Studio (camada genuína, 2026-12-25)
//
// O que isto É: fila de jobs determinísticos que qualquer máquina pode executar
// como worker (identidade Ed25519, capacidade medida por benchmark local),
// com resultado verificado por RE-EXECUÇÃO antes de ser aceito e recibo
// assinado pelo worker. Jobs alimentam o Studio: medir GLB, hashear asset,
// auditar orçamento de triângulos.
//
// O que isto NÃO É (sem inflar): não é rede permissionless nem descentralizada
// hoje — há um coordenador (quem hospeda a fila). O protocolo (claim com
// lease, recibo assinado, verificação) é o mesmo que uma rede de nós usaria;
// descentralização real exige nós externos rodando e é medida, não declarada.
import { createHash, generateKeyPairSync, sign, verify } from 'node:crypto';

export const JOB_TYPES = ['asset.measure', 'asset.hash', 'asset.budget'];
export const DEFAULT_LEASE_MS = 60_000;

export function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

// Identidade de nó: par Ed25519 gerado localmente. O id é o hash da chave
// pública — ninguém precisa de cadastro central para existir como nó.
export function createNodeIdentity() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const pubDer = publicKey.export({ type: 'spki', format: 'der' });
  return {
    nodeId: 'node-' + sha256(pubDer).slice(0, 16),
    publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }),
    privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  };
}

export function signReceipt(privateKeyPem, receipt) {
  const body = JSON.stringify(receipt);
  return sign(null, Buffer.from(body), privateKeyPem).toString('base64');
}

export function verifyReceipt(publicKeyPem, receipt, signatureB64) {
  try {
    return verify(null, Buffer.from(JSON.stringify(receipt)), publicKeyPem, Buffer.from(signatureB64, 'base64'));
  } catch { return false; }
}

// Benchmark medido, não declarado: hashes SHA-256/segundo nesta máquina.
export function measureCapacity({ rounds = 2000 } = {}) {
  const buf = Buffer.alloc(4096, 7);
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < rounds; i++) createHash('sha256').update(buf).update(String(i)).digest();
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  return { hashPerSec: Math.round(rounds / (ms / 1000)), measuredMs: Math.round(ms * 10) / 10, rounds };
}

// --- Handlers determinísticos (mesma entrada => mesma saída, em qualquer nó) ---

// Mede um GLB de verdade: lê header + chunk JSON, conta meshes/primitivas e
// soma triângulos pelos accessors de índice/vértice. Sem chute.
export function measureGlb(bytes) {
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  if (buf.length < 20 || buf.toString('ascii', 0, 4) !== 'glTF') throw new TypeError('não é GLB (magic glTF ausente)');
  const version = buf.readUInt32LE(4);
  const totalLength = buf.readUInt32LE(8);
  const chunkLen = buf.readUInt32LE(12);
  const chunkType = buf.toString('ascii', 16, 20);
  if (chunkType !== 'JSON') throw new TypeError('primeiro chunk do GLB não é JSON');
  const gltf = JSON.parse(buf.toString('utf8', 20, 20 + chunkLen));
  let triangles = 0, primitives = 0, vertices = 0;
  for (const mesh of gltf.meshes ?? []) {
    for (const prim of mesh.primitives ?? []) {
      primitives++;
      const posAcc = gltf.accessors?.[prim.attributes?.POSITION];
      const vCount = posAcc?.count ?? 0;
      vertices += vCount;
      const idxAcc = prim.indices !== undefined ? gltf.accessors?.[prim.indices] : null;
      const mode = prim.mode ?? 4;
      const n = idxAcc ? idxAcc.count : vCount;
      if (mode === 4) triangles += Math.floor(n / 3);
      else if (mode === 5 || mode === 6) triangles += Math.max(0, n - 2);
    }
  }
  return {
    format: 'glb', version, bytes: buf.length, declaredLength: totalLength,
    meshes: (gltf.meshes ?? []).length, primitives, vertices, triangles,
    materials: (gltf.materials ?? []).length, textures: (gltf.textures ?? []).length,
    animations: (gltf.animations ?? []).length, sha256: sha256(buf),
  };
}

export const HANDLERS = {
  'asset.measure': (payload) => measureGlb(Buffer.from(payload.dataB64, 'base64')),
  'asset.hash': (payload) => {
    const buf = Buffer.from(payload.dataB64, 'base64');
    return { bytes: buf.length, sha256: sha256(buf) };
  },
  'asset.budget': (payload) => {
    const m = measureGlb(Buffer.from(payload.dataB64, 'base64'));
    const budget = Number(payload.budgetTriangles);
    if (!Number.isFinite(budget) || budget <= 0) throw new TypeError('budgetTriangles obrigatório');
    return { trianglesTotalLods: m.triangles, budgetTriangles: budget, withinBudget: m.triangles <= budget, note: 'triângulos somam todos os LODs do GLB; teto hero é por LOD0', sha256: m.sha256 };
  },
};

export function runJob(job) {
  const handler = HANDLERS[job.type];
  if (!handler) throw new TypeError(`tipo de job não suportado: ${job.type}`);
  const t0 = process.hrtime.bigint();
  const result = handler(job.payload);
  const execMs = Math.round(Number(process.hrtime.bigint() - t0) / 1e4) / 100;
  return { result, resultHash: sha256(JSON.stringify(result)), execMs };
}

// --- Coordenador: fila + claim com lease + verificação por re-execução ---
export class JobCoordinator {
  constructor({ leaseMs = DEFAULT_LEASE_MS, now = () => Date.now() } = {}) {
    this.leaseMs = leaseMs; this.now = now;
    this.jobs = new Map(); this.nodes = new Map(); this.seq = 0;
  }
  registerNode({ nodeId, publicKeyPem, capacity }) {
    if (!nodeId || !publicKeyPem) throw new TypeError('nodeId e publicKeyPem obrigatórios');
    this.nodes.set(nodeId, { nodeId, publicKeyPem, capacity: capacity ?? null, lastSeen: this.now(), jobsDone: 0, jobsRejected: 0 });
    return this.nodes.get(nodeId);
  }
  submit({ type, payload, submitter = 'studio' }) {
    if (!JOB_TYPES.includes(type)) throw new TypeError(`tipo de job não suportado: ${type}`);
    const id = 'job-' + sha256(JSON.stringify({ type, payload, seq: this.seq++ })).slice(0, 16);
    const job = { id, type, payload, submitter, status: 'queued', createdAt: this.now(), claimedBy: null, leaseUntil: 0, receipt: null };
    this.jobs.set(id, job);
    return job;
  }
  claim(nodeId) {
    const node = this.nodes.get(nodeId);
    if (!node) throw new TypeError('nó não registrado');
    node.lastSeen = this.now();
    for (const job of this.jobs.values()) {
      if (job.status === 'queued' || (job.status === 'claimed' && job.leaseUntil < this.now())) {
        job.status = 'claimed'; job.claimedBy = nodeId; job.leaseUntil = this.now() + this.leaseMs;
        return job;
      }
    }
    return null;
  }
  // Aceita só com: assinatura válida do worker + re-execução local batendo o
  // resultHash. Worker que mente/forja resultado é rejeitado e contabilizado.
  complete(nodeId, jobId, { result, resultHash, execMs, signature }) {
    const node = this.nodes.get(nodeId); const job = this.jobs.get(jobId);
    if (!node || !job) throw new TypeError('nó ou job desconhecido');
    if (job.status !== 'claimed' || job.claimedBy !== nodeId) return { accepted: false, reason: 'job não está claimado por este nó' };
    const receipt = { jobId, nodeId, resultHash, execMs };
    if (!verifyReceipt(node.publicKeyPem, receipt, signature)) {
      node.jobsRejected++; return { accepted: false, reason: 'assinatura inválida' };
    }
    const check = runJob(job); // verificação por re-execução determinística
    if (check.resultHash !== resultHash || sha256(JSON.stringify(result)) !== resultHash) {
      node.jobsRejected++;
      job.status = 'queued'; job.claimedBy = null; // volta pra fila, outro nó pega
      return { accepted: false, reason: 'resultado não confere na re-execução' };
    }
    job.status = 'done';
    job.receipt = { ...receipt, result, signature, verifiedBy: 're-execution', completedAt: this.now() };
    node.jobsDone++; node.lastSeen = this.now();
    return { accepted: true, receipt: job.receipt };
  }
  stats() {
    const by = { queued: 0, claimed: 0, done: 0 };
    for (const j of this.jobs.values()) by[j.status]++;
    return { jobs: by, nodes: [...this.nodes.values()].map(({ nodeId, capacity, jobsDone, jobsRejected, lastSeen }) => ({ nodeId, capacity, jobsDone, jobsRejected, lastSeen })) };
  }
}

// Worker: registra, mede a própria capacidade, claim -> executa -> assina -> entrega.
export class JobWorker {
  constructor({ identity = createNodeIdentity(), capacity = null } = {}) {
    this.identity = identity;
    this.capacity = capacity ?? measureCapacity();
  }
  register(coordinator) {
    coordinator.registerNode({ nodeId: this.identity.nodeId, publicKeyPem: this.identity.publicKeyPem, capacity: this.capacity });
    return this;
  }
  workOnce(coordinator) {
    const job = coordinator.claim(this.identity.nodeId);
    if (!job) return null;
    const { result, resultHash, execMs } = runJob(job);
    const receipt = { jobId: job.id, nodeId: this.identity.nodeId, resultHash, execMs };
    const signature = signReceipt(this.identity.privateKeyPem, receipt);
    return coordinator.complete(this.identity.nodeId, job.id, { result, resultHash, execMs, signature });
  }
  drain(coordinator, max = 1000) {
    let done = 0;
    while (done < max) { const r = this.workOnce(coordinator); if (!r) break; if (r.accepted) done++; else break; }
    return done;
  }
}
