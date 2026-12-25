// ForgeNet · escalonador reativo de tarefas de GPU
// LPT (longest processing time first): ordena por custo decrescente e atribui
// cada tarefa ao nó com menor tempo projetado de conclusão (ETA = custo/flops).
// Otimização real vs cota por contagem: tarefa cara não cai no nó lento só
// porque a cota dele ainda tinha vaga; makespan projetado cai (medido em teste).
export function schedule(tasks, nodes, { strategy = 'weighted' } = {}) {
  if (strategy !== 'weighted') throw new Error(`estratégia não suportada: ${strategy}`);
  if (!Array.isArray(tasks) || !Array.isArray(nodes)) throw new TypeError('tasks e nodes devem ser arrays');
  const plan = nodes.map((n) => ({ node: n.id, tasks: [], etaMs: 0 }));
  if (!nodes.length) return plan;
  const sorted = [...tasks].sort((a, b) => (Number(b.costFlops) || 0) - (Number(a.costFlops) || 0));
  for (const task of sorted) {
    let best = 0; let bestFinish = Infinity;
    for (let i = 0; i < nodes.length; i++) {
      const finish = plan[i].etaMs + estimateEta(task, nodes[i]);
      if (finish < bestFinish) { bestFinish = finish; best = i; }
    }
    plan[best].tasks.push(task.id);
    plan[best].etaMs = bestFinish;
  }
  return plan;
}
export function estimateEta(task, node) {
  const flops = Math.max(1, Number(node.flops) || 1);
  return Math.ceil(((Number(task.costFlops) || 0) / flops) * 1000);
}
export function makespanMs(plan) { return plan.reduce((m, p) => Math.max(m, p.etaMs || 0), 0); }
