// ForgeNet · escalonador reativo de tarefas de GPU
// LPT (longest processing time first): ordena por custo decrescente e atribui
// cada tarefa ao nó com menor tempo projetado de conclusão (ETA = custo/flops).
// Otimização real vs cota por contagem: tarefa cara não cai no nó lento só
// porque a cota dele ainda tinha vaga; makespan projetado cai (medido em teste).
//
// ForgeOpt O3 (rebase sobre o LPT canônico): a cota por CONTAGEM do scheduler
// pré-auditoria foi preservada como estratégia 'weighted-count' — baseline
// explícita do gate lpt_makespan (LPT ≤ count) e opção para frotas que
// queiram distribuição por cota. O padrão segue o LPT canônico (contrato
// remoto intocado: plan com etaMs + makespanMs).
export function schedule(tasks, nodes, { strategy = 'weighted' } = {}) {
  if (strategy !== 'weighted' && strategy !== 'weighted-count') {
    throw new Error(`estratégia não suportada: ${strategy}`);
  }
  if (!Array.isArray(tasks) || !Array.isArray(nodes)) throw new TypeError('tasks e nodes devem ser arrays');
  const plan = nodes.map((n) => ({ node: n.id, tasks: [], etaMs: 0 }));
  if (!nodes.length) return plan;

  if (strategy === 'weighted-count') {
    // O3 baseline legado: cota por contagem proporcional a flops (pré-auditoria)
    const weights = nodes.map((n) => Math.max(1, Number(n.flops) || 1));
    const total = weights.reduce((s, w) => s + w, 0);
    const quota = weights.map((w) => Math.max(1, Math.round((w / total) * tasks.length)));
    let t = 0;
    for (let i = 0; i < nodes.length && t < tasks.length; i++) {
      for (let q = 0; q < quota[i] && t < tasks.length; q++, t++) {
        plan[i].tasks.push(tasks[t].id);
      }
    }
    // sobras vão para o nó menos carregado (reativo: equilibra fila em runtime)
    while (t < tasks.length) {
      const leastLoaded = plan.reduce((a, b) => (b.tasks.length < a.tasks.length ? b : a));
      leastLoaded.tasks.push(tasks[t].id);
      t += 1;
    }
    return plan;
  }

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
