#!/usr/bin/env node
// TICK 10 — gate executável do fundo BTC como fallback (end to end)
//
// Mesmo espírito de scripts/investment-validate.mjs: sequência fixa de gates,
// exit 0 = verdes / 1 = qualquer vermelho, artefato de prova versionado
// (.forge/btc-fallback.json). Zero deps, zero vendor.
//
// O fallback é validado contra o PLANO VIVO do fundo (src/bait/investment.mjs)
// e a MAINNET LIVE da b'AI'tcoin (scripts/bait-treasury.mjs) — nada é simulado:
// o estado do fallback é o estado real observado (fila offline vazia → standby;
// mainnet inalcançável → active com respaldo das obrigações em fila).
//
// Gates:
//   1. fund_integrity       — plano vivo: 5 áreas, Σ frações = 1 BTC, reserva presente
//   2. reserve_isolation    — a reserva é a linha fora do caminho crítico de código
//   3. params_anchored      — constantes nativas do fallback ≡ âncoras vivas do roster
//   4. obligation_math      — 8 agentes × 10 BAIT = 80 BAIT/dia · teto de fila = 8
//   5. coverage_rule        — fila ≤ teto ⇒ covered (fronteira: 8 cobre, 9 não)
//   6. wiring_live          — tick da tesouraria (dry-run, mainnet live) expõe fallback
//   7. mainnet_snapshot     — cadeia live (chain_height/chain_valid) capturada no artefato
//   8. no_invented_rate     — nenhum câmbio BAIT↔BTC nem preço fiat é inventado
//   9. artifact             — .forge/btc-fallback.json gravado e conferido

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  fallbackParams, fallbackState, liveFallbackState, reserveLine,
  FALLBACK_RESERVE_AREA, FALLBACK_COVERED_PAYROLL_DAYS, FALLBACK_OBLIGATION_BAIT,
  FALLBACK_BACKING_ID,
} from '../src/bait/fallback.mjs';
import { allocateInvestment } from '../src/bait/investment.mjs';
import { ROSTER, DAILY_RATE_BAIT, mainnetStatus, tickBaitTreasury, loadLedger } from './bait-treasury.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const ARTIFACT = join(ROOT, '.forge', 'btc-fallback.json');

const gates = [];
const gate = (name, fn) => {
  try {
    gates.push({ name, ok: true, detail: fn() });
  } catch (err) {
    gates.push({ name, ok: false, detail: String(err.message ?? err) });
  }
};
const gateAsync = async (name, fn) => {
  try {
    gates.push({ name, ok: true, detail: await fn() });
  } catch (err) {
    gates.push({ name, ok: false, detail: String(err.message ?? err) });
  }
};

const plan = allocateInvestment({ btc: 1 });

// ── Gate 1: integridade do fundo (plano vivo) ────────────────────────────────
gate('fund_integrity', () => {
  const sum = plan.lines.reduce((a, l) => a + l.btc, 0);
  if (plan.lines.length !== 5) throw new Error(`esperadas 5 áreas, encontradas ${plan.lines.length}`);
  if (Math.abs(sum - 1) > 1e-9) throw new Error(`soma das frações ${sum} ≠ 1 BTC`);
  if (plan.totalBtc !== 1) throw new Error(`totalBtc ${plan.totalBtc} ≠ 1`);
  if (!reserveLine(plan)) throw new Error(`linha ${FALLBACK_RESERVE_AREA} ausente do plano`);
  return `5 áreas · Σ = 1 BTC · reserva '${FALLBACK_RESERVE_AREA}' presente (${reserveLine(plan).btc} BTC)`;
});

// ── Gate 2: isolamento da reserva (única linha fora do caminho crítico) ──────
gate('reserve_isolation', () => {
  const line = reserveLine(plan);
  if (!line.gate.includes('não entra no caminho crítico')) {
    throw new Error(`gate da reserva não a isola do caminho crítico: "${line.gate}"`);
  }
  const others = plan.lines.filter((l) => l.area !== FALLBACK_RESERVE_AREA);
  const leaky = others.filter((l) => l.gate.includes('não entra no caminho crítico'));
  if (leaky.length) throw new Error(`outras linhas fora do caminho crítico: ${leaky.map((l) => l.area).join(', ')}`);
  return `reserva isolada do caminho crítico — único bucket do fundo disponível para backup`;
});

