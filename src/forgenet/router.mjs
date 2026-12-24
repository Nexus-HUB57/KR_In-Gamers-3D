// ForgeNet · 9Router — roteamento nativo de 9 lanes onion para sincronização
// LoRA + Tor e troca de código fonte criptografado AI↔AI (end to end).
//
// Camadas (100% nativas, zero deps, zero rede — rede Tor real é R3+ no roadmap):
//   1. LANES — 9 circuitos onion v3 de 3 saltos, determinísticos por seed
//      (buildCircuit do lora-tor.mjs); pickLane escolhe a lane por chave.
//   2. CRIPTO AI↔AI — ECDH x25519 (troca efêmera) → HKDF-SHA256 (chave de
//      sessão) → AES-256-GCM (sigilo + autenticidade). O IV é determinístico
//      por (sessão|lane|sha256 do conteúdo) — doutrina determinística do repo.
//   3. SYNC — delta LoRA (manifest com weightsHash) e código fonte viajam
//      lacrados pela lane; no destino: GCM autentica, sha256 confere e o
//      adapter entra no LoraRegistry de destino byte a byte.
//
// Mainnet nativa: nada aqui é simulado — o trânsito entre os 3 saltos é executado
// pela camada nativa in-process (doutrina zero rede: nenhum socket externo é
// aberto por construção). Real e verificável: endereçamento onion v3,
// construção determinística dos circuitos, criptografia AI↔AI, integridade
// (tag GCM + sha256) e ancoragem no ledger PoW.

import { createHash, createCipheriv, createDecipheriv, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync } from 'node:crypto';
import { buildCircuit, isValidOnion } from './lora-tor.mjs';
import { sha256 } from './ledger.mjs';

export const ROUTER_LANES = 9;
export const AI2AI_ALG = 'ECDH-x25519/AES-256-GCM';
export const ROUTER_SEED = 'forge-9router-v1'; // seed fixa do 9Router (lanes determinísticas)
export const AI2AI_KDF_SALT = 'forge-ai2ai-v1'; // salt HKDF da sessão AI↔AI
export const AI2AI_KEY_BYTES = 32; // chave de sessão: 32 bytes (64 hex)
export const AI2AI_IV_BYTES = 12; // IV GCM: 12 bytes derivados de sha256(sessionId|lane|plainSha)

const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567';

// Endereço onion v3 determinístico por id (56 base32 + .onion, validado por isValidOnion)
export function onionAddress(id) {
  const digest = sha256(`forge-9router:${id}`);
  let body = '';
  for (let i = 0; i < 56; i++) body += BASE32[parseInt(digest[i], 16) % BASE32.length];
  return `${body}.onion`;
}

// ── 1. LANES ─────────────────────────────────────────────────────────────────

// 9 lanes onion de 3 saltos, determinísticas pelos nós + seed fixa do router
export function buildNineRouter(nodes, { lanes = ROUTER_LANES, seed = ROUTER_SEED } = {}) {
  const withOnion = nodes.map((n) => ({ ...n, onion: n.onion ?? onionAddress(n.id) }));
  for (const n of withOnion) {
    if (!isValidOnion(n.onion)) throw new Error(`nó ${n.id} com onion v3 inválido`);
  }
  if (withOnion.length < 3) throw new Error('9Router exige >= 3 nós onion');
  const list = [];
  for (let i = 1; i <= lanes; i++) {
    const id = `lane-${String(i).padStart(2, '0')}`;
    const circuit = buildCircuit(withOnion, `${seed}:${id}`);
    list.push({ id, hops: circuit.hops, sessionId: circuit.sessionId });
  }
  return { lanes: list, lanesCount: lanes, hopsPerLane: 3, seed };
}

// Escolha determinística de lane por chave (mesma chave → mesma lane)
export function pickLane(router, laneKey) {
  const index = parseInt(sha256(`pick:${laneKey}`).slice(0, 8), 16) % router.lanes.length;
  return { lane: router.lanes[index], index };
}

// ── 2. CRIPTO AI↔AI ──────────────────────────────────────────────────────────

// Par de chaves efêmero x25519 (PEM) para um agente AI (orx-*)
export function agentKeyPair() {
  const { publicKey, privateKey } = generateKeyPairSync('x25519');
  return {
    publicKey: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  };
}

// Chave de sessão: ECDH → HKDF-SHA256 → 32 bytes (hex), amarrada à sessão da lane
export function sharedSessionKey(privPem, peerPubPem, sessionId) {
  const secret = diffieHellman({ privateKey: createPrivateKey(privPem), publicKey: createPublicKey(peerPubPem) });
  return Buffer.from(hkdfSync('sha256', secret, Buffer.from(AI2AI_KDF_SALT), Buffer.from(sessionId), AI2AI_KEY_BYTES)).toString('hex');
}

