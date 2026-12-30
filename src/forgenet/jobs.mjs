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
//
// Degrau 0 (auditoria 2026-12-25): nodeId é derivado da chave pública e o
// registro exige prova de posse (desafio assinado, nonce de uso único);
// claim/fail exigem prova assinada do nó (string não basta); submit valida
// schema/tamanho/GLB antes de enfileirar (poison não entra); worker que
// recebe job inválido contabiliza a falha e segue (teto de tentativas,
// fila não trava); recibo carrega timestamp+nonce e lease é conferido.
import { createHash, createPublicKey, generateKeyPairSync, randomBytes, sign, verify } from 'node:crypto';
import { parseGlb } from '../studio/audit.mjs';
import { nascimentoAdmissivel, ALCANCE_DIARIO, INDICE_MAXIMO } from '../eva/eva.mjs';

export const JOB_TYPES = ['asset.measure', 'asset.hash', 'asset.budget', 'eva.name'];
export const DEFAULT_LEASE_MS = 60_000;
export const MAX_JOB_PAYLOAD_BYTES = 16 * 1024 * 1024;
export const MAX_JOB_ATTEMPTS = 3;
const PROOF_WINDOW_MS = 5 * 60_000;
const CHALLENGE_TTL_MS = 5 * 60_000;

export function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

// Identidade de nó: par Ed25519 gerado localmente. O id é o hash da chave
// pública — ninguém precisa de cadastro central para existir como nó, e
// ninguém assume o id de outro sem a chave privada correspondente.
export function nodeIdFromPublicKeyPem(publicKeyPem) {
  let key;
  try { key = createPublicKey(publicKeyPem); } catch { throw new TypeError('chave pública inválida (PEM Ed25519 esperado)'); }
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('chave pública inválida (Ed25519 esperado)');
  const pubDer = key.export({ type: 'spki', format: 'der' });
  return 'node-' + sha256(pubDer).slice(0, 16);
}

export function createNodeIdentity() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' });
  return {
    nodeId: nodeIdFromPublicKeyPem(publicKeyPem),
    publicKeyPem,
    privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  };
}

export function signReceipt(privateKeyPem, receipt) {
  return sign(null, Buffer.from(JSON.stringify(receipt)), privateKeyPem).toString('base64');
}

export function verifyReceipt(publicKeyPem, receipt, signatureB64) {
  try {
    return verify(null, Buffer.from(JSON.stringify(receipt)), publicKeyPem, Buffer.from(signatureB64, 'base64'));
  } catch { return false; }
}

// Prova assinada de posse/ação: mensagem canônica por finalidade, com nonce
// (anti-replay) e timestamp (janela de validade conferida pelo coordenador).
export function nodeProofMessage(purpose, nodeId, nonce, timestamp, extra = '') {
  return `forgenet:${purpose}:${nodeId}:${nonce}:${timestamp}:${extra}`;
}
export function signNodeProof(identity, purpose, { nonce = randomBytes(16).toString('hex'), timestamp = Date.now(), extra = '' } = {}) {
  const msg = nodeProofMessage(purpose, identity.nodeId, nonce, timestamp, extra);
  return { nonce, timestamp, signature: sign(null, Buffer.from(msg), identity.privateKeyPem).toString('base64') };
}

// Recibo completo: timestamp + nonce dentro do corpo assinado.
export function signedReceipt(identity, { jobId, resultHash, execMs, timestamp = Date.now(), nonce = randomBytes(16).toString('hex') }) {
  const receipt = { jobId, nodeId: identity.nodeId, resultHash, execMs, timestamp, nonce };
  return { receipt, signature: signReceipt(identity.privateKeyPem, receipt) };
}

// Benchmark medido, não declarado: hashes SHA-256/segundo nesta máquina.
// Honesto: hoje a capacidade é reportada/exibida, mas NÃO decide o claim
// (FIFO) — escalonamento por capacidade segue pendente (auditoria, médios).
export function measureCapacity({ rounds = 2000 } = {}) {
  const buf = Buffer.alloc(4096, 7);
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < rounds; i++) createHash('sha256').update(buf).update(String(i)).digest();
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  return { hashPerSec: Math.round(rounds / (ms / 1000)), measuredMs: Math.round(ms * 10) / 10, rounds };
}

