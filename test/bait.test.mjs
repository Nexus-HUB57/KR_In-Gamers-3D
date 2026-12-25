// ═══════════════════════════════════════════════════════════════════════════
// TICK 8 bait-treasury — testes da tesouraria b'AI'tcoin Forge3D
// Endereçamento v3, hash-chain sha256 do ledger e payroll.
// ═══════════════════════════════════════════════════════════════════════════
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// ── Sandbox: ledger e .forge em diretório temporário (antes do import) ──────
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'bait-test-'));
process.env.BAIT_LEDGER_PATH = path.join(TMP, 'bait-ledger.json');
process.env.BAIT_FORGE_DIR = path.join(TMP, '.forge');
process.env.BAIT_API_BASE = 'http://127.0.0.1:1'; // tests 100% offline (refused fast)
fs.mkdirSync(process.env.BAIT_FORGE_DIR, { recursive: true });

const BT = await import('../scripts/bait-treasury.mjs');

// ── Endereçamento b'AI'tcoin v3 ─────────────────────────────────────────────
const B58_RE = /^b'\/t[123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz]{36}$/;

test('endereço determinístico: mesmo agente → mesmo endereço', () => {
  const a = BT.agentToAddress('forge3d:orx-brain');
  const b = BT.agentToAddress('forge3d:orx-brain');
  assert.equal(a, b);
});

test('vetor conhecido validado live na mainnet (forge3d:probe)', () => {
  // vetor obtido por claim real HTTP 200 em https://www.mybait.org (2026-12-22)
  assert.equal(
    BT.agentToAddress('forge3d:probe'),
    "b'/t32oV5z5kB2VuPnXmqDkQ3beYQ7kBxT38WfHM"
  );
});

test('formato v3: prefixo b\'/t + 36 chars base58', () => {
  for (const a of BT.ROSTER) {
    const addr = BT.agentToAddress(a.id);
    assert.match(addr, B58_RE, `roster ${a.id}`);
    assert.ok(BT.isValidAddress(addr), `checksum válido ${a.id}`);
  }
});

test('checksum rejeita payload adulterado', () => {
  const good = BT.agentToAddress('forge3d:probe');
  const dec = good.slice(4);
  const flip = dec[0] === '3' ? '4' : '3'; // muda 1º char do payload
  const tampered = "b'/t" + flip + dec.slice(1);
  assert.equal(good, "b'/t" + dec);
  assert.equal(BT.isValidAddress(tampered), false);
});

test('checksum rejeita prefixo errado / comprimento errado', () => {
  assert.equal(BT.isValidAddress("b'1a2b3c4d5e6f7890abcdef1234567890abcdef12"), false);
  assert.equal(BT.isValidAddress("b'/t32oV5z5kB2VuPnXmqDkQ3beYQ7kBxT38WfH"), false); // 35 chars
  assert.equal(BT.isValidAddress(''), false);
  assert.equal(BT.isValidAddress(null), false);
});

test('roster: 8 agentes, ids e endereços únicos', () => {
  assert.equal(BT.ROSTER.length, 8);
  const ids = BT.ROSTER.map((a) => a.id);
  assert.equal(new Set(ids).size, 8);
  const addrs = BT.ROSTER.map((a) => BT.agentToAddress(a.id));
  assert.equal(new Set(addrs).size, 8);
  assert.ok(BT.ROSTER.some((a) => a.id.endsWith('orx-brain')));
  assert.ok(BT.ROSTER.every((a) => a.tier >= 1 && a.tier <= 3 && a.role.length > 5));
});

// ── Ledger sha256 (hash-chain) ──────────────────────────────────────────────
test('ledger vazio → ensureAgents registra o roster uma única vez', () => {
  const led = BT.emptyLedger();
  assert.equal(BT.ensureAgents(led), 8);
  assert.equal(Object.keys(led.agents).length, 8);
  assert.equal(BT.ensureAgents(led), 0); // idempotente
  assert.ok(BT.isValidAddress(led.agents['forge3d:orx-brain'].address));
});

test('hash-chain: encadeamento e fórmula record_hash', () => {
  const led = BT.emptyLedger();
  BT.ensureAgents(led);
  const r1 = BT.appendRecord(led, { kind: 't1', ecosystem_sha256: 'a'.repeat(64) });
  const r2 = BT.appendRecord(led, { kind: 't2', ecosystem_sha256: 'b'.repeat(64) });
  assert.equal(r1.record_index, 1);
  assert.equal(r2.record_index, 2);
  assert.equal(r1.prev_record_hash, '');
  assert.equal(r2.prev_record_hash, r1.record_hash);
  const expect2 = BT.sha256Hex(r1.record_hash + r2.payload_sha256 + '2');
  assert.equal(r2.record_hash, expect2);
  assert.ok(BT.verifyChain(led).valid);
});

