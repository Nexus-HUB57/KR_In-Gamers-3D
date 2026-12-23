#!/usr/bin/env node
// Loop perpétuo · TICK 8 — lora-tor-sync (cron do GitHub Actions a cada 2 h)
// Automatiza o ForgeNet nativo end-to-end: ancora a sincronização num bloco
// PoW (trabalho útil no ledger), sobe o 9Router (9 lanes onion de 3 saltos
// sobre os 17 nós do pool), sincroniza os deltas LoRA entre registros de
// fullnodes e troca código fonte criptografado AI↔AI (ECDH x25519 +
// AES-256-GCM) — prova em .forge/router-sync.json, exit 0/1.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { materializePool } from '../src/agentic/pool.mjs';
import { spinFullnodes } from '../src/agentic/pool.mjs';
import { ForgeLedger, sha256 } from '../src/forgenet/ledger.mjs';
import { LoraRegistry } from '../src/forgenet/lora-tor.mjs';
import { buildNineRouter, pickLane, agentKeyPair, sharedSessionKey, sealSource, openSource, syncLoraThroughRouter, onionAddress, ROUTER_LANES, AI2AI_ALG } from '../src/forgenet/router.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const now = Date.now();

const gates = [];
const gate = (name, fn) => {
  try {
    gates.push({ name, ok: true, detail: fn() });
  } catch (err) {
    gates.push({ name, ok: false, detail: String(err.message ?? err) });
  }
};

// ── Cena end-to-end (determinística na estrutura) ────────────────────────────
const pool = materializePool();
const poolNodes = pool.nodes.map((n) => ({ id: n.id, onion: onionAddress(n.id) }));
const router = buildNineRouter(poolNodes);

// ForgeNet nativo: a própria sync nasce como tarefa útil no mempool e vira bloco PoW
const [fnA, fnB, fnC] = spinFullnodes({ difficulty: 4 });
const syncTask = { type: 'lora-sync', payload: { lanes: ROUTER_LANES, adapters: 3, sources: 1, submitter: 'lora-tor-sync' } };
fnA.submitTask(syncTask);
fnB.submitTask(syncTask);
fnC.submitTask({ ...syncTask, payload: { ...syncTask.payload, mirror: true } });
while (fnA.ledger.mempool.length) fnA.mineBatch(16);
while (fnB.ledger.mempool.length) fnB.mineBatch(16);
while (fnC.ledger.mempool.length) fnC.mineBatch(16);

// Agentes AI (orx-*) com chaves efêmeras x25519 — remetente e destinatário
const sender = { id: 'orx-hyper3d', onion: onionAddress('gpu-forja-01'), keyPair: agentKeyPair(), registry: new LoraRegistry() };
const receiver = { id: 'orx-miner', onion: onionAddress('fullnode-01'), keyPair: agentKeyPair(), registry: new LoraRegistry() };

// Deltas LoRA determinísticos (weightsHash derivado do nome — sem volatilidade)
const ADAPTER_NAMES = ['battle-royale-prop', 'hummer-vehicle', 'cigkv-texture'];
for (const name of ADAPTER_NAMES) {
  sender.registry.register({
    baseModel: 'forge3d-base-3d',
    rank: 16,
    alpha: 32,
    weightsHash: sha256(`forge-lora-weights:${name}`),
    owner: sender.id,
  });
}

// Sincronização end-to-end pelo 9Router (LoRA + Tor)
const sync = syncLoraThroughRouter({
  sourceRegistry: sender.registry,
  targetRegistry: receiver.registry,
  router,
  laneKey: 'tick-lora',
  fromOnion: sender.onion,
  toOnion: receiver.onion,
  senderPriv: sender.keyPair.privateKey,
  receiverPub: receiver.keyPair.publicKey,
});

// Código fonte criptografado AI→AI (skill delta real, fecha o ciclo cripto)
const AI_SOURCE = [
  '// orx-hyper3d → orx-miner · skill delta sincronizado pelo 9Router (AI tô AI)',
  "export const laneManifest = {",
  `  lanes: ${ROUTER_LANES},`,
  '  hopsPerLane: 3,',
  "  transport: 'onion-v3-simulado',",
  "  crypto: 'ECDH-x25519/AES-256-GCM',",
  "  doctrine: 'zero deps · zero rede · zero vendor',",
  '};',
].join('\n');
const sessionKey = sharedSessionKey(sender.keyPair.privateKey, receiver.keyPair.publicKey, router.lanes[4].sessionId);
const { lane: sourceLane } = pickLane(router, 'tick-source');
const envelope = sealSource(AI_SOURCE, { keyHex: sessionKey, from: sender.onion, to: receiver.onion, lane: sourceLane.id, sessionId: sourceLane.sessionId });
let openedCode = null;
let tamperRejected = false;
try {
  openedCode = openSource(envelope, sessionKey);
  try { openSource({ ...envelope, ct: `${envelope.ct.slice(0, -2)}00` }, sessionKey); } catch { tamperRejected = true; }
} catch (err) {
  gates.push({ name: 'ai2ai_source', ok: false, detail: String(err.message ?? err) });
}

const powValid = [fnA, fnB, fnC].every((n) => n.ledger.validate());
const minedBlocks = [fnA, fnB, fnC].map((n) => n.ledger.chain.length - 1);

