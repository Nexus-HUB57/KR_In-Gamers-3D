// Camada Agentic · relay GitHub Actions
// Ponte entre o tecido agêntico e os Works/Actions do GitHub: detecta workflows
// adormecidos (sem atividade há mais de 3 anos, habilitados ou não) e gera o plano
// de reestabelecimento — workflow_dispatch em loop perpétuo, mantido pelo heartbeat.

export const DORMANT_YEARS = 3;
export const YEAR_MS = 365 * 24 * 60 * 60 * 1000;
export const DORMANT_THRESHOLD_MS = DORMANT_YEARS * YEAR_MS;
export const PERPETUAL_WORKFLOWS = [
  'agentic-heartbeat',
  'agentic-relay',
  'agentic-sdk-e2e',
  'forgenet-tick',
  'fabric-rebalance',
  'chain-perpetuo',
];

function toMs(ts) {
  if (typeof ts === 'number') return ts;
  const t = Date.parse(ts);
  return Number.isNaN(t) ? 0 : t;
}

// Detecta workflows adormecidos: lastRunAt (ms ou ISO) mais antigo que 3 anos.
export function detectDormantWorkflows(workflows, now = Date.now(), threshold = DORMANT_THRESHOLD_MS) {
  if (!Array.isArray(workflows)) throw new TypeError('workflows deve ser array');
  return workflows
    .map((w) => ({ ...w, lastRunMs: toMs(w.lastRunMs ?? w.lastRunAt) }))
    .filter((w) => now - w.lastRunMs > threshold)
    .map((w) => ({
      name: w.name,
      dormantForYears: Number(((now - w.lastRunMs) / YEAR_MS).toFixed(2)),
      reason: `sem execução há mais de ${DORMANT_YEARS} anos`,
    }));
}

// Payload canônico de re-dispatch (consumido por `gh workflow run` / REST API).
export function dispatchPayload({ workflow, ref = 'main', inputs = {} } = {}) {
  if (!workflow || typeof workflow !== 'string') throw new TypeError('workflow obrigatório (string)');
  return {
    event_type: 'forge-reestablish',
    workflow,
    ref,
    inputs: { reason: 'reestabelecer-conexao', loop: 'perpetuo', ...inputs },
  };
}

// Plano completo: um dispatch por workflow adormecido, com a idade da dormência.
export function reestablishPlan(workflows, now = Date.now()) {
  return detectDormantWorkflows(workflows, now).map((d) => ({
    ...dispatchPayload({ workflow: d.name }),
    dormantForYears: d.dormantForYears,
  }));
}

// Estado do heartbeat gravado em .forge/heartbeat.json a cada tick do cron.
export function heartbeat({ tick, channels = [], workflows = [], now = Date.now() } = {}) {
  if (!Number.isInteger(tick) || tick < 0) throw new TypeError('tick deve ser inteiro >= 0');
  const plan = reestablishPlan(workflows, now);
  return {
    tick,
    at: new Date(now).toISOString(),
    loop: 'perpetuo',
    connections: channels.map((c) => ({ id: c.id, status: c.status ?? 'active' })),
    revived: plan.map((r) => r.workflow),
    plan,
    nextTickAt: new Date(now + 30 * 60 * 1000).toISOString(),
  };
}

// Invariante do loop: tick monotônico e conexões presentes — o loop nunca morre.
export function loopInvariant(state) {
  return Boolean(
    state &&
      Number.isInteger(state.tick) &&
      state.tick >= 0 &&
      Array.isArray(state.connections) &&
      state.connections.length > 0 &&
      state.loop === 'perpetuo'
  );
}
