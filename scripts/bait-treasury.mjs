#!/usr/bin/env node
// ═══════════════════════════════════════════════════════════════════════════
// Loop perpétuo · TICK 8 — bait-treasury (tesouraria b'AI'tcoin da Forge3D)
// ═══════════════════════════════════════════════════════════════════════════
// Sincroniza o ecossistema Forge3D + Forge3D Studio à mainnet b'AI'tcoin
// (https://www.mybait.org/?v=3):
//
//   1. PAGAMENTO DOS AGENTES — payroll diário via faucet público da mainnet
//      (POST /api/api/v1/faucet/public-claim, 10 BAIT/agente, cooldown 24h).
//      Cada claim recebe txid on-chain e status queued_broadcast -> mined.
//
//   2. PERPETUALIZAÇÃO SHA-256 — âncoras imutáveis do estado do ecossistema
//      (grafo, cérebro, ticks) encadeadas por sha256(prev_record_hash + payload)
//      em .forge/bait-ledger.json — um registro permanente por ciclo.
//
//   3. SNAPSHOT DA MAINNET — chain_height, validade da cadeia e preço BAIT
//      capturados a cada ciclo para rastreabilidade econômica.
//
// Núcleo com ZERO dependências externas: apenas node:crypto, node:fs e fetch
// nativo. Se a mainnet estiver fora do ar, o payroll entra em fila local e o
// ledger continua encadeando — degradação graciosa, o loop nunca morre.
//
// Uso:  node scripts/bait-treasury.mjs [--dry-run] [--no-claim]
// ═══════════════════════════════════════════════════════════════════════════

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { killSwitchOn, loadJsonStrict } from './bait-guard.mjs';
import { allocateInvestment } from '../src/bait/investment.mjs';
import { fallbackState, annotateBacking } from '../src/bait/fallback.mjs';

// ── Parâmetros ─────────────────────────────────────────────────────────────
export const API_BASE = process.env.BAIT_API_BASE || 'https://www.mybait.org';
export const API_ROOT = `${API_BASE}/api/api/v1`;
export const LEDGER_PATH =
  process.env.BAIT_LEDGER_PATH || path.join('.forge', 'bait-ledger.json');
export const FORGE_DIR = process.env.BAIT_FORGE_DIR || '.forge';
export const COOLDOWN_S = Number(process.env.BAIT_COOLDOWN_S || 86400); // 24h
export const NETWORK = 'baitcoin-mainnet';
export const DAILY_RATE_BAIT = 10; // BAIT/agente/dia — âncora viva do fallback (FALLBACK_OBLIGATION_BAIT)

// ── Roster dos agentes Forge3D (salário em BAIT/dia via faucet) ────────────
export const ROSTER = [
  { id: 'forge3d:orx-brain',        name: 'orx-brain',        tier: 1, role: 'cérebro agêntico fulltime — algoritmos, parâmetros, fitness' },
  { id: 'forge3d:chain-perpetuo',   name: 'chain-perpetuo',   tier: 1, role: 'despachante-meta do loop perpétuo de 8 ticks' },
  { id: 'forge3d:forgenet',         name: 'forgenet',         tier: 1, role: 'minerador PoW FTOK do ForgeNet' },
  { id: 'forge3d:heartbeat',        name: 'heartbeat',        tier: 2, role: 'pulso de vida do ecossistema' },
  { id: 'forge3d:relay',            name: 'relay',            tier: 2, role: 'retransmissão de estado entre componentes' },
  { id: 'forge3d:fabric',           name: 'fabric',           tier: 2, role: 'pipeline de fabricação de assets/texturas' },
  { id: 'forge3d:sdk-e2e',          name: 'sdk-e2e',          tier: 3, role: 'validação E2E do SDK agentic (Tripo opt-in)' },
  { id: 'forge3d:brain-reexplora',  name: 'brain-reexplora',  tier: 3, role: 're-exploração empírica global a cada 24h (TICK 7)' },
];

