// BAIT/Forge · TICK 10 — Fundo BTC como fallback da tesouraria (camada nativa)
//
// DOUTRINA (alinha docs/BAIT_FORGE_FASE0.md + src/bait/investment.mjs):
// o fundo de 1 BTC autorizado (2026-12-23) é PLANO E RESERVA — nada de custódia,
// compra, venda, câmbio, endereço externo ou chave. O fallback NÃO inventa
// conversão BAIT↔BTC nem preço fiat: o respaldo é POR OBRIGAÇÃO (in kind) —
// cada obrigação de payroll em fila é respaldada pela reserva do fundo,
// jamais convertida em valor.
//
// SEMÂNTICA NATIVA (lida das constantes vivas, sem números copiados):
//   - A linha 'reserva-operacional' do plano (0.10 BTC) é o único recurso do
//     fundo declarado FORA do caminho crítico de código — logo é o bucket
//     disponível para backup da tesouraria.
//   - Quando a mainnet b'AI'tcoin está inalcançável, o payroll entra em fila
//     (queued_offline) e cada obrigação em fila recebe backed_by do fundo.
//   - A reserva respalda no máximo FALLBACK_COVERED_PAYROLL_DAYS dia de payroll
//     (fila ≤ roster × dias): o loop retenta a cada 30 min e o cooldown do
//     faucet é de 24 h, então 1 dia é o teto de fila que a reserva cobre.
//
// O estado do fallback é ancorado no ledger sha256 da tesouraria a cada tick
// (payload do registro forge3d-state-anchor) — auditável e imutável via git.

import { allocateInvestment } from './investment.mjs';

// ── Parâmetros nativos sistêmicos do fallback ────────────────────────────────
export const FALLBACK_RESERVE_AREA = 'reserva-operacional'; // linha do plano usada como bucket
export const FALLBACK_COVERED_PAYROLL_DAYS = 1; // teto de dias de payroll respaldados
export const FALLBACK_OBLIGATION_BAIT = 10; // BAIT/agente/dia — espelha DAILY_RATE_BAIT do roster
export const FALLBACK_BACKING_ID = 'fundo-btc/reserva-operacional'; // identificador do respaldo

/** Parâmetros nativos exportados (âncora anti-alucinação da documentação). */
export function fallbackParams() {
  return Object.freeze({
    FALLBACK_RESERVE_AREA,
    FALLBACK_COVERED_PAYROLL_DAYS,
    FALLBACK_OBLIGATION_BAIT,
    FALLBACK_BACKING_ID,
  });
}

/** Linha do plano que serve de bucket do fallback. */
export function reserveLine(plan) {
  return plan.lines.find((l) => l.area === FALLBACK_RESERVE_AREA) || null;
}

/**
 * Estado do fallback do fundo BTC para a tesouraria.
 * Determinístico: depende só do plano vivo, do roster e da fila observada.
 */
export function fallbackState({ plan, rosterSize, queuedObligations = 0 }) {
  const line = reserveLine(plan);
  if (!line) throw new Error(`linha do fundo ausente no plano: ${FALLBACK_RESERVE_AREA}`);
  if (!Number.isInteger(rosterSize) || rosterSize <= 0) throw new RangeError('rosterSize precisa ser inteiro positivo');
  if (!Number.isInteger(queuedObligations) || queuedObligations < 0) {
    throw new RangeError('queuedObligations precisa ser inteiro ≥ 0');
  }

  const dailyObligationBait = rosterSize * FALLBACK_OBLIGATION_BAIT;
  const maxCoveredObligations = rosterSize * FALLBACK_COVERED_PAYROLL_DAYS;
  const covered = queuedObligations <= maxCoveredObligations;

  return {
    version: 1,
    fund: {
      plan: plan.plan,
      total_btc: plan.totalBtc,
      areas: plan.lines.length,
    },
    reserve: {
      area: line.area,
      btc: line.btc,
      share_of_fund: Number((line.btc / plan.totalBtc).toFixed(8)),
      purpose: line.purpose,
    },
    obligation: {
      per_agent_day_bait: FALLBACK_OBLIGATION_BAIT,
      roster_size: rosterSize,
      daily_bait: dailyObligationBait,
    },
    coverage: {
      queued_obligations: queuedObligations,
      max_covered_obligations: maxCoveredObligations,
      payroll_days_covered: FALLBACK_COVERED_PAYROLL_DAYS,
      covered,
      backing: FALLBACK_BACKING_ID,
    },
    state: queuedObligations > 0 ? 'active' : 'standby',
    compliance: {
      custody: false,
      exchange: false,
      fiat_price_invented: false,
      bait_btc_rate_invented: false,
      note: 'respaldo por obrigação (in kind) — nenhuma conversão BAIT↔BTC ou preço fiat é inventada',
    },
  };
}

/** Anota uma entrada de payroll com o respaldo do fundo quando está em fila offline. */
export function annotateBacking(entry) {
  if (!entry || entry.action !== 'queued_offline') return entry;
  return { ...entry, backed_by: FALLBACK_BACKING_ID };
}

/** Estado do fallback avaliado direto do plano vivo + roster vivo (atalho do gate). */
export function liveFallbackState({ rosterSize, queuedObligations = 0 } = {}) {
  return fallbackState({
    plan: allocateInvestment({ btc: 1 }),
    rosterSize,
    queuedObligations,
  });
}
