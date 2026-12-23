#!/usr/bin/env node
// BAIT/Forge · validação executável dos aportes do 1 BTC (expansão FULLNODE)
//
// Mesmo espírito de scripts/studio-validate.mjs: sequência fixa de gates,
// exit 0 = verdes / 1 = qualquer vermelho, artefato de prova versionado
// (reports/investment_validation.json). Zero deps, zero rede, zero vendor.
//
// Gates:
//   1. allocation_sum      — frações de BTC somam exatamente 1 em 5 áreas
//   2. allocation_coverage — cada linha tem deliverables + gate de aceite
//   3. artifact_sync       — data/economy/investment-1btc.json ≡ regeneração determinística
//   4. expansion_effect    — frota 8→17 nós · totalFlops 8→142 · capacityIndex 64→2414 · growth ×37.719
//   5. ceiling_check       — teto x122 respeitado (saturated=false; expansão multiplicativa)
//   6. fullnode_scale      — 3 fullnodes dedicados, ids únicos (sem self-peer), áreas do plano
//   7. compliance          — sem custódia, sem câmbio, sem preço fiat inventado (Fase 0)
//   8. arithmetic_recheck  — recontagem independente (aritmética pura) confirma o plano

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  allocateInvestment, expansionProfile, BASELINE_NODES, expansionNodes,
} from '../src/bait/investment.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const ARTIFACT = join(ROOT, 'data', 'economy', 'investment-1btc.json');
const REPORT = join(ROOT, 'reports', 'investment_validation.json');

const gates = [];
const gate = (name, fn) => {
  try {
    gates.push({ name, ok: true, detail: fn() });
  } catch (err) {
    gates.push({ name, ok: false, detail: String(err.message ?? err) });
  }
};

const plan = allocateInvestment({ btc: 1 });
const profile = expansionProfile({ baseline: BASELINE_NODES });

// ── Gate 1: soma da alocação ─────────────────────────────────────────────────
gate('allocation_sum', () => {
  const sum = plan.lines.reduce((a, l) => a + l.btc, 0);
  if (plan.lines.length !== 5) throw new Error(`esperadas 5 áreas, encontradas ${plan.lines.length}`);
  if (Math.abs(sum - 1) > 1e-9) throw new Error(`soma das frações ${sum} ≠ 1 BTC`);
  if (plan.totalBtc !== 1) throw new Error(`totalBtc ${plan.totalBtc} ≠ 1`);
  const areas = plan.lines.map((l) => l.area).join(' · ');
  return `5 áreas · Σ frações = ${sum} BTC = totalBtc 1 (${areas})`;
});

// ── Gate 2: cobertura das linhas (deliverables + gate de aceite) ─────────────
gate('allocation_coverage', () => {
  const bad = plan.lines.filter((l) => !Array.isArray(l.deliverables) || l.deliverables.length === 0 || !l.gate || l.gate.trim().length < 10);
  if (bad.length) throw new Error(`linhas sem entregável/gate: ${bad.map((l) => l.area).join(', ')}`);
  const total = plan.lines.reduce((a, l) => a + l.deliverables.length, 0);
  return `${total} entregáveis verificáveis + ${plan.lines.length} gates de aceite (um por área)`;
});

// ── Gate 3: artefato versionado ≡ regeneração determinística ─────────────────
gate('artifact_sync', () => {
  const doc = {
    schema_version: 1,
    plan: 'forge-1btc-expansion',
    authorized_at: '2026-12-23',
    totalBtc: plan.totalBtc,
    lines: plan.lines.map((l) => ({ area: l.area, btc: l.btc, purpose: l.purpose, deliverables: l.deliverables, gate: l.gate })),
    compliance: plan.compliance,
    computeExpansion: {
      baselineNodes: BASELINE_NODES.length,
      addedNodes: profile.addedNodes,
      before: profile.before,
      after: profile.after,
      growthFactor: profile.growthFactor,
      capacityIndexGain: profile.capacityIndexGain,
      scaleCeiling: profile.scaleCeiling,
      saturated: profile.saturated,
      note: profile.note,
    },
  };
  const regenerated = `${JSON.stringify(doc, null, 2)}\n`;
  const onDisk = readFileSync(ARTIFACT, 'utf8');
  if (regenerated !== onDisk) throw new Error('artefato diverge da regeneração determinística — rodar `npm run investment:plan`');
  return 'data/economy/investment-1btc.json ≡ regeneração determinística (byte a byte, sem preço fiat)';
});