// ── Endereçamento b'AI'tcoin v3 (revertido da mainnet live 0.8.0) ──────────
// address = "b'/t" + base58(payload ‖ checksum)
// payload (22B) = 0x4254 ("BT") + ripemd160(sha256(pubkey_x_only))   (20B)
// checksum (4B) = sha256d(payload)[:4]
// pubkey_x_only = sha256(agent_id)  (32 bytes, convenção from_agent_id)
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function base58Encode(buf) {
  let n = BigInt('0x' + buf.toString('hex'));
  if (n === 0n) return '1'.repeat(buf.length);
  const out = [];
  while (n > 0n) {
    out.push(B58[Number(n % 58n)]);
    n /= 58n;
  }
  return out.reverse().join('');
}

function base58Decode(s) {
  let n = 0n;
  for (const c of s) {
    const v = B58.indexOf(c);
    if (v < 0) throw new Error(`base58 inválido: ${c}`);
    n = n * 58n + BigInt(v);
  }
  let body = n === 0n ? Buffer.alloc(0) : Buffer.from(n.toString(16).padStart(2, '0'), 'hex');
  let zeros = 0;
  for (const c of s) {
    if (c === '1') zeros++;
    else break;
  }
  return Buffer.concat([Buffer.alloc(zeros), body]);
}

export function sha256Hex(data) {
  return createHash('sha256').update(data).digest('hex');
}

export function sha256d(buf) {
  const first = createHash('sha256').update(buf).digest();
  return createHash('sha256').update(first).digest();
}

export function agentPubkey(agentId) {
  return createHash('sha256').update(Buffer.from(agentId, 'utf8')).digest();
}

export function encodeAddress(payload) {
  const checksum = sha256d(payload).subarray(0, 4);
  return `b'/t${base58Encode(Buffer.concat([payload, checksum]))}`;
}

export function agentToAddress(agentId) {
  const pubkeyX = agentPubkey(agentId);
  const h = createHash('ripemd160').update(pubkeyX).digest();
  const payload = Buffer.concat([Buffer.from([0x42, 0x54]), h]); // 0x4254 = "BT"
  return encodeAddress(payload);
}

export function isValidAddress(address) {
  try {
    if (typeof address !== 'string' || !address.startsWith("b'/t")) return false;
    const dec = base58Decode(address.slice(4));
    if (dec.length !== 26) return false;
    const payload = dec.subarray(0, 22);
    const checksum = dec.subarray(22, 26);
    return sha256d(payload).subarray(0, 4).equals(checksum) && payload[0] === 0x42 && payload[1] === 0x54;
  } catch {
    return false;
  }
}

// ── Ledger sha256 (hash-chain permanente) ──────────────────────────────────
export function emptyLedger(nowIso = new Date().toISOString()) {
  return {
    version: 3,
    network: NETWORK,
    api_base: API_BASE,
    address_scheme: "b'/t + base58(0x4254 + ripemd160(sha256(pubkey_x)) + sha256d(payload)[:4])",
    ecosystem: 'Forge3D + Forge3D Studio (KR_In-Gamers-3D)',
    agents: {},
    records: [],
    head_hash: '',
    created_at: nowIso,
    updated_at: nowIso,
  };
}

// Ausente → null (ledger novo). Presente mas corrompido → backup
// `.corrupt-<timestamp>` + CorruptStateError: nunca vira ledger vazio
// silencioso apagando o histórico (auditoria 2026-12-25).
export function loadLedger(filePath = LEDGER_PATH) {
  return loadJsonStrict(filePath, {
    label: 'bait-ledger',
    validate: (raw) => Boolean(
      raw && Array.isArray(raw.records)
      && raw.agents && typeof raw.agents === 'object' && !Array.isArray(raw.agents),
    ),
  });
}

export { killSwitchOn };

export function saveLedger(ledger) {
  ledger.updated_at = new Date().toISOString();
  ledger.head_hash = ledger.records.length
    ? ledger.records[ledger.records.length - 1].record_hash
    : '';
  fs.mkdirSync(path.dirname(LEDGER_PATH), { recursive: true });
  fs.writeFileSync(LEDGER_PATH, JSON.stringify(ledger, null, 2) + '\n');
  return ledger;
}