// ── Gate 3: parâmetros nativos ancorados nas constantes vivas ─────────────────
gate('params_anchored', () => {
  const p = fallbackParams();
  if (p.FALLBACK_RESERVE_AREA !== FALLBACK_RESERVE_AREA) throw new Error('FALLBACK_RESERVE_AREA diverge');
  if (p.FALLBACK_COVERED_PAYROLL_DAYS !== 1) throw new Error(`FALLBACK_COVERED_PAYROLL_DAYS = ${p.FALLBACK_COVERED_PAYROLL_DAYS} ≠ 1`);
  if (p.FALLBACK_OBLIGATION_BAIT !== DAILY_RATE_BAIT) {
    throw new Error(`FALLBACK_OBLIGATION_BAIT ${p.FALLBACK_OBLIGATION_BAIT} ≠ DAILY_RATE_BAIT ${DAILY_RATE_BAIT}`);
  }
  if (p.FALLBACK_BACKING_ID !== FALLBACK_BACKING_ID) throw new Error('FALLBACK_BACKING_ID diverge');
  if (Object.isFrozen(p) !== true) throw new Error('fallbackParams() não está congelado');
  return `4 parâmetros nativos congelados · FALLBACK_OBLIGATION_BAIT ≡ DAILY_RATE_BAIT = ${DAILY_RATE_BAIT} (âncora viva do roster)`;
});

// ── Gate 4: aritmética das obrigações (recontagem independente) ───────────────
gate('obligation_math', () => {
  const rosterSize = ROSTER.length;
  const daily = rosterSize * FALLBACK_OBLIGATION_BAIT;
  const maxCovered = rosterSize * FALLBACK_COVERED_PAYROLL_DAYS;
  const st = fallbackState({ plan, rosterSize, queuedObligations: 0 });
  if (st.obligation.daily_bait !== daily) throw new Error(`daily_bait ${st.obligation.daily_bait} ≠ ${daily}`);
  if (st.coverage.max_covered_obligations !== maxCovered) {
    throw new Error(`max_covered ${st.coverage.max_covered_obligations} ≠ ${maxCovered}`);
  }
  if (daily !== 80) throw new Error(`obrigação diária ${daily} ≠ 80 BAIT (8 agentes × 10 BAIT)`);
  return `${rosterSize} agentes × ${FALLBACK_OBLIGATION_BAIT} BAIT = ${daily} BAIT/dia · teto de fila = ${maxCovered} obrigações (${FALLBACK_COVERED_PAYROLL_DAYS} dia)`;
});

// ── Gate 5: regra de cobertura (fronteira exata, sem simulação) ───────────────
gate('coverage_rule', () => {
  const rosterSize = ROSTER.length;
  const atZero = fallbackState({ plan, rosterSize, queuedObligations: 0 });
  const atMax = fallbackState({ plan, rosterSize, queuedObligations: rosterSize });
  const overMax = fallbackState({ plan, rosterSize, queuedObligations: rosterSize + 1 });
  if (atZero.state !== 'standby' || atZero.coverage.covered !== true) throw new Error('fila vazia deveria ser standby coberta');
  if (atMax.state !== 'active' || atMax.coverage.covered !== true) throw new Error(`fila = teto (${rosterSize}) deveria ser active coberta`);
  if (overMax.coverage.covered !== false) throw new Error(`fila = teto+1 (${rosterSize + 1}) deveria descobrir a reserva`);
  return `fronteira conferida: 0 → standby · ${rosterSize} → active coberta · ${rosterSize + 1} → descoberta (escala ao loop)`;
});

// ── Gate 6: fiação viva — tick seco da tesouraria expõe o fallback ────────────
await gateAsync('wiring_live', async () => {
  const origLog = console.log;
  console.log = () => {}; // o tick seco imprime o summary dele — o gate reporta a própria linha
  let summary;
  try {
    summary = await tickBaitTreasury({ dryRun: true, claim: false });
  } finally {
    console.log = origLog;
  }
  const fb = summary.fallback;
  if (!fb) throw new Error('tick da tesouraria não expôs summary.fallback');
  if (fb.reserve.btc !== 0.1) throw new Error(`reserva do tick ${fb.reserve.btc} ≠ 0.10 BTC`);
  if (fb.coverage.backing !== FALLBACK_BACKING_ID) throw new Error('backing do tick diverge do parâmetro nativo');
  if (summary.chain_valid !== true) throw new Error('ledger sha256 inválido no tick seco');
  const queued = summary.payroll.filter((p) => p.action === 'queued_offline');
  if (queued.some((p) => p.backed_by !== FALLBACK_BACKING_ID)) {
    throw new Error('obrigação em fila sem backed_by do fundo');
  }
  return `tick seco live (mainnet ${summary.mainnet?.reachable ? 'online' : 'offline'}) · fallback ${fb.state} · reserva ${fb.reserve.btc} BTC · chain_valid`;
});