// ── Gate 4: efeito medido da expansão (aporte → força computacional) ─────────
gate('expansion_effect', () => {
  const { before, after, addedNodes, growthFactor, capacityIndexGain } = profile;
  const expect = {
    beforeNodes: 8, afterNodes: 17,
    beforeFlops: 8, afterFlops: 142,
    beforeCi: 64, afterCi: 2414,
    growth: 37.719, gain: 2350,
  };
  const errs = [];
  if (before.nodes !== expect.beforeNodes) errs.push(`antes: ${before.nodes} nós ≠ ${expect.beforeNodes}`);
  if (after.nodes !== expect.afterNodes) errs.push(`depois: ${after.nodes} nós ≠ ${expect.afterNodes}`);
  if (before.totalFlops !== expect.beforeFlops) errs.push(`antes: ${before.totalFlops} flops ≠ ${expect.beforeFlops}`);
  if (after.totalFlops !== expect.afterFlops) errs.push(`depois: ${after.totalFlops} flops ≠ ${expect.afterFlops}`);
  if (before.capacityIndex !== expect.beforeCi) errs.push(`antes: capacityIndex ${before.capacityIndex} ≠ ${expect.beforeCi}`);
  if (after.capacityIndex !== expect.afterCi) errs.push(`depois: capacityIndex ${after.capacityIndex} ≠ ${expect.afterCi}`);
  if (growthFactor !== expect.growth) errs.push(`growth ${growthFactor} ≠ ${expect.growth}`);
  if (capacityIndexGain !== expect.gain) errs.push(`ganho ${capacityIndexGain} ≠ ${expect.gain}`);
  if (addedNodes !== 9) errs.push(`nós adicionados ${addedNodes} ≠ 9`);
  if (errs.length) throw new Error(errs.join('; '));
  return `frota ${before.nodes}→${after.nodes} nós · totalFlops ${before.totalFlops}→${after.totalFlops} · capacityIndex ${before.capacityIndex}→${after.capacityIndex} (growth ×${growthFactor}, ganho +${capacityIndexGain})`;
});

// ── Gate 5: teto x122 — paralelismo efetivo sem saturação ────────────────────
gate('ceiling_check', () => {
  if (profile.scaleCeiling !== 122) throw new Error(`teto declarado ${profile.scaleCeiling} ≠ 122`);
  if (profile.saturated !== false) throw new Error('frota saturou o x122 — a nota do plano diverge do estado real');
  if (profile.after.lanes !== 17 || profile.after.speedup !== 17) throw new Error('lanes/speedup após aporte deveriam ser 17');
  if (profile.before.lanes !== 8 || profile.before.speedup !== 8) throw new Error('lanes/speedup antes do aporte deveriam ser 8');
  return `teto x122 · lanes/speedup 8→17 · saturated=false — cada nó novo ainda multiplica o paralelismo efetivo`;
});

// ── Gate 6: fullnodes dedicados, sem self-peer ───────────────────────────────
gate('fullnode_scale', () => {
  const nodes = expansionNodes();
  const ids = new Set(nodes.map((n) => n.id));
  if (ids.size !== nodes.length) throw new Error('ids duplicados na frota expandida (self-peer)');
  const fullnodes = nodes.filter((n) => n.area === 'fullnodes');
  if (fullnodes.length !== 3) throw new Error(`esperados 3 fullnodes, há ${fullnodes.length}`);
  if (!fullnodes.every((n) => n.flops >= 4)) throw new Error('fullnode sem força de ledger (esperados ≥ 4 slots-flop)');
  const areas = new Set(plan.lines.map((l) => l.area));
  const stray = nodes.filter((n) => !areas.has(n.area));
  if (stray.length) throw new Error(`nós fora das áreas do plano: ${stray.map((n) => n.id).join(', ')}`);
  return `3 fullnodes dedicados (${fullnodes.map((n) => n.id).join(', ')}, 4 slots-flop cada) · ids únicos sem self-peer · 9 nós mapeados nas áreas do plano`;
});