test('hash-chain detecta adulteração do payload', () => {
  const led = BT.emptyLedger();
  BT.ensureAgents(led);
  BT.appendRecord(led, { kind: 'anchor', ecosystem_sha256: 'c'.repeat(64) });
  BT.appendRecord(led, { kind: 'anchor', ecosystem_sha256: 'd'.repeat(64) });
  assert.ok(BT.verifyChain(led).valid);
  // mexe no payload do histórico → payload_sha256 e record_hash divergem
  led.records[0].payload = led.records[0].payload.replace('c'.repeat(8), 'e'.repeat(8));
  const v = BT.verifyChain(led);
  assert.equal(v.valid, false);
  assert.ok(['payload_sha256', 'record_hash'].includes(v.reason));
});

test('saveLedger/loadLedger roundtrip + head_hash', () => {
  const led = BT.emptyLedger();
  BT.ensureAgents(led);
  BT.appendRecord(led, { kind: 'genesis', ecosystem_sha256: 'f'.repeat(64) });
  BT.saveLedger(led);
  const loaded = BT.loadLedger();
  assert.equal(loaded.records.length, 1);
  assert.equal(loaded.head_hash, loaded.records[0].record_hash);
  assert.ok(BT.verifyChain(loaded).valid);
});

test('snapshotForgeState: sha256 do estado presente + tolerante a ausentes', () => {
  fs.writeFileSync(path.join(TMP, '.forge', 'ledger-state.json'), '{"height":7,"blocksMined":6}');
  fs.writeFileSync(path.join(TMP, '.forge', 'brain.json'), '{"cycle":3,"fitness":0.843}');
  const snap = BT.snapshotForgeState();
  assert.match(snap.ecosystem_sha256, /^[0-9a-f]{64}$/);
  assert.match(snap.files['ledger-state.json'], /^[0-9a-f]{64}$/);
  assert.equal(snap.files['heartbeat.json'], null); // arquivo ausente → null (gracioso)
  const snap2 = BT.snapshotForgeState();
  assert.equal(snap.ecosystem_sha256, snap2.ecosystem_sha256); // determinístico
  fs.writeFileSync(path.join(TMP, '.forge', 'brain.json'), '{"cycle":4,"fitness":0.9}');
  const snap3 = BT.snapshotForgeState();
  assert.notEqual(snap.ecosystem_sha256, snap3.ecosystem_sha256); // estado mudou → âncora muda
});

// ── Payroll (offline — degradação graciosa, sem rede nos testes) ────────────
test('tickBaitTreasury dry-run (offline): payroll simulado, âncora encadeada, ledger não salvo', async () => {
  fs.rmSync(process.env.BAIT_LEDGER_PATH, { force: true }); // estado limpo
  const summary = await BT.tickBaitTreasury({ dryRun: true });
  assert.equal(summary.tick, 'bait-treasury');
  assert.equal(summary.loop, 'perpetuo');
  assert.equal(summary.payroll.length, 8);
  assert.ok(summary.payroll.every((p) => p.action === 'dry-run'));
  assert.equal(summary.anchored, true);
  assert.equal(summary.chain_valid, true);
  assert.equal(summary.records, 1); // ledger de teste começou vazio
  assert.equal(summary.offline_mode, true); // API base inacessível → degradação graciosa
  assert.equal(BT.loadLedger(), null); // dry-run não persiste
});

test('tickBaitTreasury --no-claim: ancora sem tocar no faucet', async () => {
  fs.rmSync(process.env.BAIT_LEDGER_PATH, { force: true }); // estado limpo
  const s1 = await BT.tickBaitTreasury({ claim: false });
  assert.ok(s1.payroll.every((p) => p.action === 'disabled'));
  assert.equal(s1.chain_valid, true);
  assert.equal(s1.records, 1);
  const loaded = BT.loadLedger();
  assert.equal(loaded.records.length, 1);
  assert.ok(BT.verifyChain(loaded).valid);
});

test('quantia oficial: 10 BAIT/dia (DAILY_RATE_BAIT)', () => {
  assert.equal(BT.DAILY_RATE_BAIT, 10);
});
test('reconcileAgent: adota claim minerado do servidor sem duplicar', () => {
  const st = { balance_bait: 20, last_claim: 100, last_txid: 'old', last_status: 'queued_broadcast' };
  const srv = { ok: true, balance_bait: 10, status: 'mined', txid: 'new', last_claim: 200 };
  const r = BT.reconcileAgent(st, srv);
  assert.equal(r.reconciled, true); assert.equal(r.confirmed, true);
  assert.equal(st.balance_bait, 30); assert.equal(st.last_txid, 'new'); assert.equal(st.last_status, 'mined');
  const r2 = BT.reconcileAgent(st, srv); // idempotente
  assert.equal(st.balance_bait, 30); assert.equal(r2.confirmed, true);
});
test('reconcileAgent: queued nunca vira confirmado', () => {
  const st = { balance_bait: 0, last_claim: 0, last_txid: '', last_status: 'registered' };
  const r = BT.reconcileAgent(st, { ok: true, balance_bait: 10, status: 'queued_broadcast', txid: 't', last_claim: 5 });
  assert.equal(r.confirmed, false);
});

