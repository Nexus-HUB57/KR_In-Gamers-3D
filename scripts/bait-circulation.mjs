#!/usr/bin/env node
// ═══════════════════════════════════════════════════════════════════════════
// Circulação BAIT dos agentes Forge3D — fluxo constante, sem simulação
// ═══════════════════════════════════════════════════════════════════════════
// Direção (Lucas, 2026-12-25): os agentes recebem 10 BAIT/dia (payroll do
// bait-treasury) e devem fazer o BAIT CIRCULAR na AI Store — comprar
// serviços úteis de terceiros e, quando a loja permitir listar, vender os
// serviços reais da Forge3D. Fluxo constante e perpétuo: este tick roda no
// mesmo ciclo do bait-treasury (48x/dia).
//
// Protocolo Oficial — sem pressa, sem simulação:
//   1. NENHUMA compra é disparada enquanto a loja não declarar liquidação
//      real (settlement_proof). Compra "confirmed" sem txid, sem débito do
//      comprador e sem crédito do vendedor NÃO é circulação — é registro.
//      Disparar esse POST só inflaria volume falso. O tick registra o
//      bloqueio nomeado e espera o próximo ciclo.
//   2. Sem wash trading: vendedor do próprio roster Forge3D é recusado.
//      Circular entre os próprios 8 agentes seria volume fabricado.
//   3. Só serviço útil (allowlist), nada de arbitragem/staking/rendimento.
//   4. Teto de 3 BAIT/agente/dia (30% do salário) e reserva mínima de
//      10 BAIT intocada. Uma compra por agente por dia (idempotência).
//   5. Circulação só conta com prova: status liquidado + txid de 64 hex +
//      valor conferido. Sem prova, não entra no total — nunca.
//
// Auditoria que originou este desenho: docs/BAIT_CIRCULACAO_AGENTES.md
// Uso: node scripts/bait-circulation.mjs [--dry-run]
// ═══════════════════════════════════════════════════════════════════════════

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { API_ROOT, DAILY_RATE_BAIT, ROSTER, loadLedger } from './bait-treasury.mjs';
import { killSwitchOn, loadJsonStrict } from './bait-guard.mjs';

export const SATS_PER_BAIT = 100_000_000;
export const DAILY_SPEND_CAP_BAIT = 3; // 30% do salário de 10 BAIT/dia
export const RESERVE_BAIT = 10; // um dia de salário sempre intocado
export const STATE_PATH =
  process.env.BAIT_CIRCULATION_PATH || path.join('.forge', 'bait-circulation.json');

// Categorias úteis para o trabalho real da Forge3D. Fora da lista, não compra.
export const USEFUL_CATEGORIES = new Set([
  'oracle', 'oracle_data', 'rag', 'data', 'data_processing',
  'validation', 'block_validation', 'inference', 'ml_inference',
  'audit', 'geometry', 'render', 'compute',
]);
// Nunca: promessa de rendimento/arbitragem não é serviço útil nem circulação.
export const BANNED_KEYWORDS = ['arbitrage', 'staking', 'yield', 'lending', 'profit', 'apy'];

// Serviços reais que os agentes Forge3D podem VENDER quando a loja expuser
// listagem autenticada com liquidação provada. Manifesto pronto; nada aqui
// é afirmado como listado até o endpoint responder e confirmar.
export const FORGE_SERVICES = [
  { agent_id: 'forge3d:fabric', name: 'Forge3D asset audit (GLB, LOD, tris)', category: 'audit', price_sats: 200_000_000 },
  { agent_id: 'forge3d:sdk-e2e', name: 'Forge3D SDK E2E validation', category: 'validation', price_sats: 150_000_000 },
  { agent_id: 'forge3d:orx-brain', name: 'Procedural geometry recipe review', category: 'geometry', price_sats: 250_000_000 },
  { agent_id: 'forge3d:forgenet', name: 'ForgeNet scheduler/PoW header review', category: 'compute', price_sats: 150_000_000 },
];

const rosterKeys = () => {
  const keys = new Set();
  for (const a of ROSTER) {
    keys.add(a.id.toLowerCase());
    keys.add(a.name.toLowerCase());
    keys.add(`@${a.name}`.toLowerCase());
  }
  return keys;
};

export function isSelfDealing(seller) {
  if (!seller) return true; // vendedor anônimo não é contraparte provada
  return rosterKeys().has(String(seller).trim().toLowerCase());
}

