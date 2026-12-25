import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bait-circulation-'));
process.env.BAIT_CIRCULATION_PATH = path.join(tmp, 'circulation.json');
process.env.BAIT_LEDGER_PATH = path.join(tmp, 'ledger.json');
process.env.BAIT_FORGE_DIR = tmp;

const BC = await import('../scripts/bait-circulation.mjs');
const BT = await import('../scripts/bait-treasury.mjs');

const ledgerWith = (balance, status = 'mined') => {
  const ledger = BT.emptyLedger();
  BT.ensureAgents(ledger);
  for (const a of BT.ROSTER) {
    ledger.agents[a.id].balance_bait = balance;
    ledger.agents[a.id].last_status = status;
  }
  return ledger;
};

const product = (over = {}) => ({
  id: 'lst_oracle', nome: 'Oracle Feed', category: 'oracle_data',
  seller: '@terceiro', price_saitoshis: 100_000_000, active: true, ...over,
});

test('plano: compra útil de terceiro dentro do teto e da reserva', () => {
  const plan = BC.planCirculation({
    ledger: ledgerWith(20), products: [product()], state: BC.emptyState(), day: '2026-12-25',
  });
  assert.equal(plan.length, BT.ROSTER.length);
  assert.ok(plan.every((p) => p.price_sats <= BC.DAILY_SPEND_CAP_BAIT * BC.SATS_PER_BAIT));
});

test('plano: sem salário minerado ou sem reserva, ninguém gasta', () => {
  assert.equal(BC.planCirculation({
    ledger: ledgerWith(20, 'queued_broadcast'), products: [product()],
    state: BC.emptyState(), day: '2026-12-25',
  }).length, 0);
  assert.equal(BC.planCirculation({
    ledger: ledgerWith(12), products: [product()],
    state: BC.emptyState(), day: '2026-12-25',
  }).length, 0); // 12 - 3 < reserva de 10
});

test('plano: wash trading e rendimento são recusados', () => {
  const plan = BC.planCirculation({
    ledger: ledgerWith(50),
    products: [
      product({ id: 'self', seller: 'forge3d:fabric' }),
      product({ id: 'self2', seller: '@fabric' }),
      product({ id: 'arb', nome: 'Arbitrage profit', category: 'data_processing' }),
      product({ id: 'stake', nome: 'Staking APY', category: 'oracle_data' }),
      product({ id: 'caro', price_saitoshis: 400_000_000 }),
    ],
    state: BC.emptyState(), day: '2026-12-25',
  });
  assert.equal(plan.length, 0);
});

test('plano: uma compra por agente por dia (idempotência)', () => {
  const state = BC.emptyState();
  state.purchases.push({ day: '2026-12-25', agent_id: BT.ROSTER[0].id, amount_sats: 1 });
  const plan = BC.planCirculation({
    ledger: ledgerWith(20), products: [product()], state, day: '2026-12-25',
  });
  assert.ok(!plan.some((p) => p.agent_id === BT.ROSTER[0].id));
  assert.equal(BC.idempotencyKey('a', '2026-12-25', 'x'), BC.idempotencyKey('a', '2026-12-25', 'x'));
});

test('prova de compra: confirmed sem txid NÃO é circulação', () => {
  assert.equal(BC.purchaseProofOk({ status: 'confirmed', amount_saitoshis: 100 }, 100), false);
  assert.equal(BC.purchaseProofOk(
    { status: 'confirmed', amount_saitoshis: 100, txid: 'a'.repeat(64) }, 100), true);
  assert.equal(BC.purchaseProofOk(
    { status: 'settled', amount_saitoshis: 90, settlement_txid: 'b'.repeat(64) }, 100), false);
});

const fakeFetch = (routes, calls) => async (url, init = {}) => {
  calls.push({ url: String(url), method: init.method || 'GET' });
  for (const [match, resp] of routes) {
    if (String(url).includes(match)) {
      return { ok: resp.status < 300, status: resp.status, json: async () => resp.body };
    }
  }
  return { ok: false, status: 404, json: async () => ({ error: 'not_found' }) };
};

test('tick: loja sem liquidação provada recebe ZERO POST de compra', async () => {
  const calls = [];
  const summary = await BC.tickCirculation({
    day: '2026-12-25', ledger: ledgerWith(50), state: BC.emptyState(),
    fetchImpl: fakeFetch([
      ['/marketplace/products', { status: 200, body: { products: [product()] } }],
      ['/marketplace', { status: 200, body: { ok: true, listings: 1, active: 1 } }],
    ], calls),
  });
  assert.equal(summary.blocked, 'liquidacao_nao_provada_sem_txid');
  assert.equal(summary.purchased.length, 0);
  assert.equal(calls.filter((c) => c.method === 'POST').length, 0);
});

