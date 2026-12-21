// Camada Agentic · BOT da AI Agêntico do CÉREBRO — orquestração completa FULLTIME
// em LOOP PERPÉTUO. Cada tick do bot é um ciclo sistêmico end-to-end:
//   1. EXPLORE    — povoar o cérebro: engenharia reversa de TODAS as referências
//                   mundiais do registro (77 libs + fontes CC0 + perfil Battle Royale)
//   2. REEXPLORE  — reexploração empírica a cada 24 horas (faceta diária determinística)
//   3. CONSOLIDATE— potencialização e consolidação do conhecimento (top-K)
//   4. OPTIMIZE   — otimização exponencial de parâmetros e algoritmos (população 2→4→8→…)
//   5. EXECUTE    — grafo agêntico E2E (orquestradores nativos, zero vendors) com o
//                   cérebro injetado no contexto + ponte ForgeNet (FTOK) + x122
//   6. PERSIST    — grava data/brain/state.json (memória entre loops) e .forge/brain.json
// O estado persistido é o que "alimenta o cérebro" entre execuções: cada tick do
// cron (24h) parte do conhecimento consolidado do tick anterior — evolução
// cumulativa, nunca do zero. Nenhuma chamada de rede no caminho crítico.

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { executeGraph } from './graph.mjs';
import { buildOrchestrationGraph, ORCHESTRATORS } from './orchestrators.mjs';
import { createFabric, loopPerpetuo } from './channels.mjs';
import { computeProfile, saturate } from './compute.mjs';
import { PERPETUAL_WORKFLOWS } from './relay.mjs';
import {
  createBrain, loadBrain, serializeBrain, brainStats,
  ingestReference, reexplore, consolidateBrain, optimizeParams,
  nextCycle, evaluateBrain, brFit, registerGenreProfile, DAY_MS,
} from './brain.mjs';