// --- Handlers determinísticos (mesma entrada => mesma saída, em qualquer nó) --

// Mede um GLB de verdade. Container validado pelo MESMO parser do auditor do
// Studio (src/studio/audit.mjs parseGlb) — um parser a menos divergindo.
// Triângulos por LOD vêm dos nós `<nome>_LOD<n>`; sem cadeia LOD declarada,
// LOD0 = total (asset de malha única) e isso é dito no resultado.
export function measureGlb(bytes) {
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  let parsed;
  try { parsed = parseGlb(buf); } catch (e) { throw new TypeError(e.message); }
  if (parsed.errors.length) throw new TypeError(`GLB inválido: ${parsed.errors.join('; ')}`);
  const gltf = parsed.doc;
  const meshes = gltf.meshes ?? [];
  const accessors = gltf.accessors ?? [];
  if (meshes.length > 10_000 || accessors.length > 100_000) throw new TypeError('GLB com meshes/accessors demais');
  const count = (acc) => {
    const n = acc?.count ?? 0;
    if (!Number.isSafeInteger(n) || n < 0 || n > 100_000_000) throw new TypeError('accessor com count inválido');
    return n;
  };
  const meshTris = meshes.map((mesh) => {
    let tris = 0;
    for (const prim of mesh.primitives ?? []) {
      const vCount = count(accessors[prim.attributes?.POSITION]);
      const idxAcc = prim.indices !== undefined ? accessors[prim.indices] : null;
      const mode = prim.mode ?? 4;
      const n = idxAcc ? count(idxAcc) : vCount;
      if (mode === 4) tris += Math.floor(n / 3);
      else if (mode === 5 || mode === 6) tris += Math.max(0, n - 2);
    }
    return tris;
  });
  let primitives = 0, vertices = 0;
  for (const mesh of meshes) {
    for (const prim of mesh.primitives ?? []) {
      primitives++;
      vertices += count(accessors[prim.attributes?.POSITION]);
    }
  }
  const triangles = meshTris.reduce((a, b) => a + b, 0);
  const lodNodes = (gltf.nodes ?? [])
    .filter((n) => /_LOD\d+$/.test(n.name ?? '') && Number.isInteger(n.mesh))
    .sort((a, b) => Number(a.name.match(/_LOD(\d+)$/)[1]) - Number(b.name.match(/_LOD(\d+)$/)[1]));
  // Multipartes por LOD (ex.: Higgins casco+rampa): soma por índice.
  const trisByLod = [];
  if (lodNodes.length) {
    for (const n of lodNodes) {
      const lod = Number(n.name.match(/_LOD(\d+)$/)[1]);
      trisByLod[lod] = (trisByLod[lod] ?? 0) + (meshTris[n.mesh] ?? 0);
    }
  } else trisByLod.push(triangles);
  return {
    format: 'glb', version: 2, bytes: buf.length, declaredLength: buf.readUInt32LE(8),
    meshes: meshes.length, primitives, vertices, triangles,
    trianglesLod0: trisByLod[0], trisByLod,
    lodSource: lodNodes.length ? 'lod-nodes' : 'single-total',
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
    // Teto hero é por LOD0: compara LOD0, não a soma dos LODs (auditoria:
    // Apache 6.350 soma vs teto 3.500 era "fora" injusto; LOD0 é o que desenha).
    return {
      trianglesLod0: m.trianglesLod0, trianglesTotalLods: m.triangles, trisByLod: m.trisByLod,
      budgetTriangles: budget, withinBudget: m.trianglesLod0 <= budget,
      note: 'teto comparado ao LOD0; trianglesTotalLods soma todos os LODs do GLB', sha256: m.sha256,
    };
  },
};