// ── Gate 7: snapshot da mainnet live ──────────────────────────────────────────
let mainnetSnap = null;
await gateAsync('mainnet_snapshot', async () => {
  const net = await mainnetStatus();
  mainnetSnap = net;
  if (net.reachable) {
    if (!(net.chain_height > 0)) throw new Error(`chain_height inválido: ${net.chain_height}`);
    if (net.chain_valid === false) throw new Error('chain_valid = false na mainnet live');
    return `mainnet live: chain_height ${net.chain_height} · chain_valid ${net.chain_valid} · versão ${net.version ?? 'n/d'}`;
  }
  return `mainnet inalcançável (${net.error}) — fallback é o caminho vivo neste estado (artefato registra offline)`;
});

// ── Gate 8: nenhum câmbio inventado ───────────────────────────────────────────
gate('no_invented_rate', () => {
  const st = liveFallbackState({ rosterSize: ROSTER.length, queuedObligations: 0 });
  const flat = JSON.stringify(st);
  if (/"(bait_btc_rate|bait_per_btc|btc_per_bait|usd|brl|price)"/i.test(flat)) {
    throw new Error('campo de câmbio/preço detectado no estado do fallback');
  }
  const c = st.compliance;
  if (c.custody !== false || c.exchange !== false || c.fiat_price_invented !== false || c.bait_btc_rate_invented !== false) {
    throw new Error('flags de compliance divergem');
  }
  return 'respaldo in kind sem câmbio · custody/exchange/fiat/bait_btc_rate = false';
});

// ── Artefato de prova + veredicto (espelho do proof_artifact do TICK 9) ───────
const ok8 = gates.every((g) => g.ok);
const status = {
  schema_version: 1,
  tick: 'btc-fallback',
  loop: 'perpetuo',
  validated_at: new Date().toISOString(),
  ok: ok8,
  gates: {
    total: gates.length,
    passed: gates.filter((g) => g.ok).length,
    failed: gates.filter((g) => !g.ok).length,
  },
  results: gates,
  fallback: liveFallbackState({ rosterSize: ROSTER.length, queuedObligations: 0 }),
  mainnet: mainnetSnap,
  params: fallbackParams(),
  ledger_head: (() => {
    try {
      const l = loadLedger();
      return l ? { records: l.records.length, head_hash: l.head_hash } : null;
    } catch {
      return null;
    }
  })(),
  mirror: 'mesmo espírito de scripts/investment-validate.mjs (exit 0/1 + artefato de prova)',
};

gate('proof_artifact', () => {
  mkdirSync(dirname(ARTIFACT), { recursive: true });
  writeFileSync(ARTIFACT, `${JSON.stringify(status, null, 2)}\n`);
  const back = JSON.parse(readFileSync(ARTIFACT, 'utf8'));
  if (back.ok !== ok8 || back.gates.total !== gates.length || back.params.FALLBACK_OBLIGATION_BAIT !== FALLBACK_OBLIGATION_BAIT) {
    throw new Error('artefato gravado diverge do estado do fallback');
  }
  return `${join('.forge', 'btc-fallback.json')} gravado e conferido (${gates.length} gates avaliados)`;
});

const finalOk = gates.every((g) => g.ok);
for (const g of gates) console.log(`${g.ok ? '✓' : '✗'} ${g.name} — ${g.detail}`);
console.log(finalOk
  ? `\nBTC FALLBACK GREEN → .forge/btc-fallback.json — fundo BTC validado como fallback da tesouraria (${gates.filter((g) => g.ok).length}/${gates.length} gates)`
  : `\nFALHA: gate vermelho — ver .forge/btc-fallback.json`);
process.exit(finalOk ? 0 : 1);