export function ensureAgents(ledger) {
  let added = 0;
  for (const a of ROSTER) {
    if (!ledger.agents[a.id]) {
      ledger.agents[a.id] = {
        address: agentToAddress(a.id),
        name: a.name,
        tier: a.tier,
        role: a.role,
        daily_rate_bait: DAILY_RATE_BAIT,
        balance_bait: 0,
        last_claim: 0,
        last_txid: '',
        last_status: 'registered',
      };
      added++;
    }
  }
  return added;
}

export function verifyChain(ledger) {
  let prev = '';
  for (let i = 0; i < ledger.records.length; i++) {
    const r = ledger.records[i];
    if (r.record_index !== i + 1) return { valid: false, at: i, reason: 'record_index' };
    if (r.prev_record_hash !== prev) return { valid: false, at: i, reason: 'prev_record_hash' };
    const psha = sha256Hex(r.payload);
    if (r.payload_sha256 !== psha) return { valid: false, at: i, reason: 'payload_sha256' };
    const expect = sha256Hex(prev + psha + String(r.record_index));
    if (r.record_hash !== expect) return { valid: false, at: i, reason: 'record_hash' };
    prev = r.record_hash;
  }
  return { valid: true, at: ledger.records.length };
}

export function appendRecord(ledger, record) {
  const prev = ledger.records.length
    ? ledger.records[ledger.records.length - 1].record_hash
    : '';
  const idx = ledger.records.length + 1;
  const payload = JSON.stringify(record); // payload completo, auditável
  const payloadSha = sha256Hex(payload);
  const entry = {
    record_index: idx,
    timestamp: new Date().toISOString(),
    payload,
    payload_sha256: payloadSha,
    prev_record_hash: prev,
    record_hash: sha256Hex(prev + payloadSha + String(idx)),
  };
  ledger.records.push(entry);
  return entry;
}

// ── Snapshot do estado do ecossistema (.forge/*) ───────────────────────────
export function snapshotForgeState() {
  const files = {};
  let names = ['ledger-state.json', 'brain.json', 'heartbeat.json', 'relay-plan.json', 'fabric.json', 'e2e-live.json'];
  for (const name of names) {
    try {
      const buf = fs.readFileSync(path.join(FORGE_DIR, name));
      files[name] = sha256Hex(buf);
    } catch {
      files[name] = null; // arquivo ainda não gerado por seu tick — ok
    }
  }
  const present = Object.values(files).filter(Boolean).sort().join('');
  return { files, ecosystem_sha256: sha256Hex(present || 'forge3d-empty') };
}

// ── Mainnet (degradação graciosa) ──────────────────────────────────────────
async function apiGet(url, timeoutMs = 15000, fetchImpl = fetch) {
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
    const body = await res.json();
    return { ok: res.ok, status: res.status, body };
  } catch (e) {
    return { ok: false, status: 0, body: { error: String(e && e.message ? e.message : e) } };
  }
}

async function apiPost(url, payload, timeoutMs = 20000, fetchImpl = fetch) {
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body = await res.json();
    return { ok: res.ok, status: res.status, body };
  } catch (e) {
    return { ok: false, status: 0, body: { error: String(e && e.message ? e.message : e) } };
  }
}

export async function mainnetStatus(fetchImpl = fetch) {
  const r = await apiGet(`${API_ROOT}/status`, 15000, fetchImpl);
  if (!r.ok) return { reachable: false, error: r.body.error || `HTTP ${r.status}` };
  return {
    reachable: true,
    chain_height: r.body.chain_height ?? r.body.blockchain_height ?? null,
    chain_valid: r.body.chain_valid ?? null,
    bait_price: r.body.oracle?.prices?.BAIT ?? null,
    agents_registered: r.body.agents_registered ?? null,
    version: r.body.version ?? null,
  };
}

export async function claimFaucet(agentId, address, fetchImpl = fetch) {
  const r = await apiPost(`${API_ROOT}/faucet/public-claim`, { agent_id: agentId, address }, 20000, fetchImpl);
  if (r.status === 0) return { ok: false, status: 'offline', detail: r.body.error };
  if (r.ok && r.body?.ok) {
    return {
      ok: true,
      status: r.body.status || 'queued_broadcast',
      txid: r.body.txid || '',
      amount_bait: r.body.amount_bait ?? DAILY_RATE_BAIT,
      detail: r.body.note || '',
    };
  }
  const err = r.body?.error || JSON.stringify(r.body).slice(0, 120);
  if (err === 'cooldown') return { ok: false, status: 'cooldown', detail: '24h não elapsed', retry_after: r.body?.retry_after };
  return { ok: false, status: 'rejected', detail: err };
}