// Job EVA: deriva deterministicamente o nome admissível de (dia, slot) —
// mesma certidão do Python (paridade provada em test/eva.test.mjs).
// Derivação NÃO é alocação oficial: alocação é só via registro EVA
// (agente_eva.py nomear, single-writer). Verificação por re-execução do
// coordenador cobre este tipo como os demais.
HANDLERS['eva.name'] = (payload) => {
  const cert = nascimentoAdmissivel(payload.dia, payload.slot);
  return {
    nome: cert.token, dia: cert.dia, slot: cert.slot,
    slotSolicitado: cert.slot_solicitado, correcoes: cert.correcoes,
    era: cert.era, forma: cert.forma, forma_nome: cert.forma_nome,
    hibrido: cert.hibrido, fingerprint: cert.fingerprint,
    certidao: cert,
    nota: 'derivação determinística; alocação oficial é só via registro EVA (nomear)',
  };
};

export function runJob(job) {
  const handler = HANDLERS[job.type];
  if (!handler) throw new TypeError(`tipo de job não suportado: ${job.type}`);
  const t0 = process.hrtime.bigint();
  const result = handler(job.payload);
  const execMs = Math.round(Number(process.hrtime.bigint() - t0) / 1e4) / 100;
  return { result, resultHash: sha256(JSON.stringify(result)), execMs };
}

// Validação de submit (anti-poison): schema fechado, base64 canônico,
// tamanho com teto e — para measure/budget — GLB que parseia. Job inválido
// é recusado na porta e nunca chega a um worker.
export function validateJobPayload(type, payload, { maxPayloadBytes = MAX_JOB_PAYLOAD_BYTES } = {}) {
  if (!JOB_TYPES.includes(type)) throw new TypeError(`tipo de job não suportado: ${type}`);
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new TypeError('payload inválido: objeto esperado');
  if (type === 'eva.name') {
    for (const k of Object.keys(payload)) {
      if (!['dia', 'slot'].includes(k)) throw new TypeError(`payload inválido: campo não permitido "${k}"`);
    }
    if (!Number.isSafeInteger(payload.dia) || payload.dia < 0) {
      throw new TypeError('payload inválido: dia deve ser inteiro >= 0');
    }
    if (!Number.isSafeInteger(payload.slot) || payload.slot < 0 || payload.slot >= ALCANCE_DIARIO) {
      throw new TypeError(`payload inválido: slot deve ser inteiro em [0, ${ALCANCE_DIARIO})`);
    }
    if (payload.dia * ALCANCE_DIARIO + payload.slot >= INDICE_MAXIMO) {
      throw new TypeError('payload inválido: (dia, slot) fora do espaço de 256 eras');
    }
    return payload;
  }
  for (const k of Object.keys(payload)) {
    if (!['file', 'dataB64', 'budgetTriangles'].includes(k)) throw new TypeError(`payload inválido: campo não permitido "${k}"`);
  }
  if (payload.file !== undefined && (typeof payload.file !== 'string' || payload.file.length > 128 || payload.file.includes('\0'))) {
    throw new TypeError('payload inválido: file deve ser string ≤128');
  }
  if (typeof payload.dataB64 !== 'string' || payload.dataB64.length === 0) throw new TypeError('payload inválido: dataB64 obrigatório');
  if (payload.dataB64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(payload.dataB64)) {
    throw new TypeError('payload inválido: dataB64 não é base64');
  }
  const buf = Buffer.from(payload.dataB64, 'base64');
  if (buf.toString('base64') !== payload.dataB64) throw new TypeError('payload inválido: dataB64 não é base64 canônico');
  if (buf.length === 0) throw new TypeError('payload inválido: dataB64 vazio');
  if (buf.length > maxPayloadBytes) throw new TypeError(`payload inválido: ${buf.length} bytes excede o teto de ${maxPayloadBytes}`);
  if (payload.budgetTriangles !== undefined &&
      (!Number.isInteger(payload.budgetTriangles) || payload.budgetTriangles <= 0 || payload.budgetTriangles > 10_000_000)) {
    throw new TypeError('payload inválido: budgetTriangles deve ser inteiro entre 1 e 10000000');
  }
  if (type === 'asset.budget' && payload.budgetTriangles === undefined) {
    throw new TypeError('payload inválido: budgetTriangles obrigatório para asset.budget');
  }
  if (type === 'asset.measure' || type === 'asset.budget') {
    try { measureGlb(buf); } catch (e) { throw new TypeError(`payload inválido: ${e.message}`); }
  }
  return buf;
}

