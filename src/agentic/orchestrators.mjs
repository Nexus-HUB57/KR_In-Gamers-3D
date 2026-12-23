// Camada Agentic · 10 orquestradores nativos (mapeados nas camadas do CEREBRO)
// ZERO dependência de vendors externos (Gemini, Argon, Minimax, Claude, Grok,
// Manus, ChatGPT, Nano): cada orquestrador é código nativo determinístico executado
// in-process pelos grafos end-to-end. "Última onda" aqui = RAG nativo, grafo de
// agentes, MCP/Skills, FullNode e consenso — sem API paga, sem chave, sem nuvem.
// Pontes: orx-miner → ForgeNet (via ctx.mine injetável), orx-relay → GitHub Actions.

import { createGraph, addNode } from './graph.mjs';
import { reestablishPlan } from './relay.mjs';

export const VENDOR_POLICY = {
  transport: 'inproc',
  vendor: 'local-native',
  forbidden: ['gemini', 'argon', 'minimax', 'claude', 'grok', 'chatgpt', 'manus', 'nano'],
  statement: 'Execução 100% nativa: nenhuma chamada externa a LLMs de terceiros no caminho crítico.',
};

export const ORCHESTRATORS = [
  {
    id: 'orx-reptil',
    layer: 'CEREBRO/01 nucleo_reptiliano',
    role: 'guardiao de sobrevivencia (regras inquebraveis)',
    channels: ['chan-guard-a'],
    vendor: VENDOR_POLICY.vendor,
    transport: VENDOR_POLICY.transport,
    weight: 5,
    run: async (payload) => {
      const rules = Array.isArray(payload?.rules) ? payload.rules : [];
      const violations = rules.filter((r) => r && r.ok === false).map((r) => r.id);
      return { approved: violations.length === 0, violations, gate: 'reptil' };
    },
  },
  {
    id: 'orx-limbico',
    layer: 'CEREBRO/02 memoria_limbica',
    role: 'memoria contextual com peso emocional',
    channels: ['chan-memory-b'],
    vendor: VENDOR_POLICY.vendor,
    transport: VENDOR_POLICY.transport,
    weight: 3,
    run: async (payload) => {
      const memories = Array.isArray(payload?.memories) ? payload.memories : [];
      return {
        recalled: memories.slice(-8),
        emotionalWeight: memories.length,
        gate: 'limbico',
      };
    },
  },
  {
    id: 'orx-brain',
    layer: 'CEREBRO/04 neocortex (cortez associativa — conhecimento)',
    role: 'engenharia reversa das referências mundiais + otimização exponencial de parâmetros (bot fulltime)',
    channels: ['chan-memory-b', 'chan-plan-c'],
    vendor: VENDOR_POLICY.vendor,
    transport: VENDOR_POLICY.transport,
    weight: 5,
    run: async (payload, ctx) => {
      const brain = ctx?.brain;
      if (!brain) return { mode: 'stub', consolidated: 0, params: 0, brFit: 0, gate: 'brain' };
      return {
        mode: 'native',
        cycle: brain.cycle ?? 0,
        consolidated: Array.isArray(brain.consolidated) ? brain.consolidated : [],
        params: brain.params ?? {},
        fitness: Number(brain.fitness ?? 0),
        brFit: Number(brain.brFit ?? 0),
        gate: 'brain',
      };
    },
  },
  {
    id: 'orx-cortex-input',
    layer: 'CEREBRO/03 neocortex (camada IV)',
    role: 'tokenizacao do prompt bruto',
    channels: ['chan-plan-c'],
    vendor: VENDOR_POLICY.vendor,
    transport: VENDOR_POLICY.transport,
    weight: 2,
    run: async (payload) => {
      const prompt = String(payload?.prompt ?? '');
      const tokens = prompt.toLowerCase().split(/\s+/).filter(Boolean);
      return { tokens, tokenCount: tokens.length, gate: 'cortex-input' };
    },
  },
  {
    id: 'orx-planner',
    layer: 'CEREBRO/03 neocortex (camadas II-III)',
    role: 'decomposicao do objetivo em grafo de trabalho',
    channels: ['chan-plan-c', 'chan-plan-d'],
    vendor: VENDOR_POLICY.vendor,
    transport: VENDOR_POLICY.transport,
    weight: 4,
    run: async (payload) => {
      const tokens = payload?.['orx-cortex-input']?.tokens ?? [];
      const objective = tokens.slice(0, 12).join('-') || 'objetivo';
      const base = tokens.length ? tokens.slice(0, 8) : ['tarefa'];
      const tasks = base.map((t, i) => ({ id: `task-${i}-${t}`, kind: 'asset-index' }));
      return { objective, tasks, gate: 'planner' };
    },
  },
  {
    id: 'orx-builder',
    layer: 'CEREBRO/03 neocortex (camada V)',
    role: 'geracao de cena/codigo/assets via Skills',
    channels: ['chan-build-d'],
    vendor: VENDOR_POLICY.vendor,
    transport: VENDOR_POLICY.transport,
    weight: 4,
    run: async (payload) => {
      const tasks = payload?.['orx-planner']?.tasks ?? [];
      const artifacts = tasks.map((t) => ({ id: `art-${t.id}`, kind: t.kind, status: 'built' }));
      return { artifacts, gate: 'builder' };
    },
  },
  {
    id: 'orx-hyper3d',
    layer: 'CEREBRO/03 neocortex (camada V — ponte de agentes)',
    role: 'despacha os Agentes AI Hyper3D (Rodin + ForMesh3D) pela ponte nativa com capability check',
    channels: ['chan-build-d'],
    vendor: VENDOR_POLICY.vendor,
    transport: VENDOR_POLICY.transport,
    weight: 4,
    run: async (payload) => {
      const { runAgent, listAgents } = await import('../studio/agents.mjs');
      const agent = payload?.agent ?? null;
      const params = payload?.params ?? {};
      if (!agent) return { dispatched: null, catalog: listAgents().map((a) => a.id), gate: 'hyper3d' };
      const result = runAgent(agent, params, payload?.ctx ?? {});
      return { dispatched: agent, ok: result.ok === true, result, gate: 'hyper3d' };
    },
  },
  {
    id: 'orx-reviewer',
    layer: 'CEREBRO/03 neocortex (camada VI)',
    role: 'feedback/autoavaliacao contra contratos',
    channels: ['chan-review-e'],
    vendor: VENDOR_POLICY.vendor,
    transport: VENDOR_POLICY.transport,
    weight: 4,
    run: async (payload) => {
      const artifacts = payload?.['orx-builder']?.artifacts ?? [];
      const issues = artifacts.filter((a) => a.status !== 'built').map((a) => a.id);
      return { pass: issues.length === 0, artifacts: artifacts.length, issues, gate: 'reviewer' };
    },
  },
  {
    id: 'orx-miner',
    layer: 'PONTE/Forgenet',
    role: 'enfileira trabalho util no mempool e minera blocos FTOK',
    channels: ['chan-gpu-f'],
    vendor: VENDOR_POLICY.vendor,
    transport: VENDOR_POLICY.transport,
    weight: 5,
    run: async (payload, ctx) => {
      const tasks = payload?.['orx-planner']?.tasks ?? [];
      const mine = ctx?.mine;
      if (typeof mine !== 'function') return { mode: 'stub', mined: 0, gate: 'miner' };
      const block = mine(tasks);
      return {
        mode: 'forgenet',
        block: {
          index: block.index,
          hash: String(block.hash ?? '').slice(0, 12),
          tasks: Array.isArray(block.tasks) ? block.tasks.length : 0,
        },
        gate: 'miner',
      };
    },
  },
  {
    id: 'orx-relay',
    layer: 'PONTE/GitHub-Actions',
    role: 'mantem conexoes vivas e reativa workflows adormecidos (>3 anos)',
    channels: ['chan-relay-g'],
    vendor: VENDOR_POLICY.vendor,
    transport: VENDOR_POLICY.transport,
    weight: 5,
    run: async (payload, ctx) => {
      const workflows = Array.isArray(ctx?.workflows) ? ctx.workflows : [];
      const plan = reestablishPlan(workflows, Number(ctx?.now) || Date.now());
      return { plan, revived: plan.map((p) => p.workflow), gate: 'relay' };
    },
  },
  {
    id: 'orx-arbiter',
    layer: 'PONTE/Consenso',
    role: 'quorum entre orquestradores e arbitragem de conflitos',
    channels: ['chan-arbiter-h'],
    vendor: VENDOR_POLICY.vendor,
    transport: VENDOR_POLICY.transport,
    weight: 3,
    run: async (payload) => {
      const review = payload?.['orx-reviewer'] ?? {};
      const miner = payload?.['orx-miner'] ?? {};
      const relay = payload?.['orx-relay'] ?? {};
      const reptil = payload?.['orx-reptil'] ?? {};
      const votes = [
        { voter: 'reviewer', ok: review.pass !== false },
        { voter: 'miner', ok: miner.mode !== undefined },
        { voter: 'relay', ok: Array.isArray(relay.plan) },
        { voter: 'reptil', ok: reptil.approved !== false },
      ];
      const approvals = votes.filter((v) => v.ok).length;
      return {
        quorum: votes.length,
        approvals,
        votes,
        decision: approvals >= Math.ceil(votes.length / 2) ? 'prossiga' : 'escalar',
        gate: 'arbiter',
      };
    },
  },
];