test('tick: loja fora do ar (404) bloqueia nomeado, sem fabricar fluxo', async () => {
  const calls = [];
  const summary = await BC.tickCirculation({
    day: '2026-12-25', ledger: ledgerWith(50), state: BC.emptyState(),
    fetchImpl: fakeFetch([], calls),
  });
  assert.equal(summary.blocked, 'loja_indisponivel_http_404');
  assert.equal(summary.settled_total_sats, 0);
});

test('tick: com liquidação provada + txid, a compra conta uma vez', async () => {
  const calls = [];
  const state = BC.emptyState();
  const summary = await BC.tickCirculation({
    day: '2026-12-25', ledger: ledgerWith(50), state,
    fetchImpl: fakeFetch([
      ['/marketplace/purchase', {
        status: 200,
        body: {
          ok: true, purchase_id: 'pur_1', status: 'settled',
          amount_saitoshis: 102_500_000, settlement_txid: 'c'.repeat(64),
        },
      }],
      ['/marketplace/products', { status: 200, body: { products: [product()] } }],
      ['/marketplace', { status: 200, body: { ok: true, settlement_proof: true } }],
    ], calls),
  });
  assert.equal(summary.blocked, null);
  assert.equal(summary.purchased.length, BT.ROSTER.length);
  assert.equal(state.purchases.length, BT.ROSTER.length);
  assert.ok(state.purchases.every((p) => /^[0-9a-f]{64}$/.test(p.txid)));
  assert.equal(summary.settled_total_sats, BT.ROSTER.length * 102_500_000);
});

test('manifesto de venda: serviços reais do roster, preço positivo', () => {
  const ids = new Set(BT.ROSTER.map((a) => a.id));
  assert.ok(BC.FORGE_SERVICES.length >= 3);
  for (const s of BC.FORGE_SERVICES) {
    assert.ok(ids.has(s.agent_id));
    assert.ok(s.price_sats > 0);
    assert.ok(BC.USEFUL_CATEGORIES.has(s.category));
  }
});

// ── Guarda defensiva (auditoria 2026-12-25) ────────────────────────────────
test('kill-switch acionado: zero fetch, zero compra, estado não escrito', async () => {
  const calls = [];
  const summary = await BC.tickCirculation({
    day: '2026-12-25', env: { BAIT_KILL_SWITCH: '1' },
    fetchImpl: fakeFetch([], calls),
  });
  assert.equal(summary.kill_switch, true);
  assert.equal(summary.blocked, 'kill_switch');
  assert.equal(summary.purchased.length, 0);
  assert.equal(calls.length, 0);
  assert.equal(BC.killSwitchOn({}), false, 'padrão desligado = comportamento atual');
});

test('estado corrompido: erro visível + backup, nunca vazio silencioso', async () => {
  fs.writeFileSync(process.env.BAIT_CIRCULATION_PATH, '###lixo');
  assert.throws(() => BC.loadState(), /corrompido/);
  const backups = fs.readdirSync(tmp).filter((f) => f.includes('.corrupt-'));
  assert.equal(backups.length, 1);
  const calls = [];
  await assert.rejects(
    BC.tickCirculation({ day: '2026-12-25', fetchImpl: fakeFetch([], calls) }),
    /corrompido/,
  );
  assert.equal(calls.length, 0, 'nenhum POST com estado corrompido');
  fs.rmSync(process.env.BAIT_CIRCULATION_PATH, { force: true });
  assert.deepEqual(BC.loadState().purchases, [], 'ausente = estado novo legítimo');
  for (const f of backups) fs.rmSync(path.join(tmp, f), { force: true });
});

test('idempotência circulação: 2 ticks no mesmo dia = 1 compra por agente', async () => {
  const calls = [];
  const state = BC.emptyState();
  const opts = {
    day: '2026-12-25', ledger: ledgerWith(50), state,
    fetchImpl: fakeFetch([
      ['/marketplace/purchase', {
        status: 200,
        body: {
          ok: true, purchase_id: 'pur_1', status: 'settled',
          amount_saitoshis: 100_000_000, settlement_txid: 'd'.repeat(64),
        },
      }],
      ['/marketplace/products', { status: 200, body: { products: [product()] } }],
      ['/marketplace', { status: 200, body: { ok: true, settlement_proof: true } }],
    ], calls),
  };
  const s1 = await BC.tickCirculation(opts);
  assert.equal(s1.purchased.length, BT.ROSTER.length);
  const postsAfterFirst = calls.filter((c) => c.method === 'POST').length;
  const s2 = await BC.tickCirculation(opts);
  assert.equal(s2.purchased.length, 0);
  assert.equal(calls.filter((c) => c.method === 'POST').length, postsAfterFirst,
    'segundo tick não redispara compra');
  assert.equal(state.purchases.length, BT.ROSTER.length, 'registro não duplica');
});