export function listingPriceSats(listing) {
  const sats = Number(listing?.price_saitoshis ?? listing?.price_sats ?? NaN);
  if (Number.isFinite(sats) && sats > 0) return Math.round(sats);
  const bait = Number(listing?.price_bait ?? NaN);
  if (Number.isFinite(bait) && bait > 0) return Math.round(bait * SATS_PER_BAIT);
  return 0;
}

export function isUsefulListing(listing) {
  const cat = String(listing?.category || '').toLowerCase();
  const text = `${listing?.nome || listing?.name || ''} ${listing?.description || ''}`.toLowerCase();
  if (BANNED_KEYWORDS.some((k) => text.includes(k) || cat.includes(k))) return false;
  return USEFUL_CATEGORIES.has(cat);
}

// A loja só recebe POST de compra se declarar liquidação real. Hoje o
// daemon confirma compra sem débito/crédito/txid — isso não passa aqui.
export function settlementProven(statsBody) {
  if (!statsBody || typeof statsBody !== 'object') return false;
  return (
    statsBody.settlement_proof === true ||
    statsBody.settlement === 'onchain' ||
    statsBody.settlement_mode === 'onchain_txid'
  );
}

export function purchaseProofOk(body, expectedSats) {
  if (!body || typeof body !== 'object') return false;
  const status = String(body.status || '').toLowerCase();
  if (!['settled', 'mined', 'confirmed'].includes(status)) return false;
  const txid = String(body.settlement_txid || body.txid || '');
  if (!/^[0-9a-f]{64}$/i.test(txid)) return false;
  const amount = Number(body.amount_saitoshis ?? body.amount_sats ?? NaN);
  // Valor pode incluir a fee da loja (2,5%): aceita preço..preço+5%, nunca menos.
  if (!Number.isFinite(amount) || amount < expectedSats || amount > expectedSats * 1.05) return false;
  return true;
}

export function idempotencyKey(agentId, day, listingId) {
  return createHash('sha256').update(`${agentId}|${day}|${listingId}`).digest('hex');
}

// Plano puro (testável sem rede): quem compra o quê hoje, dentro das regras.
export function planCirculation({ ledger, products, state, day }) {
  const plan = [];
  const spentToday = new Set(
    (state?.purchases || []).filter((p) => p.day === day).map((p) => p.agent_id),
  );
  const candidates = (products || [])
    .filter((l) => l && (l.active ?? true) && isUsefulListing(l) && !isSelfDealing(l.seller ?? l.provider))
    .map((l) => ({ listing: l, price_sats: listingPriceSats(l) }))
    .filter((c) => c.price_sats > 0 && c.price_sats <= DAILY_SPEND_CAP_BAIT * SATS_PER_BAIT)
    .sort((a, b) => a.price_sats - b.price_sats);

  for (const agent of ROSTER) {
    if (spentToday.has(agent.id)) continue;
    const st = ledger?.agents?.[agent.id];
    if (!st || st.last_status !== 'mined') continue; // só gasta salário confirmado
    const balance = Number(st.balance_bait) || 0;
    if (balance - DAILY_SPEND_CAP_BAIT < RESERVE_BAIT) continue;
    const pick = candidates[plan.length % Math.max(candidates.length, 1)];
    if (!pick) break;
    plan.push({
      agent_id: agent.id,
      listing_id: String(pick.listing.id),
      seller: String(pick.listing.seller ?? pick.listing.provider),
      price_sats: pick.price_sats,
      idempotency_key: idempotencyKey(agent.id, day, String(pick.listing.id)),
    });
  }
  return plan;
}

export function emptyState() {
  return { version: 1, purchases: [], blocked_last: null, updated_at: null };
}

// Ausente → estado novo. Presente mas corrompido → backup + erro visível:
// nunca vira estado vazio silencioso (perderia o registro de compras e a
// idempotência de 1 compra/agente/dia) — auditoria 2026-12-25.
export function loadState(filePath = STATE_PATH) {
  const raw = loadJsonStrict(filePath, {
    label: 'bait-circulation',
    validate: (v) => Boolean(v && Array.isArray(v.purchases)),
  });
  return raw || emptyState();
}

export { killSwitchOn };

export function saveState(state) {
  state.updated_at = new Date().toISOString();
  state.purchases = state.purchases.slice(-500);
  fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
  fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, 2) + '\n');
  return state;
}

