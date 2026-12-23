#!/usr/bin/env node
// Forge3D Studio · gate executável (harness da camada Studio, só Node)
//
// Playbook da Studio — mesmo espírito de tools/e2e_harness.py (gates 1-12 do
// núcleo Rust): sequência fixa, exit 0 = verdes / 1 = qualquer vermelho,
// artefato de prova versionado (panel/studio_status.json). Roda em qualquer
// runner com Node ≥ 18, sem cargo, sem rede, sem vendor.
//
// Gates:
//   1. skills_lint        — pacotes SKILL.md válidos (formato rodin3d-skills)
//   2. mcp_contract       — handshake + tools/list + tools/call nos 3 servidores
//   3. glb_audit          — assets/*.glb sem erro de contrato (WARNs listados)
//   4. envmap_determinism — prefilter igual em duas execuções (bytes idênticos)
//   5. game_contract      — barril = orçamento G100 que o jogo cobra no loader
//   6. blueprint_pipeline — blueprint → cena → plano LOD monotônico dentro do G100
//   7. agents_registry    — ponte Hyper3D: registro ≥ 7, capability check, upload contract, secureUrl
//   8. investment_plan    — 1 BTC alocado (frações somam 1) + expansão da frota > 1× e artefato versionado

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listSkills, runSkill, compileBlueprint, STUDIO_SKILLS } from '../src/studio/skills.mjs';
import { createAssetServer, createSceneServer, createValidateServer } from '../src/mcp/servers.mjs';
import { auditPath, G100_BUDGETS } from '../src/studio/audit.mjs';
import { prefilterCubemap } from '../src/studio/envmap.mjs';
import { listAgents, runAgent, validateUpload, validateRemoteEndpoint } from '../src/studio/agents.mjs';
import { allocateInvestment, expansionProfile, BASELINE_NODES } from '../src/bait/investment.mjs';
import { mulberry32 } from '../src/agentic/channels.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const OUT = outIdx >= 0 ? resolve(args[outIdx + 1]) : join(ROOT, 'panel', 'studio_status.json');

function mkCubemap(size) {
  const face = new Uint8Array(size * size * 4);
  const rnd = mulberry32(57);
  for (let i = 0; i < face.length; i += 4) {
    face[i] = Math.floor(rnd() * 255); face[i + 1] = Math.floor(rnd() * 255);
    face[i + 2] = Math.floor(rnd() * 255); face[i + 3] = 255;
  }
  return Object.fromEntries(['px', 'nx', 'py', 'ny', 'pz', 'nz'].map((k) => [k, Uint8Array.from(face)]));
}

const gates = [];
const gate = (name, fn) => {
  try {
    const detail = fn();
    gates.push({ name, ok: true, detail });
  } catch (err) {
    gates.push({ name, ok: false, detail: String(err.message ?? err) });
  }
};

// ── Gate 1: skills ───────────────────────────────────────────────────────────
gate('skills_lint', () => {
  const skills = listSkills();
  const names = skills.map((s) => s.name);
  for (const expected of STUDIO_SKILLS) {
    if (!names.includes(expected)) throw new Error(`skill ausente: ${expected}`);
  }
  const bad = skills.filter((s) => !s.valid);
  if (bad.length) throw new Error(`skills inválidas: ${bad.map((s) => `${s.name} (${s.errors.join('; ')})`).join(' | ')}`);
  return `${skills.length}/${STUDIO_SKILLS.length} skills válidas (formato rodin3d-skills)`;
});

