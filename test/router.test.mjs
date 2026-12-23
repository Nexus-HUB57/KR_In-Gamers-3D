// Testes do 9Router — roda com: node --test test/router.test.mjs
// 9 lanes onion · roteamento determinístico · código fonte criptografado AI↔AI
// (ECDH x25519 + AES-256-GCM) · sincronização LoRA + Tor end-to-end.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  buildNineRouter, pickLane, onionAddress, agentKeyPair, sharedSessionKey,
  sealSource, openSource, syncLoraThroughRouter, ROUTER_LANES, AI2AI_ALG,
} from '../src/forgenet/router.mjs';
import { isValidOnion } from '../src/forgenet/lora-tor.mjs';
import { LoraRegistry } from '../src/forgenet/lora-tor.mjs';

const nodes = Array.from({ length: 9 }, (_, i) => ({ id: `nó-${i + 1}` }));
const router = buildNineRouter(nodes);
const CODE = ['// orx-test → orx-test · delta pelo 9Router', 'export const x = { lanes: 9, hops: 3 };'].join('\n');

test('9Router: 9 lanes onion de 3 saltos, determinísticas e com sessões próprias', () => {
  assert.equal(router.lanes.length, ROUTER_LANES);
  assert.equal(router.hopsPerLane, 3);
  const again = buildNineRouter(nodes);
  assert.deepEqual(router.lanes, again.lanes, 'lanes devem ser determinísticas');
  for (const lane of router.lanes) {
    assert.equal(lane.hops.length, 3);
    for (const hop of lane.hops) assert.ok(isValidOnion(hop), `salto inválido na ${lane.id}`);
  }
  assert.ok(new Set(router.lanes.map((l) => l.sessionId)).size >= 5, 'sessões deveriam variar entre lanes');
});

test('9Router: onion v3 determinístico por id e válido', () => {
  for (const n of nodes) {
    assert.ok(isValidOnion(onionAddress(n.id)));
    assert.equal(onionAddress(n.id), onionAddress(n.id));
  }
  assert.notEqual(onionAddress('nó-1'), onionAddress('nó-2'));
});

test('9Router: pickLane determinístico para a mesma chave e dentro do range', () => {
  const a = pickLane(router, 'chave-estável');
  const b = pickLane(router, 'chave-estável');
  assert.equal(a.lane.id, b.lane.id);
  assert.ok(a.index >= 0 && a.index < ROUTER_LANES);
  const spread = new Set(Array.from({ length: 18 }, (_, i) => pickLane(router, `k${i}`).lane.id));
  assert.ok(spread.size >= 3, `esperado espalhamento entre lanes, obtido ${spread.size}`);
});

test('cripto AI↔AI: par de chaves x25519 e chave de sessão ECDH→HKDF de 32 bytes', () => {
  const a = agentKeyPair();
  const b = agentKeyPair();
  const k1 = sharedSessionKey(a.privateKey, b.publicKey, 'sessão-x');
  const k2 = sharedSessionKey(b.privateKey, a.publicKey, 'sessão-x'); // ECDH é simétrico
  assert.equal(k1, k2);
  assert.equal(k1.length, 64);
  assert.notEqual(k1, sharedSessionKey(a.privateKey, b.publicKey, 'sessão-y'), 'sessões diferentes devem derivar chaves diferentes');
});

test('cripto AI↔AI: seal/open roundtrip byte a byte com envelope completo', () => {
  const a = agentKeyPair();
  const b = agentKeyPair();
  const key = sharedSessionKey(a.privateKey, b.publicKey, router.lanes[0].sessionId);
  const env = sealSource(CODE, { keyHex: key, from: onionAddress('nó-1'), to: onionAddress('nó-2'), lane: router.lanes[0].id, sessionId: router.lanes[0].sessionId });
  for (const field of ['v', 'alg', 'lane', 'sessionId', 'from', 'to', 'plainSha', 'bytes', 'iv', 'tag', 'ct']) assert.ok(field in env, `campo ausente: ${field}`);
  assert.equal(env.alg, AI2AI_ALG);
  assert.equal(env.plainSha, createHash('sha256').update(CODE).digest('hex'));
  const opened = openSource(env, key);
  assert.equal(opened, CODE);
});