// ── Guarda defensiva (auditoria 2026-12-25): kill-switch, estado corrompido,
//    idempotência do payroll. Padrão sem kill-switch = comportamento atual. ──
test('kill-switch: padrão desligado, só valores explícitos ligam', () => {
  assert.equal(BT.killSwitchOn({}), false);
  assert.equal(BT.killSwitchOn({ BAIT_KILL_SWITCH: '' }), false);
  assert.equal(BT.killSwitchOn({ BAIT_KILL_SWITCH: '0' }), false);
  assert.equal(BT.killSwitchOn({ BAIT_KILL_SWITCH: 'false' }), false);
  for (const v of ['1', 'true', 'on', 'yes', ' ON ']) {
    assert.equal(BT.killSwitchOn({ BAIT_KILL_SWITCH: v }), true, v);
  }
});

test('kill-switch acionado: tick para antes de rede/claim e sem escrever ledger', async () => {
  fs.rmSync(process.env.BAIT_LEDGER_PATH, { force: true });
  let calls = 0;
  const fetchImpl = async () => { calls++; throw new Error('não deveria chamar rede'); };
  const s = await BT.tickBaitTreasury({ env: { BAIT_KILL_SWITCH: '1' }, fetchImpl });
  assert.equal(s.kill_switch, true);
  assert.equal(s.blocked, 'kill_switch');
  assert.equal(s.payroll.length, 0);
  assert.equal(s.anchored, false);
  assert.equal(calls, 0);
  assert.equal(fs.existsSync(process.env.BAIT_LEDGER_PATH), false);
});

test('ledger corrompido: erro visível + backup, nunca ledger vazio silencioso', async () => {
  fs.writeFileSync(process.env.BAIT_LEDGER_PATH, '{isto não é json');
  assert.throws(() => BT.loadLedger(), /corrompido/);
  const backups = fs.readdirSync(TMP).filter((f) => f.includes('.corrupt-'));
  assert.equal(backups.length, 1);
  assert.equal(fs.readFileSync(path.join(TMP, backups[0]), 'utf8'), '{isto não é json');
  // original preservado (não sobrescrito) e tick aborta antes de claim
  assert.equal(fs.readFileSync(process.env.BAIT_LEDGER_PATH, 'utf8'), '{isto não é json');
  let calls = 0;
  await assert.rejects(
    BT.tickBaitTreasury({ fetchImpl: async () => { calls++; throw new Error('rede'); } }),
    /corrompido/,
  );
  assert.equal(calls, 0);
  // estrutura inválida também é corrompido; ausente continua null
  fs.writeFileSync(process.env.BAIT_LEDGER_PATH, '{"records":"não-array"}');
  assert.throws(() => BT.loadLedger(), /corrompido/);
  fs.rmSync(process.env.BAIT_LEDGER_PATH, { force: true });
  assert.equal(BT.loadLedger(), null);
  for (const f of fs.readdirSync(TMP).filter((f) => f.includes('.corrupt-'))) {
    fs.rmSync(path.join(TMP, f), { force: true });
  }
});

test('idempotência payroll: 2 ticks no mesmo dia = 1 claim por agente', async () => {
  fs.rmSync(process.env.BAIT_LEDGER_PATH, { force: true });
  const server = new Map(); // agent_id -> {txid,last_claim}
  let claimPosts = 0;
  const fetchImpl = async (url, init = {}) => {
    const u = String(url);
    const json = (body) => ({ ok: true, status: 200, json: async () => body });
    if (u.endsWith('/status')) return json({ chain_height: 1, chain_valid: true });
    if (u.includes('/faucet/balance/')) {
      const id = decodeURIComponent(u.split('/faucet/balance/')[1]);
      const rec = server.get(id);
      return json(rec
        ? { balance_bait: 10, status: 'queued_broadcast', txid: rec.txid, last_claim: rec.last_claim }
        : { balance_bait: 0, status: '', txid: '', last_claim: 0 });
    }
    if (u.endsWith('/faucet/public-claim')) {
      claimPosts++;
      const { agent_id } = JSON.parse(init.body);
      const rec = { txid: `tx-${agent_id}`, last_claim: Math.floor(Date.now() / 1000) };
      server.set(agent_id, rec);
      return json({ ok: true, status: 'queued_broadcast', txid: rec.txid, amount_bait: 10 });
    }
    return { ok: false, status: 404, json: async () => ({ error: 'not_found' }) };
  };
  const s1 = await BT.tickBaitTreasury({ fetchImpl });
  assert.equal(s1.paid_this_tick, 8);
  assert.equal(claimPosts, 8);
  const s2 = await BT.tickBaitTreasury({ fetchImpl });
  assert.equal(s2.paid_this_tick, 0);
  assert.equal(claimPosts, 8, 'segundo tick não redispara claim (cooldown+reconciliação)');
  assert.ok(s2.payroll.every((p) => p.action === 'cooldown'));
  assert.equal(s2.total_balance_bait, 80, 'saldo não duplica');
});
