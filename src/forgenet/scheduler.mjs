// ForgeNet · escalonador reativo de tarefas de GPU
// Distribui tarefas entre nós (fullnodes) com pesos proporcionais a flops.
export function schedule(tasks, nodes, { strategy = 'weighted' } = {}) {
  if (strategy !== 'weighted') throw new Error(`estratégia não suportada: ${strategy}`);
  if (!Array.isArray(tasks) || !Array.isArray(nodes)) throw new TypeError('tasks e nodes devem ser arrays');

  const weights = nodes.map((n) => Math.max(1, Number(n.flops) || 1));
  const total = weights.reduce((s, w) => s + w, 0);
  const plan = nodes.map((n) => ({ node: n.id, tasks: [] }));

  // cota proporcional por nó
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

// ETA heurística (ms) de uma tarefa num nó GPU
export function estimateEta(task, node) {
  const flops = Math.max(1, Number(node.flops) || 1);
  return Math.ceil((Number(task.costFlops) / flops) * 1000);
}