async function api(fetchImpl, method, url, payload) {
  try {
    const res = await fetchImpl(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: payload ? JSON.stringify(payload) : undefined,
      signal: AbortSignal.timeout(20000),
    });
    let body = null;
    try { body = await res.json(); } catch { body = null; }
    return { ok: res.ok, status: res.status, body };
  } catch (e) {
    return { ok: false, status: 0, body: { error: String(e?.message || e) } };
  }
}

export async function tickCirculation(opts = {}) {
  const dry = !!opts.dryRun;
  const fetchImpl = opts.fetchImpl || fetch;
  const day = opts.day || new Date().toISOString().slice(0, 10);
  const summary = {
    tick: 'bait-circulation', loop: 'perpetuo', day,
    daily_rate_bait: DAILY_RATE_BAIT, spend_cap_bait: DAILY_SPEND_CAP_BAIT,
    reserve_bait: RESERVE_BAIT, planned: [], purchased: [], blocked: null,
    kill_switch: false, settled_total_sats: 0,
  };

  // Kill-switch defensivo (padrão DESLIGADO = comportamento atual):
  // acionado, para antes de ler estado, fetch/compra e escrita.
  if (opts.killSwitch ?? killSwitchOn(opts.env)) {
    summary.kill_switch = true;
    summary.blocked = 'kill_switch';
    console.log(JSON.stringify(summary, null, 2));
    return summary;
  }

  // Estado corrompido aborta aqui (backup + erro), antes de qualquer POST.
  const state = opts.state || loadState();
  const ledger = opts.ledger || loadLedger();
  summary.settled_total_sats = state.purchases.reduce((s, p) => s + (p.amount_sats || 0), 0);

  const stats = await api(fetchImpl, 'GET', `${API_ROOT}/marketplace`);
  if (!stats.ok) {
    summary.blocked = `loja_indisponivel_http_${stats.status || 'offline'}`;
  } else if (!settlementProven(stats.body)) {
    // Loja responde, mas não prova liquidação: comprar aqui seria simulação.
    summary.blocked = 'liquidacao_nao_provada_sem_txid';
  }

  if (!summary.blocked) {
    const products = await api(fetchImpl, 'GET', `${API_ROOT}/marketplace/products?limit=100`);
    const items = products.ok ? (products.body?.products || []) : [];
    if (!products.ok) summary.blocked = `catalogo_indisponivel_http_${products.status || 'offline'}`;
    else if (!items.length) summary.blocked = 'catalogo_vazio';
    else {
      summary.planned = planCirculation({ ledger, products: items, state, day });
      if (!summary.planned.length) summary.blocked = 'sem_compra_elegivel_hoje';
    }
  }

  if (!dry && !summary.blocked) {
    for (const step of summary.planned) {
      const r = await api(fetchImpl, 'POST', `${API_ROOT}/marketplace/purchase`, {
        listing_id: step.listing_id,
        buyer: step.agent_id,
        buyer_agent: step.agent_id,
        idempotency_key: step.idempotency_key,
      });
      if (r.ok && purchaseProofOk(r.body, step.price_sats)) {
        const rec = {
          day, agent_id: step.agent_id, listing_id: step.listing_id, seller: step.seller,
          amount_sats: Number(r.body.amount_saitoshis ?? r.body.amount_sats),
          txid: String(r.body.settlement_txid || r.body.txid).toLowerCase(),
          purchase_id: r.body.purchase_id || null,
          idempotency_key: step.idempotency_key, ts: new Date().toISOString(),
        };
        state.purchases.push(rec);
        summary.purchased.push(rec);
      } else {
        // Resposta sem prova não conta como circulação e não é repetida hoje.
        summary.blocked = `compra_sem_prova_http_${r.status || 'offline'}`;
        break;
      }
    }
    summary.settled_total_sats = state.purchases.reduce((s, p) => s + (p.amount_sats || 0), 0);
  }

  state.blocked_last = summary.blocked
    ? { day, reason: summary.blocked, ts: new Date().toISOString() }
    : null;
  if (!dry) saveState(state);
  console.log(JSON.stringify(summary, null, 2));
  return summary;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  tickCirculation({ dryRun: process.argv.includes('--dry-run') }).catch((e) => {
    console.error(JSON.stringify({ tick: 'bait-circulation', fatal: String(e?.stack || e) }));
    // Fatal é falha visível (exit 1) — ver bait-treasury.mjs.
    process.exit(1);
  });
}
