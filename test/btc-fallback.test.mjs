// ═══════════════════════════════════════════════════════════════════════════
// TICK 10 btc-fallback — testes do fundo BTC como fallback da tesouraria
// Parâmetros nativos, regra de cobertura por obrigação e compliance in kind.
// ═══════════════════════════════════════════════════════════════════════════
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// ── Sandbox: ledger e .forge em diretório temporário (antes do import) ──────
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'btc-fallback-test-'));
process.env.BAIT_LEDGER_PATH = path.join(TMP, 'bait-ledger.json');
process.env.BAIT_FORGE_DIR = path.join(TMP, '.forge');
process.env.BAIT_API_BASE = 'http://127.0.0.1:1'; // testes 100% offline (recusa rápido)
fs.mkdirSync(process.env.BAIT_FORGE_DIR, { recursive: true });

const FB = await import('../src/bait/fallback.mjs');
const { allocateInvestment } = await import('../src/bait/investment.mjs');
const BT = await import('../scripts/bait-treasury.mjs');

const plan = allocateInvestment({ btc: 1 });

// ── Parâmetros nativos ───────────────────────────────────────────────────────
test('parâmetros nativos: valores vivos e objeto congelado', () => {
  const p = FB.fallbackParams();
  assert.equal(p.FALLBACK_RESERVE_AREA, 'reserva-operacional');
  assert.equal(p.FALLBACK_COVERED_PAYROLL_DAYS, 1);
  assert.equal(p.FALLBACK_OBLIGATION_BAIT, 10);
  assert.equal(p.FALLBACK_BACKING_ID, 'fundo-btc/reserva-operacional');
  assert.equal(Object.isFrozen(p), true);
});

test('parâmetro de obrigação âncora a taxa viva do roster (anti-drift)', () => {
  assert.equal(FB.FALLBACK_OBLIGATION_BAIT, BT.DAILY_RATE_BAIT);
  assert.equal(BT.DAILY_RATE_BAIT, 10);
});

// ── Reserva do fundo ─────────────────────────────────────────────────────────
test('reserva do fundo: linha viva do plano (0.10 BTC, 10% do fundo)', () => {
  const line = FB.reserveLine(plan);
  assert.equal(line.area, 'reserva-operacional');
  assert.equal(line.btc, 0.1);
  const st = FB.fallbackState({ plan, rosterSize: BT.ROSTER.length, queuedObligations: 0 });
  assert.equal(st.reserve.btc, 0.1);
  assert.equal(st.reserve.share_of_fund, 0.1);
  assert.equal(st.fund.total_btc, 1);
  assert.equal(st.fund.areas, 5);
});

test('reserva é a única linha do plano fora do caminho crítico de código', () => {
  const isolated = plan.lines.filter((l) => l.gate.includes('não entra no caminho crítico'));
  assert.equal(isolated.length, 1);
  assert.equal(isolated[0].area, FB.FALLBACK_RESERVE_AREA);
});

// ── Aritmética das obrigações ────────────────────────────────────────────────
test('obrigação diária: 8 agentes × 10 BAIT = 80 BAIT/dia · teto de fila = 8', () => {
  const st = FB.fallbackState({ plan, rosterSize: 8, queuedObligations: 0 });
  assert.equal(st.obligation.daily_bait, 80);
  assert.equal(st.coverage.max_covered_obligations, 8);
  assert.equal(st.coverage.payroll_days_covered, 1);
});

// ── Regra de cobertura (fronteira exata) ─────────────────────────────────────
test('fila vazia: standby e coberta', () => {
  const st = FB.fallbackState({ plan, rosterSize: 8, queuedObligations: 0 });
  assert.equal(st.state, 'standby');
  assert.equal(st.coverage.covered, true);
  assert.equal(st.coverage.queued_obligations, 0);
});

test('fila no teto (8): active e coberta', () => {
  const st = FB.fallbackState({ plan, rosterSize: 8, queuedObligations: 8 });
  assert.equal(st.state, 'active');
  assert.equal(st.coverage.covered, true);
});

test('fila acima do teto (9): reserva descoberta — escala ao loop', () => {
  const st = FB.fallbackState({ plan, rosterSize: 8, queuedObligations: 9 });
  assert.equal(st.state, 'active');
  assert.equal(st.coverage.covered, false);
});

// ── Respaldo por obrigação (backing annotation) ──────────────────────────────
test('obrigação queued_offline recebe backed_by do fundo', () => {
  const entry = FB.annotateBacking({ agent_id: 'forge3d:heartbeat', action: 'queued_offline', amount_bait: 0 });
  assert.equal(entry.backed_by, 'fundo-btc/reserva-operacional');
});

test('entrada paga ou em cooldown não recebe backed_by', () => {
  const claimed = FB.annotateBacking({ agent_id: 'forge3d:heartbeat', action: 'claimed', amount_bait: 10 });
  const cooldown = FB.annotateBacking({ agent_id: 'forge3d:relay', action: 'cooldown' });
  assert.equal('backed_by' in claimed, false);
  assert.equal('backed_by' in cooldown, false);
});

// ── Compliance in kind ───────────────────────────────────────────────────────
test('compliance: sem custódia, sem câmbio, sem preço fiat ou BAIT↔BTC inventado', () => {
  const st = FB.fallbackState({ plan, rosterSize: 8, queuedObligations: 0 });
  assert.equal(st.compliance.custody, false);
  assert.equal(st.compliance.exchange, false);
  assert.equal(st.compliance.fiat_price_invented, false);
  assert.equal(st.compliance.bait_btc_rate_invented, false);
  const flat = JSON.stringify(st);
  assert.equal(/"(bait_btc_rate|btc_per_bait|usd|brl)"/i.test(flat), false);
});

// ── Robustez ─────────────────────────────────────────────────────────────────
test('fallbackState rejeita plano sem a linha da reserva', () => {
  const broken = { plan: 'x', totalBtc: 1, lines: plan.lines.filter((l) => l.area !== 'reserva-operacional'), compliance: {} };
  assert.throws(() => FB.fallbackState({ plan: broken, rosterSize: 8, queuedObligations: 0 }), /linha do fundo ausente/);
});

test('fallbackState rejeita fila negativa ou roster inválido', () => {
  assert.throws(() => FB.fallbackState({ plan, rosterSize: 8, queuedObligations: -1 }), /queuedObligations/);
  assert.throws(() => FB.fallbackState({ plan, rosterSize: 0, queuedObligations: 0 }), /rosterSize/);
});

test('liveFallbackState avalia o plano vivo sem conversão', () => {
  const st = FB.liveFallbackState({ rosterSize: BT.ROSTER.length, queuedObligations: 0 });
  assert.equal(st.fund.plan, 'forge-1btc-expansion');
  assert.equal(st.coverage.backing, FB.FALLBACK_BACKING_ID);
});