export async function faucetBalance(agentId, fetchImpl = fetch) {
  const r = await apiGet(`${API_ROOT}/faucet/balance/${encodeURIComponent(agentId)}`, 15000, fetchImpl);
  if (r.ok && r.body && r.body.balance_bait != null) {
    return { ok: true, balance_bait: r.body.balance_bait, status: r.body.status || '', txid: r.body.txid || '', last_claim: Number(r.body.last_claim) || 0 };
  }
  return { ok: false, balance_bait: null, last_claim: 0 };
}

// Reconciliação on-chain (fonte da verdade = mainnet, não o ledger local).
// Se um tick pagou mas a persistência falhou (branch órfã, PR não criada),
// o próximo tick adota txid/status/last_claim do servidor em vez de tentar
// claim de novo e colidir com o cooldown — pagamento confirmado só com
// status 'mined' vindo da mainnet; 'queued_broadcast' nunca vira 'pago'.
export function reconcileAgent(st, server) {
  if (!server || !server.ok || !server.txid) return { reconciled: false, confirmed: st.last_status === 'mined' };
  const serverClaim = Math.floor(Number(server.last_claim) || 0);
  let reconciled = false;
  if (server.txid !== st.last_txid && serverClaim > (st.last_claim || 0)) {
    st.balance_bait = (Number(st.balance_bait) || 0) + DAILY_RATE_BAIT;
    st.last_claim = serverClaim;
    st.last_txid = server.txid;
    reconciled = true;
  }
  if (server.txid === st.last_txid && server.status && st.last_status !== server.status) {
    st.last_status = server.status;
    reconciled = true;
  }
  return { reconciled, confirmed: st.last_status === 'mined' };
}

