#!/usr/bin/env node
// Loop perpétuo · TICK 3 — SDK Agentic e2e live action (cron do GitHub Actions)
// Espelho nativo de scripts/e2e_live.py do tripo-python-sdk: roda o pipeline
// modelagem → textura → rig-check → rig → retarget (live action + câmera) →
// conversão GLB → lowpoly/UV/segmentação dentro do grafo agêntico, minera o
// bloco FTOK na ForgeNet e grava .forge/e2e-live.json + .forge/asset.glb.
// Zero vendors: modo nativo é o padrão absoluto; --tripo é opt-in externo
// explícito e exige TRIPO_API_KEY.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { runLiveActionPipeline } from '../src/agentic/pipeline.mjs';
import { ForgeAgentic } from '../src/agentic/sdk.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const flag = (name, def) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] ?? true : def;
};

const spec = {
  prompt: flag('prompt', 'personagem guerreiro cc0 lowpoly'),
  animation: flag('preset', 'preset:walk'),
  format: flag('format', 'GLB'),
  detail: flag('detail', 'low'),
  shot: { mode: flag('shot', 'orbit') },
  frames: Number(flag('frames', 24)),
  fps: Number(flag('fps', 24)),
};

const useTripo = argv.includes('--tripo');
const client = new ForgeAgentic(useTripo ? { provider: 'tripo' } : { provider: 'native' });

const report = await client.e2e_live(spec, { budget: Number(flag('budget', 1500)) });
const pipeline = report.mode === 'native-forge' ? await runLiveActionPipeline(spec) : null;

const forgeDir = join(root, '.forge');
mkdirSync(forgeDir, { recursive: true });
const state = {
  tick: 'sdk-e2e-live',
  at: new Date().toISOString(),
  loop: 'perpetuo',
  mode: report.mode,
  vendor: client.vendor,
  passed: report.passed,
  failed: report.failed,
  spent: report.spent,
  budget: report.budget,
  cases: report.cases,
  pipeline: pipeline
    ? {
        graphId: pipeline.graphId,
        levels: pipeline.levels,
        provenance: pipeline.provenance,
        miner: pipeline.miner,
        fabric: pipeline.fabric,
        ledger: pipeline.ledger,
        asset: pipeline.asset ? { filename: pipeline.asset.filename, bytes: pipeline.asset.bytes, format: pipeline.asset.format } : null,
      }
    : null,
};
writeFileSync(join(forgeDir, 'e2e-live.json'), JSON.stringify(state, null, 2) + '\n');

// persiste o asset exportado (GLB binário real) para inspeção no repo
if (pipeline?.asset) {
  const asset = pipeline.asset;
  writeFileSync(join(forgeDir, `asset.${asset.format}`), Buffer.from(asset.base64, 'base64'));
}

console.log(
  `sdk-e2e-live: mode=${report.mode} pass=${report.passed} fail=${report.failed} spent=${report.spent}/${report.budget} ` +
    (pipeline ? `grafo=${pipeline.levels.length} niveis ledger=h${pipeline.ledger.height}${pipeline.ledger.valid ? '' : '(INVALIDA!)'} x${pipeline.fabric?.profile?.speedup ?? 'n/a'} asset=${pipeline.asset?.filename}` : '(provider externo opt-in)')
);
if (report.failed > 0) process.exit(1);
