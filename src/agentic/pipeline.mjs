// Camada Agentic SDK · grafo E2E de modelagem + live action (nativo, zero rede)
// Executa o fluxo completo dentro do grafo agêntico (executeGraph PROÍBE fetch,
// provando por construção a ausência de vendors externos). Cada estágio vira
// tarefa útil no mempool da ForgeNet (FTOK via PoW) e é fatiado em x122 shards
// (WORKFLOW_SCALE) para o perfil de força computacional do workflow.

import { createGraph, addNode, executeGraph } from './graph.mjs';
import { ForgeAgentic } from './sdk.mjs';
import { ForgeLedger } from '../forgenet/ledger.mjs';
import { shardWorkload, computeProfile, saturate, WORKFLOW_SCALE } from './compute.mjs';

// Grafo: modelagem → {textura, rig_check, lowpoly, segmento} → {rig, uv,
// completar} → live_action → export → miner → fabric. 12 nós, 7 níveis.
export function buildLiveActionGraph(spec = {}) {
  const g = createGraph('forge-sdk-e2e-live', {
    loop: 'perpetuo',
    vendor: 'local-native',
    prompt: spec.prompt ?? '',
    animation: spec.animation ?? 'preset:walk',
  });
  addNode(g, {
    id: 'modelagem',
    deps: [],
    run: async (_p, ctx) => {
      const taskId = await ctx.client.text_to_model(spec.prompt ?? 'personagem guerreiro cc0 lowpoly', {
        detail: spec.detail ?? 'medium',
        texture: false,
        pbr: false,
      });
      return { taskId, stage: 'text_to_model' };
    },
  });
  addNode(g, {
    id: 'textura',
    deps: ['modelagem'],
    run: async (p, ctx) => ({ taskId: await ctx.client.texture_model(p.modelagem.taskId, { text_prompt: spec.texturePrompt ?? 'pbr cc0 nativo' }), stage: 'texture_model' }),
  });
  addNode(g, {
    id: 'rig_check',
    deps: ['modelagem'],
    run: async (p, ctx) => ({ taskId: await ctx.client.check_riggable(p.modelagem.taskId), stage: 'check_riggable' }),
  });
  addNode(g, {
    id: 'lowpoly',
    deps: ['modelagem'],
    run: async (p, ctx) => ({ taskId: await ctx.client.smart_lowpoly(p.modelagem.taskId, { face_limit: spec.faceLimit ?? 5000 }), stage: 'smart_lowpoly' }),
  });
  addNode(g, {
    id: 'segmento',
    deps: ['modelagem'],
    run: async (p, ctx) => ({ taskId: await ctx.client.mesh_segmentation(p.modelagem.taskId, { granularity: 'simple' }), stage: 'mesh_segmentation' }),
  });
  addNode(g, {
    id: 'rig',
    // modelagem precisa estar nos deps diretos (payload do grafo = deps declarados)
    deps: ['modelagem', 'textura', 'rig_check'],
    run: async (p, ctx) => ({ taskId: await ctx.client.rig_model(p.modelagem.taskId, { rig_type: 'biped' }), stage: 'rig_model' }),
  });
  addNode(g, {
    id: 'uv',
    deps: ['lowpoly'],
    run: async (p, ctx) => ({ taskId: await ctx.client.mesh_uv(p.lowpoly.taskId), stage: 'mesh_uv' }),
  });
  addNode(g, {
    id: 'completar',
    deps: ['segmento'],
    run: async (p, ctx) => ({ taskId: await ctx.client.mesh_completion(p.segmento.taskId), stage: 'mesh_completion' }),
  });
  addNode(g, {
    id: 'live_action',
    deps: ['rig'],
    run: async (p, ctx) => {
      const taskId = await ctx.client.retarget_animation(p.rig.taskId, spec.animation ?? 'preset:walk', {
        bake_animation: true,
        shot: spec.shot ?? { mode: 'orbit' },
        frames: spec.frames ?? 24,
        fps: spec.fps ?? 24,
      });
      return { taskId, stage: 'retarget_animation' };
    },
  });
  addNode(g, {
    id: 'export',
    deps: ['live_action'],
    run: async (p, ctx) => {
      const c = ctx.client;
      const convId = await c.convert_model(p.live_action.taskId, spec.format ?? 'GLB', {});
      const task = await c.wait_for_task(convId);
      const files = await c.download_task_models(task);
      return { taskId: convId, files, stage: 'convert_model' };
    },
  });
  addNode(g, {
    id: 'miner',
    // deps diretos de TODOS os estágios — o payload do grafo só carrega os
    // deps declarados, então o miner recebe as 10 saídas explícitamente
    deps: ['modelagem', 'textura', 'rig_check', 'lowpoly', 'segmento', 'rig', 'uv', 'completar', 'live_action', 'export'],
    run: async (p, ctx) => {
      const stages = [p.modelagem, p.textura, p.rig_check, p.lowpoly, p.segmento, p.rig, p.uv, p.completar, p.live_action, p.export];
      const tasks = stages.map((s, i) => ({ id: s.taskId, type: s.stage, stage: s.stage, costFlops: 1000 + 250 * i }));
      const mine = ctx.mine;
      if (typeof mine !== 'function') return { mode: 'stub', mined: 0, tasks, gate: 'miner' };
      const block = mine(tasks);
      return { mode: 'forgenet', tasks, block: { index: block.index, hash: String(block.hash ?? '').slice(0, 12), reward: block.reward }, gate: 'miner' };
    },
  });
  addNode(g, {
    id: 'fabric',
    deps: ['miner'],
    run: async (p, ctx) => {
      if (p.miner.mode !== 'forgenet') return { mode: 'stub', shards: 0, profile: null, gate: 'fabric' };
      const shards = shardWorkload(p.miner.tasks, WORKFLOW_SCALE);
      const fleet = ctx.fleet ?? saturate([{ id: 'gpu-local', flops: 10 }, { id: 'gpu-peer', flops: 6 }]);
      return { mode: 'forgenet', shards: shards.length, tasksPerShard: Math.ceil(p.miner.tasks.length / WORKFLOW_SCALE), profile: computeProfile(fleet), gate: 'fabric' };
    },
  });
  return g;
}