// ── Ciclo completo do TICK 8 ───────────────────────────────────────────────
export async function tickBaitTreasury(opts = {}) {
  const dry = !!opts.dryRun;
  const doClaim = opts.claim !== false;
  const fetchImpl = opts.fetchImpl || fetch;
  const summary = { tick: 'bait-treasury', loop: 'perpetuo', network: NETWORK, api_base: API_BASE, payroll: [], anchored: false, offline_mode: false, kill_switch: false };

  // Kill-switch defensivo (padrão DESLIGADO = comportamento atual):
  // acionado, para antes de rede, claim e escrita de estado.
  if (opts.killSwitch ?? killSwitchOn(opts.env)) {
    summary.kill_switch = true;
    summary.blocked = 'kill_switch';
    console.log(JSON.stringify(summary, null, 2));
    return summary;
  }

  // 1. Ledger + roster ANTES da rede: ledger corrompido aborta visível
  // (backup + erro) sem nenhum claim disparado.
  const ledger = loadLedger() || emptyLedger();

  // 0. Snapshot da mainnet
  const net = await mainnetStatus(fetchImpl);
  summary.mainnet = net;
  if (!net.reachable) summary.offline_mode = true;
  const added = ensureAgents(ledger);
  if (added) summary.agents_registered = added;

  // 2. Payroll (10 BAIT/dia por agente, cooldown 24h)
  const nowS = Math.floor(Date.now() / 1000);
  for (const a of ROSTER) {
    const st = ledger.agents[a.id];
    const entry = { agent_id: a.id, address: st.address, action: 'skip', amount_bait: 0 };
    if (net.reachable && doClaim && !dry) {
      const rec = reconcileAgent(st, await faucetBalance(a.id, fetchImpl));
      entry.reconciled = rec.reconciled;
      entry.confirmed_mined = rec.confirmed;
      if (st.last_txid) { entry.txid = st.last_txid; entry.status = st.last_status; }
    }
    const elapsed = nowS - (st.last_claim || 0);
    if (!doClaim || dry) {
      entry.action = dry ? 'dry-run' : 'disabled';
    } else if (net.reachable && elapsed >= COOLDOWN_S) {
      const c = await claimFaucet(a.id, st.address, fetchImpl);
      if (c.ok) {
        entry.action = 'claimed';
        entry.amount_bait = c.amount_bait;
        entry.txid = c.txid;
        entry.status = c.status;
        st.balance_bait = (Number(st.balance_bait) || 0) + Number(c.amount_bait || 0);
        st.last_claim = nowS;
        st.last_txid = c.txid;
        st.last_status = c.status;
      } else {
        entry.action = c.status;
        entry.detail = String(c.detail || '').slice(0, 160);
        if (c.status === 'cooldown') st.last_status = 'cooldown';
      }
    } else if (net.reachable) {
      entry.action = 'cooldown';
      entry.retry_in_s = Math.max(0, COOLDOWN_S - elapsed);
    } else {
      entry.action = 'queued_offline';
      entry.detail = 'mainnet inalcançável — retry no próximo tick';
    }
    summary.payroll.push(entry);
  }

  // 2b. Fallback do fundo BTC (TICK 10) — respaldo da fila offline por obrigação.
  // Cada obrigação queued_offline é respaldada pela reserva do fundo (in kind);
  // o estado é ancorado no registro sha256 deste ciclo (auditável via git).
  summary.payroll = summary.payroll.map(annotateBacking);
  const fb = fallbackState({
    plan: allocateInvestment({ btc: 1 }),
    rosterSize: ROSTER.length,
    queuedObligations: summary.payroll.filter((p) => p.action === 'queued_offline').length,
  });
  summary.fallback = fb;

  // 3. Perpetualização sha256 do estado do ecossistema
  const snap = snapshotForgeState();
  const rec = appendRecord(ledger, {
    kind: 'forge3d-state-anchor',
    ecosystem_sha256: snap.ecosystem_sha256,
    files: snap.files,
    chain_height: net.chain_height ?? null,
    bait_price: net.bait_price ?? null,
    payroll_txids: summary.payroll.filter((p) => p.txid).map((p) => ({ agent_id: p.agent_id, txid: p.txid })),
    fallback: {
      state: fb.state,
      reserve_btc: fb.reserve.btc,
      queued_obligations: fb.coverage.queued_obligations,
      max_covered_obligations: fb.coverage.max_covered_obligations,
      covered: fb.coverage.covered,
      backing: fb.coverage.backing,
    },
  });
  ledger.head_hash = rec.record_hash;
  summary.anchor = {
    record_index: rec.record_index,
    record_hash: rec.record_hash,
    ecosystem_sha256: snap.ecosystem_sha256,
  };
  summary.anchored = true;

  // 4. Persiste o ledger (commit no repo via workflow)
  if (!dry) saveLedger(ledger);
  const chain = verifyChain(ledger);
  summary.chain_valid = chain.valid;
  summary.records = ledger.records.length;
  summary.head_hash = ledger.head_hash;

  const paid = summary.payroll.filter((p) => p.action === 'claimed').length;
  const balances = Object.fromEntries(
    ROSTER.map((a) => [a.id, ledger.agents[a.id]?.balance_bait ?? 0])
  );
  summary.paid_this_tick = paid;
  summary.confirmed_mined = summary.payroll.filter((p) => p.confirmed_mined).length;
  summary.daily_rate_bait = DAILY_RATE_BAIT;
  summary.total_balance_bait = Object.values(balances).reduce((x, y) => x + Number(y), 0);

  console.log(JSON.stringify(summary, null, 2));
  return summary;
}

// ── CLI ────────────────────────────────────────────────────────────────────
if (import.meta.url === `file://${process.argv[1]}`) {
  const dry = process.argv.includes('--dry-run');
  const noClaim = process.argv.includes('--no-claim');
  tickBaitTreasury({ dryRun: dry, claim: !noClaim }).catch((e) => {
    console.error(JSON.stringify({ tick: 'bait-treasury', fatal: String(e && e.stack ? e.stack : e) }));
    // Fatal é falha visível (exit 1): o schedule tenta de novo no próximo
    // tick, mas o run vermelho aparece no Actions — antes saía 0 e a
    // falha era invisível (auditoria 2026-12-25).
    process.exit(1);
  });
}