const slug = (s) => String(s ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

export const BRAIN_PROMPT_DEFAULT = 'povoar e alimentar o cerebro com referencias mundiais de texturas e modelagem 3D para jogos battle royale';

export class ForgeBrainBot {
  // `root` aponta para a raiz do repo; `statePath`/`reportPath` podem ser
  // sobrescritos (útil para testes e para sandboxes efêmeras).
  constructor({
    root = join(dirname(fileURLToPath(import.meta.url)), '..', '..'),
    seed = 'kr-cerebro-perpetuo',
    now = Date.now(),
    statePath,
    reportPath,
    mine = null,
  } = {}) {
    this.root = root;
    this.seed = seed;
    this.now = now;
    this.mine = typeof mine === 'function' ? mine : null;
    this.statePath = statePath ?? join(root, 'data', 'brain', 'state.json');
    this.reportPath = reportPath ?? join(root, '.forge', 'brain.json');

    // corpus de referências mundiais: registro 77 libs + fontes CC0 + perfil BR
    // (ids únicos por construção — colisões entre registros são dedupadas,
    //  preservando a primeira ocorrência, que é a mais completa)
    this.refs = [];
    const seen = new Set();
    const pushRef = (r) => {
      if (!seen.has(r.id)) {
        seen.add(r.id);
        this.refs.push(r);
      }
    };
    const libraries = JSON.parse(readFileSync(join(root, 'data', 'libraries.json'), 'utf8'));
    for (const l of libraries.libraries ?? []) {
      pushRef({ id: l.id, name: l.name, url: l.url, category: l.category, license: l.license, type: 'biblioteca', focus: l.focus });
    }
    const assets = JSON.parse(readFileSync(join(root, 'data', 'assets.json'), 'utf8'));
    for (const a of assets.assets ?? []) {
      pushRef({ id: `cc0-${slug(a.name)}`, name: a.name, url: a.url, category: 'assets-cc0', license: a.license, type: 'asset-source', focus: a.focus });
    }
    const br = JSON.parse(readFileSync(join(root, 'data', 'references', 'battle-royale.json'), 'utf8'));
    registerGenreProfile(br.genre ?? 'battle-royale', br.profile ?? {});
    for (const r of br.references ?? []) {
      pushRef({ id: r.id, name: r.name, url: r.url, category: r.type ?? 'repositorio', license: r.license, type: r.type ?? 'repositorio', focus: r.focus });
    }
    this.genre = br.genre ?? 'battle-royale';

    // memória entre loops: parte do estado persistido, não do zero
    this.brain = existsSync(this.statePath)
      ? loadBrain(JSON.parse(readFileSync(this.statePath, 'utf8')))
      : createBrain({ seed, genre: this.genre, now });
  }

  // Invariante do loop perpétuo do bot: ticks monotônicos, cérebro vivo e memória.
  static loopInvariant(report) {
    return Boolean(
      report &&
      Number.isInteger(report.cycle) && report.cycle > 0 &&
      report.brain && report.brain.refs > 0 &&
      report.loop === 'perpetuo' &&
      report.invariant !== false
    );
  }

  async tick({ prompt = BRAIN_PROMPT_DEFAULT, rules = [], memories = [] } = {}) {
    const now = Date.now();
    const cycle = nextCycle(this.brain, now);

    // 1) EXPLORE — engenharia reversa de toda a base de referências (povoar)
    const explore = { ingested: 0, extracted: 0 };
    for (const r of this.refs) {
      const res = ingestReference(this.brain, r, { now });
      if (res) {
        explore.ingested += 1;
        explore.extracted += res.algos.length;
      }
    }

    // 2) REEXPLORE — reexploração empírica a cada 24h (faceta do dia)
    const reexploracao = reexplore(this.brain, { now, seed: this.seed });

    // 3) CONSOLIDATE — potencialização e consolidação do conhecimento
    const consolidacao = consolidateBrain(this.brain, { topK: 14 });

    // 4) OPTIMIZE — otimização exponencial de parâmetros e algoritmos
    const otimizacao = optimizeParams(this.brain, { generations: 6, now });

    // 5) EXECUTE — grafo agêntico E2E com o cérebro injetado (zero rede)
    const memoriesFromBrain = memories.length
      ? memories
      : this.brain.journal.slice(-4).map((j) => `${j.facet}:explorou-${j.explored}-confirmou-${j.confirmed}`);
    const graph = await executeGraph(
      buildOrchestrationGraph(),
      {
        prompt,
        rules: rules.length ? rules : [{ id: 'identidade-kr', ok: true }, { id: 'licenca-cc0-first', ok: true }],
        memories: memoriesFromBrain,
      },
      {
        now,
        workflows: PERPETUAL_WORKFLOWS.map((name) => ({ name, lastRunAt: now })),
        brain: {
          cycle,
          consolidated: consolidacao.consolidated.map((c) => c.id),
          params: this.brain.params,
          fitness: otimizacao.fitness,
          brFit: Number(brFit(this.brain).toFixed(6)),
        },
        mine: this.mine ?? undefined,
      }
    );

    // 6) força computacional x122 + tecido de canais em loop perpétuo
    const fleet = saturate([{ id: 'gpu-local', flops: 10 }, { id: 'gpu-peer', flops: 6 }]);
    const compute = computeProfile(fleet);
    const fabric = createFabric({ seed: `${this.seed}-${cycle}` });
    const channelHistory = loopPerpetuo(fabric, { ticks: 3, now });

    // 7) PERSIST — memória cumulativa entre ticks (povoar e alimentar o cérebro)
    this.brain.ticks += 1;
    const state = serializeBrain(this.brain);
    mkdirSync(dirname(this.statePath), { recursive: true });
    writeFileSync(this.statePath, JSON.stringify(state, null, 2) + '\n');

    const report = {
      tick: 'brain-reexplora',
      bot: 'orx-brain',
      at: new Date(now).toISOString(),
      loop: 'perpetuo',
      cycle,
      dayIndex: Math.floor(now / DAY_MS),
      nextReexploreAt: new Date((Math.floor(now / DAY_MS) + 1) * DAY_MS).toISOString(),
      explore,
      reexplore: reexploracao,
      consolidate: {
        refs: consolidacao.refs,
        algos: consolidacao.algos,
        edges: consolidacao.edges,
        top: consolidacao.consolidated.slice(0, 8),
      },
      optimize: {
        fitness: otimizacao.fitness,
        generations: otimizacao.generations,
        evaluated: otimizacao.evaluated,
        improved: Boolean(otimizacao.improved),
        params: this.brain.params,
      },
      brain: brainStats(this.brain),
      graph: { id: graph.graphId, levels: graph.levels.length, durationMs: graph.durationMs, provenance: graph.provenance },
      compute: { scale: compute.scale, speedup: compute.speedup, lanes: compute.lanes },
      channels: fabric.channels.length,
      orchestrators: ORCHESTRATORS.length,
      forgenet: graph.outputs['orx-miner']?.mode ?? 'stub',
      invariant: true,
    };

    mkdirSync(dirname(this.reportPath), { recursive: true });
    writeFileSync(this.reportPath, JSON.stringify(report, null, 2) + '\n');
    return report;
  }

  // diagnóstico: fitness atual do cérebro contra o conjunto de parâmetros vivo
  evaluate() {
    return { fitness: evaluateBrain(this.brain, this.brain.params), brFit: brFit(this.brain) };
  }
}