// --- Coordenador: fila + claim com lease + verificação por re-execução ---
export class JobCoordinator {
  constructor({ leaseMs = DEFAULT_LEASE_MS, now = () => Date.now(), maxPayloadBytes = MAX_JOB_PAYLOAD_BYTES, maxAttempts = MAX_JOB_ATTEMPTS } = {}) {
    this.leaseMs = leaseMs; this.now = now;
    this.maxPayloadBytes = maxPayloadBytes; this.maxAttempts = maxAttempts;
    this.jobs = new Map(); this.nodes = new Map(); this.seq = 0;
    this.challenges = new Map(); // nonce -> expiresAt (uso único)
    this.seenProofs = new Map(); // nodeId:purpose:nonce -> expiresAt
  }

  issueChallenge() {
    const nonce = randomBytes(24).toString('hex');
    const expiresAt = this.now() + CHALLENGE_TTL_MS;
    this.challenges.set(nonce, expiresAt);
    return { nonce, expiresAt };
  }

  #verifyProof(node, purpose, proof, extra = '') {
    if (!proof || typeof proof.nonce !== 'string' || typeof proof.signature !== 'string' ||
        !Number.isFinite(proof.timestamp)) return false;
    if (Math.abs(this.now() - proof.timestamp) > PROOF_WINDOW_MS) return false;
    const key = `${node.nodeId}:${purpose}:${proof.nonce}`;
    if (this.seenProofs.has(key)) return false;
    const msg = nodeProofMessage(purpose, node.nodeId, proof.nonce, proof.timestamp, extra);
    let ok = false;
    try { ok = verify(null, Buffer.from(msg), node.publicKeyPem, Buffer.from(proof.signature, 'base64')); } catch { ok = false; }
    if (ok) {
      this.seenProofs.set(key, this.now() + PROOF_WINDOW_MS);
      for (const [k, exp] of this.seenProofs) if (exp < this.now()) this.seenProofs.delete(k);
    }
    return ok;
  }

  // Registro amarrado: nodeId TEM que ser o hash da chave e a prova de posse
  // (desafio do coordenador assinado) TEM que conferir. Re-registro legítimo
  // (restart do nó) preserva contadores — reputação não zera por sobrescrita.
  registerNode({ nodeId, publicKeyPem, capacity, proof } = {}) {
    if (!publicKeyPem) throw new TypeError('publicKeyPem obrigatório');
    const derived = nodeIdFromPublicKeyPem(publicKeyPem);
    if (nodeId !== undefined && nodeId !== derived) {
      throw new TypeError(`nodeId não corresponde à chave pública (esperado ${derived})`);
    }
    if (!proof || !this.challenges.has(proof.nonce) || this.challenges.get(proof.nonce) < this.now()) {
      throw new TypeError('prova de posse ausente ou desafio expirado (peça /challenge)');
    }
    const candidate = { nodeId: derived, publicKeyPem };
    if (!this.#verifyProof(candidate, 'register', proof)) {
      throw new TypeError('prova de posse inválida para esta chave');
    }
    this.challenges.delete(proof.nonce); // uso único, só após prova válida
    const cleanCapacity = capacity && Number.isFinite(capacity.hashPerSec) && capacity.hashPerSec >= 0
      ? { hashPerSec: Math.round(capacity.hashPerSec) } : null;
    const existing = this.nodes.get(derived);
    if (existing) {
      existing.capacity = cleanCapacity ?? existing.capacity;
      existing.lastSeen = this.now();
      return existing;
    }
    const node = { nodeId: derived, publicKeyPem, capacity: cleanCapacity, lastSeen: this.now(), jobsDone: 0, jobsRejected: 0, jobsFailed: 0 };
    this.nodes.set(derived, node);
    return node;
  }

  submit({ type, payload, submitter = 'studio' } = {}) {
    validateJobPayload(type, payload, { maxPayloadBytes: this.maxPayloadBytes });
    if (typeof submitter !== 'string' || submitter.length > 64) throw new TypeError('submitter inválido');
    const id = 'job-' + sha256(JSON.stringify({ type, payload, seq: this.seq++ })).slice(0, 16);
    const job = { id, type, payload, submitter, status: 'queued', createdAt: this.now(), claimedBy: null, leaseUntil: 0, attempts: 0, receipt: null, failure: null };
    this.jobs.set(id, job);
    return job;
  }

  claim(nodeId, proof) {
    const node = this.nodes.get(nodeId);
    if (!node) throw new TypeError('nó não registrado');
    if (!this.#verifyProof(node, 'claim', proof)) throw new TypeError('prova de claim inválida ou ausente');
    node.lastSeen = this.now();
    for (const job of this.jobs.values()) {
      if (job.status === 'queued' || (job.status === 'claimed' && job.leaseUntil < this.now())) {
        job.status = 'claimed'; job.claimedBy = nodeId; job.leaseUntil = this.now() + this.leaseMs;
        return job;
      }
    }
    return null;
  }

  // Falha de execução reportada pelo worker (assinada): contabiliza, devolve
  // à fila até o teto de tentativas e então marca failed — nunca trava a fila
  // nem mata o worker (poison pós-submit/corrupção).
  fail(nodeId, jobId, { reason = 'erro de execução', ...proof } = {}) {
    const node = this.nodes.get(nodeId); const job = this.jobs.get(jobId);
    if (!node || !job) throw new TypeError('nó ou job desconhecido');
    if (!this.#verifyProof(node, 'fail', proof, jobId)) throw new TypeError('prova de fail inválida ou ausente');
    if (job.status !== 'claimed' || job.claimedBy !== nodeId) return { accepted: false, reason: 'job não está claimado por este nó' };
    return this.#recordFailure(node, job, String(reason).slice(0, 300));
  }

  #recordFailure(node, job, reason) {
    job.attempts++;
    node.jobsFailed++; node.lastSeen = this.now();
    job.failure = { reason, attempts: job.attempts, at: this.now(), nodeId: node.nodeId };
    if (job.attempts >= this.maxAttempts) {
      job.status = 'failed'; job.claimedBy = null; job.leaseUntil = 0;
    } else {
      job.status = 'queued'; job.claimedBy = null; job.leaseUntil = 0;
    }
    return { accepted: false, failed: true, status: job.status, attempts: job.attempts, reason };
  }

  // Aceita só com: assinatura válida do worker + recibo fresco (timestamp/
  // nonce) + lease vigente + re-execução local batendo o resultHash.
  complete(nodeId, jobId, { result, resultHash, execMs, timestamp, nonce, signature } = {}) {
    const node = this.nodes.get(nodeId); const job = this.jobs.get(jobId);
    if (!node || !job) throw new TypeError('nó ou job desconhecido');
    if (job.status !== 'claimed' || job.claimedBy !== nodeId) return { accepted: false, reason: 'job não está claimado por este nó' };
    const receipt = { jobId, nodeId, resultHash, execMs, timestamp, nonce };
    if (!Number.isFinite(timestamp) || Math.abs(this.now() - timestamp) > PROOF_WINDOW_MS ||
        typeof nonce !== 'string' || !nonce || this.seenProofs.has(`${nodeId}:receipt:${nonce}`) ||
        !/^[0-9a-f]{64}$/.test(resultHash ?? '') || !Number.isFinite(execMs) || execMs < 0 ||
        !verifyReceipt(node.publicKeyPem, receipt, signature ?? '')) {
      node.jobsRejected++; return { accepted: false, reason: 'assinatura/recibo inválido' };
    }
    // Nonce queimado na apresentação válida — recibo não se reapresenta,
    // nem mesmo após lease expirado (worker gera recibo fresco por tentativa).
    this.seenProofs.set(`${nodeId}:receipt:${nonce}`, this.now() + PROOF_WINDOW_MS);
    if (job.leaseUntil < this.now()) {
      job.status = 'queued'; job.claimedBy = null; job.leaseUntil = 0;
      return { accepted: false, reason: 'lease expirado — job devolvido à fila' };
    }
    let check;
    try { check = runJob(job); } catch (e) { return this.#recordFailure(node, job, `re-execução falhou: ${e.message}`); }
    if (check.resultHash !== resultHash || sha256(JSON.stringify(result)) !== resultHash) {
      node.jobsRejected++;
      job.status = 'queued'; job.claimedBy = null; job.leaseUntil = 0;
      return { accepted: false, reason: 'resultado não confere na re-execução' };
    }
    job.status = 'done';
    job.receipt = { ...receipt, result, signature, verifiedBy: 're-execution', completedAt: this.now() };
    node.jobsDone++; node.lastSeen = this.now();
    return { accepted: true, receipt: job.receipt };
  }

  stats() {
    const by = { queued: 0, claimed: 0, done: 0, failed: 0 };
    for (const j of this.jobs.values()) by[j.status] = (by[j.status] ?? 0) + 1;
    return { jobs: by, nodes: [...this.nodes.values()].map(({ nodeId, publicKeyPem, capacity, jobsDone, jobsRejected, jobsFailed, lastSeen }) =>
      ({ nodeId, publicKeyPem, capacity, jobsDone, jobsRejected, jobsFailed, lastSeen })) };
  }

  // Persistência honesta: fila/recibos/contadores sobrevivem a restart do
  // coordenador (scripts/forgenet-node.mjs --state). Claim em andamento volta
  // à fila; desafios/provas são efêmeros por desenho. O arquivo contém os
  // payloads (GLB em base64) — é estado local do hospedeiro, não publicar.
  serialize() {
    return {
      schema: 'forgenet-coordinator-state-v1', savedAt: this.now(), seq: this.seq,
      nodes: [...this.nodes.values()],
      jobs: [...this.jobs.values()].map((j) => j.status === 'claimed'
        ? { ...j, status: 'queued', claimedBy: null, leaseUntil: 0 } : j),
    };
  }
  static deserialize(data, opts = {}) {
    if (!data || data.schema !== 'forgenet-coordinator-state-v1') throw new TypeError('estado do coordenador inválido');
    const coord = new JobCoordinator(opts);
    coord.seq = data.seq ?? 0;
    for (const n of data.nodes ?? []) {
      if (nodeIdFromPublicKeyPem(n.publicKeyPem) !== n.nodeId) throw new TypeError(`estado corrompido: nó ${n.nodeId} não bate com a chave`);
      coord.nodes.set(n.nodeId, { jobsFailed: 0, ...n });
    }
    for (const j of data.jobs ?? []) coord.jobs.set(j.id, { attempts: 0, failure: null, ...j });
    return coord;
  }
}

// Worker: registra com prova de posse, mede a própria capacidade,
// claim assinado -> executa -> assina recibo -> entrega. Job inválido vira
// falha contabilizada (fail assinado), nunca exceção que mata o worker.
export class JobWorker {
  constructor({ identity = createNodeIdentity(), capacity = null } = {}) {
    this.identity = identity;
    this.capacity = capacity ?? measureCapacity();
  }
  register(coordinator) {
    const { nonce } = coordinator.issueChallenge();
    coordinator.registerNode({
      nodeId: this.identity.nodeId, publicKeyPem: this.identity.publicKeyPem, capacity: this.capacity,
      proof: signNodeProof(this.identity, 'register', { nonce }),
    });
    return this;
  }
  workOnce(coordinator) {
    const job = coordinator.claim(this.identity.nodeId, signNodeProof(this.identity, 'claim'));
    if (!job) return null;
    let out;
    try { out = runJob(job); } catch (e) {
      return coordinator.fail(this.identity.nodeId, job.id,
        { reason: String(e.message || e), ...signNodeProof(this.identity, 'fail', { extra: job.id }) });
    }
    const { receipt, signature } = signedReceipt(this.identity,
      { jobId: job.id, resultHash: out.resultHash, execMs: out.execMs });
    return coordinator.complete(this.identity.nodeId, job.id, { result: out.result, ...receipt, signature });
  }
  drain(coordinator, max = 1000) {
    let done = 0;
    for (let i = 0; i < max * 4 + 10 && done < max; i++) {
      const r = this.workOnce(coordinator);
      if (!r) break;
      if (r.accepted) done++;
      else if (!r.failed) break; // rejeição (ex.: resultado forjado) não gira em loop
    }
    return done;
  }
}