// ── Gate 2: MCP (async — resolvido antes do status final) ────────────────────
async function checkMcp() {
  const servers = [
    ['forge-asset-mcp', createAssetServer(), 'studio_list_sources', {}],
    ['forge-scene-mcp', createSceneServer(), 'studio_pack_orm', { ao: 1, roughness: 0.75, metallic: 0.1 }],
    ['forge-validate-mcp', createValidateServer(), 'studio_check_naming', { names: ['SM_Barril_CIGKV_LOD0'] }],
  ];
  const ctx = { cwd: ROOT };
  const lines = [];
  for (const [label, s, tool, toolArgs] of servers) {
    const init = await s.handleMessage({ jsonrpc: '2.0', id: 1, method: 'initialize' }, ctx);
    if (init.result?.serverInfo?.name !== label) throw new Error(`${label}: serverInfo divergente`);
    const tl = await s.handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, ctx);
    if (!(tl.result?.tools?.length >= 1)) throw new Error(`${label}: tools/list vazio`);
    const call = await s.handleMessage({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: tool, arguments: toolArgs } }, ctx);
    if (call.result?.isError) throw new Error(`${label}: ${tool} retornou erro`);
    lines.push(`${label}(${tl.result.tools.length} tools)`);
  }
  return `handshake+list+call OK: ${lines.join(', ')}`;
}

// ── Gate 3: auditoria dos GLBs ───────────────────────────────────────────────
gate('glb_audit', () => {
  const { report } = auditPath(join(ROOT, 'assets'));
  if (report.failed > 0) {
    const errs = report.results.filter((r) => !r.ok).map((r) => `${r.name}: ${r.errors.join('; ')}`);
    throw new Error(`${report.failed} GLB(s) fora do contrato — ${errs.join(' | ')}`);
  }
  const warns = report.results.flatMap((r) => r.warns.map((w) => `${r.name}: ${w}`));
  return `${report.passed}/${report.audited} GLBs no contrato, ${report.warnings} WARN honesto${warns.length ? ' — ' + warns.join(' | ') : ''}`;
});

// ── Gate 4: determinismo do prefilter ────────────────────────────────────────
gate('envmap_determinism', () => {
  const faces = mkCubemap(16);
  const a = prefilterCubemap({ faces, size: 16, roughness: 0.6 });
  const b = prefilterCubemap({ faces, size: 16, roughness: 0.6 });
  for (const f of ['px', 'nx', 'py', 'ny', 'pz', 'nz']) {
    if (Buffer.compare(Buffer.from(a.faces[f]), Buffer.from(b.faces[f])) !== 0) {
      throw new Error(`face ${f} divergiu entre execuções`);
    }
  }
  return `σ=${a.sigma.toFixed(2)} (raio ${a.radius}) — bytes idênticos nas 6 faces`;
});

// ── Gate 5: contrato com o jogo (G100 no barril) ─────────────────────────────
gate('game_contract', () => {
  const { report } = auditPath(join(ROOT, 'assets', 'SM_Barril_CIGKV.glb'));
  const r = report.results[0];
  if (!r.ok) throw new Error(`barril fora do contrato: ${r.errors.join('; ')}`);
  const s = r.stats;
  const checks = [
    ['generator', s.generator === 'forge3d-glb-export'],
    ['1 material', s.materials.length === 1],
    ['textura 512²', s.texture?.width === 512 && s.texture?.height === 512],
    ['LOD0 ≤ 2000', s.trisByLod[0] <= G100_BUDGETS.trisLod0],
    ['cadeia LOD monotônica', s.trisByLod.every((t, i) => i === 0 || t < s.trisByLod[i - 1])],
    ['LOD0 só na cena', r.stats.lods[0].endsWith('_LOD0')],
  ];
  const broken = checks.filter(([, v]) => !v);
  if (broken.length) throw new Error(`contrato do jogo quebrado: ${broken.map(([n]) => n).join(', ')}`);
  return `G100 OK (tris ${s.trisByLod.join('/')}) — espelha game-runtime/test/forge3d-barril-cigkv.test.js`;
});

// ── Gate 6: pipeline blueprint → cena ────────────────────────────────────────
gate('blueprint_pipeline', () => {
  const bp = compileBlueprint({ name: 'SM_Studio_GateProp', prompt: 'barril de guerra do CIGKV', seed: 57, detail: 'high' });
  if (!bp.withinBudget) throw new Error(`LOD0 ${bp.lod0Tris} > G100`);
  const mono = bp.lodPlan.every((l, i) => i === 0 || l.actualTris < bp.lodPlan[i - 1].actualTris);
  if (!mono) throw new Error('plano LOD não monotônico');
  if (!bp.lodPlan.every((l) => l.metTarget)) throw new Error('degrau do plano não atingiu o alvo');
  if (!bp.export.data) throw new Error('export glTF ausente');
  return `arquétipo=${bp.archetype}, tris ${bp.lodPlan.map((l) => l.actualTris).join('/')} — glTF ${bp.export.bytes} bytes`;
});