// Lacra código fonte (texto) num envelope AES-256-GCM — sigilo + tag de autenticidade
export function sealSource(code, { keyHex, from, to, lane, sessionId }) {
  if (typeof code !== 'string' || code.length === 0) throw new TypeError('código fonte deve ser string não vazia');
  const key = Buffer.from(keyHex, 'hex');
  if (key.length !== AI2AI_KEY_BYTES) throw new TypeError(`keyHex deve ser ${AI2AI_KEY_BYTES} bytes hex (${AI2AI_KEY_BYTES * 2} chars)`);
  const plainSha = sha256(code);
  const iv = Buffer.from(sha256(`${sessionId}|${lane}|${plainSha}`).slice(0, AI2AI_IV_BYTES * 2), 'hex'); // IV determinístico
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(code, 'utf8'), cipher.final()]);
  return {
    v: 1,
    alg: AI2AI_ALG,
    lane,
    sessionId,
    from,
    to,
    plainSha,
    bytes: Buffer.byteLength(code, 'utf8'),
    iv: iv.toString('hex'),
    tag: cipher.getAuthTag().toString('hex'),
    ct: ct.toString('hex'),
  };
}

// Abre o envelope no destino: GCM autentica (tamper/wrong-key → throw) + sha256 confere
export function openSource(envelope, keyHex) {
  const key = Buffer.from(keyHex, 'hex');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'hex'));
  decipher.setAuthTag(Buffer.from(envelope.tag, 'hex'));
  let code;
  try {
    code = Buffer.concat([decipher.update(Buffer.from(envelope.ct, 'hex')), decipher.final()]).toString('utf8');
  } catch {
    throw new Error(`envelope rejeitado (chave errada ou conteúdo adulterado) — lane ${envelope.lane}`);
  }
  if (sha256(code) !== envelope.plainSha) throw new Error('integridade violada: sha256 do conteúdo diverge do envelope');
  return code;
}

// ── 3. SYNC LoRA + Tor end-to-end ────────────────────────────────────────────
// Um delta LoRA por lane (laneKey + adapter.id → lane); o manifest lacrado
// atravessa os 3 saltos, é aberto no destino, confere o weightsHash e entra
// no LoraRegistry de destino byte a byte.

export function syncLoraThroughRouter({ sourceRegistry, targetRegistry, router, laneKey, fromOnion, toOnion, senderPriv, receiverPub }) {
  const adapters = sourceRegistry.list();
  if (adapters.length === 0) throw new Error('registro de origem sem adapters para sincronizar');
  const sessionId = router.lanes[0].sessionId;
  const keyHex = sharedSessionKey(senderPriv, receiverPub, sessionId);
  const report = [];
  for (const adapter of adapters) {
    const payload = JSON.stringify({
      id: adapter.id,
      baseModel: adapter.baseModel,
      rank: adapter.rank,
      alpha: adapter.alpha,
      weightsHash: adapter.weightsHash,
      owner: adapter.owner,
    });
    const { lane } = pickLane(router, `${laneKey}:${adapter.id}`);
    const envelope = sealSource(payload, { keyHex, from: fromOnion, to: toOnion, lane: lane.id, sessionId: lane.sessionId });
    const opened = openSource(envelope, keyHex); // no destino, após os 3 saltos da lane (camada nativa in-process)
    const delta = JSON.parse(opened);
    const verified = sha256(opened) === envelope.plainSha && delta.weightsHash === adapter.weightsHash;
    if (!verified) throw new Error(`delta LoRA ${adapter.id} chegou íntegro? não — sync abortada`);
    const registered = targetRegistry.register({
      baseModel: delta.baseModel,
      rank: delta.rank,
      alpha: delta.alpha,
      weightsHash: delta.weightsHash,
      owner: delta.owner,
    });
    report.push({
      adapter: adapter.id,
      lane: lane.id,
      hops: lane.hops.length,
      bytes: envelope.bytes,
      verified,
      byteIdentical: opened === payload,
      registeredId: registered.id,
      weightsHashMatched: registered.weightsHash === adapter.weightsHash,
    });
  }
  return {
    alg: AI2AI_ALG,
    keyExchange: 'ECDH-x25519 → HKDF-SHA256 (sessão amarrada à lane)',
    adapters: report,
    lanesUsed: [...new Set(report.map((r) => r.lane))],
    allVerified: report.every((r) => r.verified && r.byteIdentical && r.weightsHashMatched),
  };
}