// Pipeline e2e completo: grafo nativo + ForgeNet (PoW/FTOK) + fatiamento x122.
// Retorna relatório auditável + asset exportado (GLB/GLTF base64).
export async function runLiveActionPipeline(spec = {}, opts = {}) {
  const client = opts.client ?? new ForgeAgentic({ provider: 'native' });
  const ledger = opts.ledger ?? new ForgeLedger({ difficulty: opts.difficulty ?? 4 });
  const graph = buildLiveActionGraph(spec);
  const started = Date.now();
  const result = await executeGraph(
    graph,
    { spec },
    {
      client,
      now: opts.now ?? Date.now(),
      fleet: opts.fleet,
      mine:
        opts.mine === null
          ? undefined
          : opts.mine ??
            ((tasks) => {
              for (const t of tasks) ledger.submitTask({ type: t.type, payload: { id: t.id, stage: t.stage } });
              return ledger.mineBlock('orx-miner');
            }),
    }
  );
  const stageIds = ['modelagem', 'textura', 'rig_check', 'lowpoly', 'segmento', 'rig', 'uv', 'completar', 'live_action', 'export'];
  return {
    graphId: result.graphId,
    levels: result.levels,
    durationMs: result.durationMs,
    provenance: result.provenance,
    stages: Object.fromEntries(Object.entries(result.outputs).filter(([k]) => stageIds.includes(k))),
    miner: result.outputs.miner,
    fabric: result.outputs.fabric,
    ledger: {
      height: ledger.chain.length,
      valid: ledger.validate(),
      ftokOrxMiner: ledger.balance('orx-miner'),
      difficulty: ledger.difficulty,
    },
    asset: result.outputs.export?.files?.model ?? null,
    elapsedMs: Date.now() - started,
  };
}