// ── Gate 7: ponte dos Agentes AI Hyper3D ─────────────────────────────────────
gate('agents_registry', () => {
  const agents = listAgents();
  const ids = agents.map((a) => a.id);
  if (agents.length < 7) throw new Error(`registro com ${agents.length} agentes — esperado ≥ 7`);
  if (new Set(ids).size !== ids.length) throw new Error('ids de agente duplicados');
  const run = runAgent('rodin-text-to-3d', { prompt: 'barril do CIGKV', seed: 57 });
  if (!run.ok) throw new Error(`rodin-text-to-3d falhou: ${run.reason}`);
  const capFail = runAgent('rodin-image-to-3d', { images: [] });
  if (capFail.ok || capFail.stage !== 'capability_check') throw new Error('capability check não rejeitou params inválidos');
  const badUpload = (() => { try { validateUpload({ kind: 'model', filename: 'x.exe', sizeBytes: 1 }); return false; } catch { return true; } })();
  if (!badUpload) throw new Error('upload contract aceitou extensão fora do allowlist');
  const badEndpoint = (() => { try { validateRemoteEndpoint('http://api.hyper3d.com'); return false; } catch { return true; } })();
  if (!badEndpoint) throw new Error('secureUrl aceitou HTTP remoto');
  return `${agents.length} agentes (Rodin ×5 + ForMesh3D ×2) — capability/upload/secureUrl OK`;
});

// ── Gate 8: investimento 1 BTC (plano + expansão) ────────────────────────────
gate('investment_plan', () => {
  const plan = allocateInvestment({ btc: 1 });
  const sum = plan.lines.reduce((a, l) => a + l.btc, 0);
  if (Math.abs(sum - 1) > 1e-6) throw new Error(`alocação soma ${sum} ≠ 1 BTC`);
  if (plan.compliance.custody || plan.compliance.exchange) throw new Error('plano viola o compliance (custódia/câmbio fora de escopo)');
  const prof = expansionProfile({ baseline: BASELINE_NODES });
  if (!(prof.growthFactor > 1)) throw new Error('expansão não cresce a capacidade');
  const artifactPath = join(ROOT, 'data/economy/investment-1btc.json');
  if (!existsSync(artifactPath)) throw new Error('artefato data/economy/investment-1btc.json ausente');
  const artifact = JSON.parse(readFileSync(artifactPath, 'utf8'));
  if (artifact.totalBtc !== plan.totalBtc) throw new Error('artefato divergente do plano atual');
  return `${plan.lines.length} áreas (${plan.lines.map((l) => `${l.area}:${l.btc}`).join(' | ')}) — frota ${prof.before.nodes}→${prof.after.nodes} nós, growth x${prof.growthFactor}`;
});

// ── Execução: gates sync + MCP async, depois status ──────────────────────────
const mcpResult = { name: 'mcp_contract', ok: false, detail: '' };
try {
  mcpResult.detail = await checkMcp();
  mcpResult.ok = true;
} catch (err) {
  mcpResult.detail = String(err.message ?? err);
}
gates.push(mcpResult);

const allGreen = gates.every((g) => g.ok);
const status = {
  schema_version: 1,
  studio: 'forge3d-studio',
  all_green: allGreen,
  generated_at: new Date().toISOString(),
  gates,
};
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, `${JSON.stringify(status, null, 2)}\n`);

for (const g of gates) {
  console.log(`${g.ok ? '✔' : '✘'} ${g.name}: ${g.detail}`);
}
console.log(`${allGreen ? 'STUDIO GREEN' : 'STUDIO RED'} → ${OUT}`);
process.exit(allGreen ? 0 : 1);