// ── Gates ────────────────────────────────────────────────────────────────────
gate('router_lanes', () => {
  if (router.lanes.length !== ROUTER_LANES) throw new Error(`lanes ${router.lanes.length} ≠ ${ROUTER_LANES}`);
  for (const l of router.lanes) {
    if (l.hops.length !== 3) throw new Error(`${l.id} com ${l.hops.length} saltos ≠ 3`);
    for (const h of l.hops) if (!/^([a-z2-7]{56}\.onion)$/.test(h)) throw new Error(`${l.id}: salto onion inválido`);
  }
  const sessions = new Set(router.lanes.map((l) => l.sessionId));
  return `${ROUTER_LANES} lanes × 3 saltos onion v3 sobre ${poolNodes.length} nós · ${sessions.size} sessões distintas`;
});

gate('lane_pick', () => {
  const first = pickLane(router, 'tick-lora:stable-key');
  const second = pickLane(router, 'tick-lora:stable-key');
  if (first.lane.id !== second.lane.id) throw new Error('pickLane não é determinístico para a mesma chave');
  const keys = Array.from({ length: 9 }, (_, i) => `spread:${i}`);
  const spread = new Set(keys.map((k) => pickLane(router, k).lane.id));
  return `pickLane determinístico (chave estável → ${first.lane.id}) · espalhamento: ${spread.size}/9 lanes com 9 chaves distintas`;
});

gate('pow_anchor', () => {
  if (!powValid) throw new Error('cadeia ForgeNet inválida após a mineração da sync');
  const total = minedBlocks.reduce((s, b) => s + b, 0);
  if (total < 3) throw new Error(`esperados ≥ 3 blocos no trio, minerados ${total}`);
  return `sync ancorada em PoW: blocos ${minedBlocks.join(' + ')} = ${total} (difficulty 4) · tarefas 'lora-sync' no mempool · cadeias válidas`;
});

gate('lora_sync', () => {
  if (!sync.allVerified) throw new Error('deltas LoRA não íntegros no destino');
  if (receiver.registry.list().length !== ADAPTER_NAMES.length) throw new Error(`destino com ${receiver.registry.list().length} adapters ≠ ${ADAPTER_NAMES.length}`);
  const lanes = new Set(sync.adapters.map((a) => a.lane));
  return `${sync.adapters.length} deltas LoRA sincronizados (${sync.adapters.map((a) => a.lane).join(', ')}) · weightsHash idênticos · byte a byte · lanes usadas: ${lanes.size}/${ROUTER_LANES}`;
});

gate('ai2ai_source', () => {
  if (openedCode === null) throw new Error('código fonte não decifrado');
  if (openedCode !== AI_SOURCE) throw new Error('código fonte decifrado diverge do original (não é byte a byte)');
  if (sha256(openedCode) !== envelope.plainSha) throw new Error('sha256 do código diverge do envelope');
  if (!tamperRejected) throw new Error('envelope adulterado não foi rejeitado (GCM não detectou tamper)');
  return `${AI2AI_ALG} · ${envelope.bytes} bytes lacrados em ${envelope.lane} (${envelope.plainSha.slice(0, 16)}…) · decifra byte a byte · tamper rejeitado pelo GCM`;
});

gate('proof_artifact', () => {
  const doc = {
    schema_version: 1,
    tick: 'lora-tor-sync',
    at: new Date(now).toISOString(),
    loop: 'perpetuo',
    router: { lanes: router.lanes.length, hopsPerLane: router.hopsPerLane, nodes: poolNodes.length, laneIds: router.lanes.map((l) => l.id) },
    pow: { blocksMined: minedBlocks, valid: powValid },
    loraSync: { adapters: sync.adapters, lanesUsed: sync.lanesUsed, allVerified: sync.allVerified, alg: sync.alg },
    ai2ai: { alg: AI2AI_ALG, lane: envelope.lane, from: sender.id, to: receiver.id, bytes: envelope.bytes, plainSha: envelope.plainSha, verified: openedCode === AI_SOURCE, tamperRejected },
    gates: { total: gates.length + 1, note: 'este gate fecha o conjunto após a gravação' },
  };
  const forgeDir = join(root, '.forge');
  mkdirSync(forgeDir, { recursive: true });
  writeFileSync(join(forgeDir, 'router-sync.json'), `${JSON.stringify(doc, null, 2)}\n`);
  const lanes = sync.lanesUsed.length;
  return `.forge/router-sync.json gravado (${router.lanes.length} lanes · ${lanes} usadas · ${sync.adapters.length} deltas · AI↔AI ${envelope.bytes}B)`;
});

const ok = gates.every((g) => g.ok);
for (const g of gates) console.log(`${g.ok ? '✓' : '✗'} ${g.name} — ${g.detail}`);
console.log(ok
  ? `\nROUTER SYNC GREEN → .forge/router-sync.json — ForgeNet nativo automatizado: LoRA+Tor via 9Router + código fonte AI↔AI criptografado (${gates.filter((g) => g.ok).length}/${gates.length} gates)`
  : `\nFALHA: gate vermelho — ver .forge/router-sync.json`);
process.exit(ok ? 0 : 1);
