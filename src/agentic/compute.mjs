// Camada Agentic · força computacional do workflow x122
// O tecido de computação é dimensionado para fatiar qualquer carga em 122 shards
// (WORKFLOW_SCALE) distribuídos entre os nós disponíveis — quanto mais nós na frota,
// mais paralelismo efetivo, até o teto de x122 no relógio de parede.

export const WORKFLOW_SCALE = 122;

// Fatiamento round-robin determinístico: exatamente `scale` shards, nenhuma tarefa
// perdida ou duplicada, diferença de carga entre shards ≤ 1.
export function shardWorkload(tasks, scale = WORKFLOW_SCALE) {
  if (!Number.isInteger(scale) || scale < 1) throw new TypeError('scale deve ser inteiro >= 1');
  if (!Array.isArray(tasks)) throw new TypeError('tasks deve ser array');
  const shards = Array.from({ length: scale }, () => []);
  tasks.forEach((task, i) => {
    shards[i % scale].push(task);
  });
  return shards;
}

// Perfil de força computacional do tecido (nodes: [{id, flops}]).
// lanes = paralelismo efetivo (min(scale, nós)); speedup de relógio de parede ≈ lanes;
// capacityIndex = Σ flops × lanes — índice de força computacional do workflow.
export function computeProfile(nodes) {
  if (!Array.isArray(nodes) || nodes.length === 0) {
    throw new TypeError('nodes deve ser array não vazio');
  }
  const totalFlops = nodes.reduce((s, n) => s + Math.max(1, Number(n.flops) || 1), 0);
  const lanes = Math.min(WORKFLOW_SCALE, nodes.length);
  return {
    scale: WORKFLOW_SCALE,
    nodes: nodes.length,
    totalFlops,
    lanes,
    speedup: lanes,
    capacityIndex: totalFlops * lanes,
  };
}

// Dimensiona a frota até saturar o paralelismo x122: completa com lanes locais
// (cada lane é um slot de shard; em produção mapeia para worker/thread/GPU do nó).
export function saturate(nodes, flopsPerNode = 1) {
  const out = [...nodes];
  while (out.length < WORKFLOW_SCALE) {
    out.push({
      id: `lane-${String(out.length).padStart(3, '0')}`,
      flops: Math.max(1, Number(flopsPerNode) || 1),
    });
  }
  return out;
}