export function listOrchestrators() {
  return [...ORCHESTRATORS];
}

export function getOrchestrator(id) {
  return ORCHESTRATORS.find((o) => o.id === id) ?? null;
}

// Grafo agêntico end-to-end padrão: sobrevivência + memória + entrada rodam em
// paralelo; o cérebro (conhecimento reverso) alimenta o plano; build/mineração;
// revisão; consenso fecha o ciclo.
// 6 níveis topológicos, 10 nós, zero rede.
export function buildOrchestrationGraph() {
  const byId = new Map(ORCHESTRATORS.map((o) => [o.id, o]));
  const run = (id) => byId.get(id).run;
  const g = createGraph('forge-agentic-e2e', { loop: 'perpetuo', vendor: VENDOR_POLICY.vendor });
  // ordem de declaração respeita dependências (addNode exige dep pré-existente)
  addNode(g, { id: 'orx-reptil', run: run('orx-reptil'), deps: [] });
  addNode(g, { id: 'orx-limbico', run: run('orx-limbico'), deps: [] });
  addNode(g, { id: 'orx-cortex-input', run: run('orx-cortex-input'), deps: [] });
  addNode(g, { id: 'orx-relay', run: run('orx-relay'), deps: [] });
  addNode(g, { id: 'orx-brain', run: run('orx-brain'), deps: ['orx-limbico'] });
  addNode(g, { id: 'orx-planner', run: run('orx-planner'), deps: ['orx-cortex-input', 'orx-brain'] });
  addNode(g, { id: 'orx-builder', run: run('orx-builder'), deps: ['orx-planner'] });
  addNode(g, { id: 'orx-miner', run: run('orx-miner'), deps: ['orx-planner'] });
  addNode(g, { id: 'orx-reviewer', run: run('orx-reviewer'), deps: ['orx-builder'] });
  addNode(g, {
    id: 'orx-arbiter',
    run: run('orx-arbiter'),
    deps: ['orx-reviewer', 'orx-miner', 'orx-relay', 'orx-reptil'],
  });
  return g;
}
