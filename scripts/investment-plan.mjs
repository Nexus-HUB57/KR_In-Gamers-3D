#!/usr/bin/env node
// Gera o artefato versionado do plano de investimento 1 BTC
// (data/economy/investment-1btc.json) — determinístico, sem preço fiat.
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { allocateInvestment, expansionProfile, BASELINE_NODES } from '../src/bait/investment.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, '../data/economy/investment-1btc.json');

const plan = allocateInvestment({ btc: 1 });
const profile = expansionProfile({ baseline: BASELINE_NODES });
const doc = {
  schema_version: 1,
  plan: 'forge-1btc-expansion',
  authorized_at: '2026-12-23', // autorização do dono do ecossistema (registro fixo)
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
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(doc, null, 2)}\n`);
console.log(`OK: plano em ${out} — crescimento x${profile.growthFactor} (capacityIndex ${profile.before.capacityIndex} → ${profile.after.capacityIndex})`);
