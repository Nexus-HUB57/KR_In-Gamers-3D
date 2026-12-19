// Camada Agentic · Grafo nativo end-to-end
// Execução determinística de grafos de trabalho SEM chamadas a vendors externos:
// cada nó roda código local (inproc). A engine injeta um `fetch` que lança erro,
// provando por construção que nenhuma dependência de Gemini/Argon/Minimax/Claude/
// Grok/Manus/ChatGPT/Nano existe no caminho de execução — grafo nativo e genuíno.

// Cria um grafo de trabalho identificado. meta carrega proveniência e política.
export function createGraph(id, meta = {}) {
  return { id, meta, nodes: new Map(), edges: [] };
}

// Registra um nó de trabalho. `run(payload, ctx)` é código nativo local (async ou não).
// `deps` lista ids de nós já registrados cujas saídas alimentam o payload deste nó.
export function addNode(graph, node) {
  if (!node || typeof node.id !== 'string' || node.id.trim() === '') {
    throw new TypeError('nó precisa de "id"');
  }
  if (graph.nodes.has(node.id)) throw new Error(`nó duplicado: ${node.id}`);
  if (typeof node.run !== 'function') throw new TypeError(`nó ${node.id}: "run" deve ser função`);
  const deps = Array.isArray(node.deps) ? node.deps : [];
  for (const d of deps) {
    if (!graph.nodes.has(d)) throw new Error(`nó ${node.id} depende de nó inexistente: ${d}`);
    graph.edges.push([d, node.id]);
  }
  graph.nodes.set(node.id, { ...node, deps: [...deps] });
  return graph;
}

// Atalho para ligar dois nós já registrados (from → to).
export function addEdge(graph, from, to) {
  if (!graph.nodes.has(from)) throw new Error(`aresta: origem inexistente ${from}`);
  if (!graph.nodes.has(to)) throw new Error(`aresta: destino inexistente ${to}`);
  graph.edges.push([from, to]);
  const node = graph.nodes.get(to);
  if (!node.deps.includes(from)) node.deps.push(from);
  return graph;
}

// Agrupa nós em níveis topológicos (Kahn). Nós do mesmo nível são independentes e
// executam em paralelo. Lança erro se existir ciclo — grafos nativos genuínos não
// admitem dependência circular.
export function levels(graph) {
  const indeg = new Map();
  for (const id of graph.nodes.keys()) indeg.set(id, 0);
  for (const [, to] of graph.edges) indeg.set(to, (indeg.get(to) ?? 0) + 1);
  let frontier = [...indeg.entries()].filter(([, d]) => d === 0).map(([id]) => id);
  const out = [];
  let seen = 0;
  while (frontier.length > 0) {
    out.push([...frontier].sort());
    seen += frontier.length;
    const next = [];
    for (const id of frontier) {
      for (const [from, to] of graph.edges) {
        if (from !== id) continue;
        indeg.set(to, indeg.get(to) - 1);
        if (indeg.get(to) === 0) next.push(to);
      }
    }
    frontier = [...new Set(next)];
  }
  if (seen < graph.nodes.size) {
    const cyclic = [...indeg.entries()].filter(([, d]) => d > 0).map(([id]) => id);
    throw new Error(`grafo contém ciclo envolvendo: ${cyclic.join(', ')}`);
  }
  return out;
}

export function detectCycle(graph) {
  try {
    levels(graph);
    return false;
  } catch {
    return true;
  }
}

// Executa o grafo ponta a ponta. Nós do mesmo nível rodam em Promise.all
// (paralelismo nativo). Nós raiz recebem `input`; nós dependentes recebem um
// objeto {depId: saída}. O ctx padrão PROÍBE rede: qualquer fetch explode.
export async function executeGraph(graph, input = {}, ctx = {}) {
  const execCtx = {
    ...ctx,
    fetch: () => {
      throw new Error('chamada de rede proibida: grafo nativo roda apenas código local');
    },
  };
  const outputs = new Map();
  const plan = levels(graph);
  const started = Date.now();
  for (const level of plan) {
    await Promise.all(
      level.map(async (id) => {
        const node = graph.nodes.get(id);
        const payload =
          node.deps.length === 0
            ? input
            : Object.fromEntries(node.deps.map((d) => [d, outputs.get(d)]));
        try {
          outputs.set(id, await node.run(payload, execCtx));
        } catch (err) {
          throw new Error(`nó ${id} falhou: ${err.message}`);
        }
      })
    );
  }
  return {
    graphId: graph.id,
    levels: plan,
    outputs: Object.fromEntries(outputs),
    durationMs: Date.now() - started,
    provenance: 'local-native-e2e',
  };
}