// ── Gate 7: compliance Fase 0 ────────────────────────────────────────────────
gate('compliance', () => {
  const c = plan.compliance;
  if (c.custody !== false) throw new Error('custody deveria ser false');
  if (c.exchange !== false) throw new Error('exchange deveria ser false');
  if (c.fiat_price_invented !== false) throw new Error('fiat_price_invented deveria ser false');
  if (!String(c.note).includes('plano e medição')) throw new Error('nota de compliance ausente');
  return 'custody=false · exchange=false · fiat_price_invented=false — plano e medição apenas (compliance Fase 0)';
});

// ── Gate 8: recontagem independente (aritmética pura, sem computeProfile) ────
gate('arithmetic_recheck', () => {
  const base = BASELINE_NODES.reduce((s, n) => s + Math.max(1, Number(n.flops) || 1), 0);
  const extra = expansionNodes().reduce((s, n) => s + Math.max(1, Number(n.flops) || 1), 0);
  const totalFlops = base + extra;
  const lanes = Math.min(122, BASELINE_NODES.length + expansionNodes().length);
  const ci = totalFlops * lanes;
  const growth = Number((ci / (base * Math.min(122, BASELINE_NODES.length))).toFixed(3));
  const checks = [
    ['totalFlops', totalFlops, profile.after.totalFlops],
    ['capacityIndex', ci, profile.after.capacityIndex],
    ['growth', growth, profile.growthFactor],
  ];
  const bad = checks.filter(([, mine, theirs]) => mine !== theirs);
  if (bad.length) throw new Error(`recontagem diverge do plano: ${bad.map(([k, m, t]) => `${k} ${m} ≠ ${t}`).join('; ')}`);
  return `aritmética pura: flops ${base}+${extra}=${totalFlops} · lanes ${lanes} · capacityIndex ${ci} · growth ${ci}/${base * 8}=×${growth} — confirmado`;
});

// ── Artefato de prova + veredicto ────────────────────────────────────────────
const ok = gates.every((g) => g.ok);
const status = {
  schema_version: 1,
  plan: 'forge-1btc-expansion',
  validated_at: new Date().toISOString(),
  ok,
  gates: {
    total: gates.length,
    passed: gates.filter((g) => g.ok).length,
    failed: gates.filter((g) => !g.ok).length,
  },
  results: gates,
  summary: {
    totalBtc: plan.totalBtc,
    areas: plan.lines.length,
    fleet: `${profile.before.nodes}→${profile.after.nodes} nós`,
    totalFlops: `${profile.before.totalFlops}→${profile.after.totalFlops}`,
    capacityIndex: `${profile.before.capacityIndex}→${profile.after.capacityIndex}`,
    growthFactor: profile.growthFactor,
    scaleCeiling: profile.scaleCeiling,
    saturated: profile.saturated,
  },
  mirror: 'mesmo espírito de scripts/studio-validate.mjs (exit 0/1 + artefato de prova)',
};

mkdirSync(dirname(REPORT), { recursive: true });
writeFileSync(REPORT, `${JSON.stringify(status, null, 2)}\n`);

for (const g of gates) console.log(`${g.ok ? '✓' : '✗'} ${g.name} — ${g.detail}`);
console.log(ok
  ? `\nOK: aportes do 1 BTC executados e validados (${gates.filter((g) => g.ok).length}/${gates.length} gates) → reports/investment_validation.json`
  : `\nFALHA: gate vermelho — ver reports/investment_validation.json`);
process.exit(ok ? 0 : 1);