test('cripto AI↔AI: envelope adulterado é rejeitado pelo GCM', () => {
  const a = agentKeyPair();
  const b = agentKeyPair();
  const key = sharedSessionKey(a.privateKey, b.publicKey, router.lanes[0].sessionId);
  const env = sealSource(CODE, { keyHex: key, from: 'x.onion-placeholder', to: 'y.onion-placeholder', lane: 'lane-01', sessionId: router.lanes[0].sessionId });
  const tampered = { ...env, ct: `${env.ct.slice(0, -4)}ff00` };
  assert.throws(() => openSource(tampered, key), /adulterado|chave errada/);
});

test('cripto AI↔AI: chave errada não abre o envelope', () => {
  const a = agentKeyPair();
  const b = agentKeyPair();
  const intruder = agentKeyPair();
  const key = sharedSessionKey(a.privateKey, b.publicKey, router.lanes[0].sessionId);
  const wrong = sharedSessionKey(a.privateKey, intruder.publicKey, router.lanes[0].sessionId);
  const env = sealSource(CODE, { keyHex: key, from: 'x', to: 'y', lane: 'lane-01', sessionId: router.lanes[0].sessionId });
  assert.throws(() => openSource(env, wrong), /adulterado|chave errada/);
});

test('9Router: sincroniza deltas LoRA end-to-end com weightsHash idêntico', () => {
  const sender = { keyPair: agentKeyPair(), registry: new LoraRegistry(), onion: onionAddress('nó-1') };
  const receiver = { keyPair: agentKeyPair(), registry: new LoraRegistry(), onion: onionAddress('nó-2') };
  const names = ['prop-delta', 'vehicle-delta', 'texture-delta'];
  for (const name of names) {
    sender.registry.register({
      baseModel: 'forge3d-base-3d',
      rank: 16,
      alpha: 32,
      weightsHash: createHash('sha256').update(`forge-lora-weights:${name}`).digest('hex'),
      owner: 'orx-test',
    });
  }
  const sync = syncLoraThroughRouter({
    sourceRegistry: sender.registry,
    targetRegistry: receiver.registry,
    router,
    laneKey: 'test-lora',
    fromOnion: sender.onion,
    toOnion: receiver.onion,
    senderPriv: sender.keyPair.privateKey,
    receiverPub: receiver.keyPair.publicKey,
  });
  assert.equal(sync.adapters.length, 3);
  assert.equal(sync.allVerified, true);
  for (const r of sync.adapters) {
    assert.ok(r.verified && r.byteIdentical && r.weightsHashMatched);
    assert.equal(r.hops, 3);
  }
  const targetIds = receiver.registry.list().map((x) => x.id).sort();
  assert.deepEqual(targetIds, sender.registry.list().map((x) => x.id).sort());
});

test('9Router: sync espalha adapters entre lanes e nunca excede as 9', () => {
  const sender = { keyPair: agentKeyPair(), registry: new LoraRegistry() };
  const receiver = { keyPair: agentKeyPair(), registry: new LoraRegistry() };
  for (let i = 0; i < 9; i++) {
    sender.registry.register({
      baseModel: 'forge3d-base-3d',
      rank: 8,
      alpha: 16,
      weightsHash: createHash('sha256').update(`w:${i}`).digest('hex'),
      owner: 'orx-test',
    });
  }
  const sync = syncLoraThroughRouter({
    sourceRegistry: sender.registry,
    targetRegistry: receiver.registry,
    router,
    laneKey: 'spread',
    fromOnion: 'a', toOnion: 'b',
    senderPriv: sender.keyPair.privateKey,
    receiverPub: receiver.keyPair.publicKey,
  });
  assert.ok(sync.lanesUsed.length >= 2, 'esperado ≥ 2 lanes para 9 adapters');
  for (const lane of sync.lanesUsed) assert.ok(router.lanes.some((l) => l.id === lane));
});

test('9Router: registro vazio no destino é rejeitado com erro claro', () => {
  const sender = { keyPair: agentKeyPair(), registry: new LoraRegistry() };
  const receiver = { keyPair: agentKeyPair(), registry: new LoraRegistry() };
  assert.throws(() => syncLoraThroughRouter({
    sourceRegistry: sender.registry,
    targetRegistry: receiver.registry,
    router,
    laneKey: 'vazio',
    fromOnion: 'a', toOnion: 'b',
    senderPriv: sender.keyPair.privateKey,
    receiverPub: receiver.keyPair.publicKey,
  }), /sem adapters/);
});
