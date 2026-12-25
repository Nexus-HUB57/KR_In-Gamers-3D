// ZFORGE 3D — Rerank cross-encoder (W1) via Provider HTTP
// Prescrição `knowledge/rag-retrieval-optimization.md`: "recuperar amplo
// (top-50) e rerankear para top-10/20 é o maior ganho por milissegundo
// gasto" — −67% de falhas de recall@20 (5,7% → 1,9%, contextual retrieval
// Anthropic). O provider padrão é o bge-reranker-v2-m3 self-hosted a custo
// zero via TEI (Text Embeddings Inference):
//
//   POST /rerank {"query": "...", "texts": ["..."], "raw_scores": false, "truncate": true}
//   -> [{"index": 1, "score": 0.99}, {"index": 0, "score": 0.42}]
//
// O plug point é o contrato `RerankProvider` (objeto com `rerank(query,
// texts)` e `model`) — o resto da pipeline (`store.searchRerank`) não
// conhece o provider concreto, mesmo padrão do EmbeddingProvider.
// Zero dependências (fetch global do Node 18+); determinístico: permutação
// completa validada, desc por score, desempate por índice ascendente.

/** Profundidade de recuperação padrão antes do rerank (top-50 -> top-k). */
export const RERANK_RETRIEVE_K = 50;

/** Modelo cross-encoder padrão do provider (bge-reranker-v2-m3). */
export const RERANK_MODEL = 'bge-reranker-v2-m3';

/**
 * Valida e ordena o retorno de qualquer RerankProvider (defesa em
 * profundidade do contrato): permutação completa de 0..n-1, desc por score,
 * desempate por índice ascendente.
 */
export function validateAndSortRerank(order, n) {
  if (!Array.isArray(order) || order.length !== n) {
    throw new Error(`rerank provider devolveu ${order?.length ?? '?'} scores para ${n} candidatos`);
  }
  const seen = new Array(n).fill(false);
  for (const r of order) {
    if (!Number.isInteger(r.index) || r.index < 0 || r.index >= n) {
      throw new Error(`rerank provider devolveu índice inválido ${r.index} (n=${n})`);
    }
    if (seen[r.index]) {
      throw new Error(`rerank provider devolveu índice duplicado ${r.index} (n=${n})`);
    }
    seen[r.index] = true;
  }
  return [...order]
    .map((r) => ({ index: r.index, score: Number(r.score) }))
    .sort((a, b) => b.score - a.score || a.index - b.index);
}

/** Reranker identidade (offline): preserva a ordem de entrada com scores
 * decrescentes unitários — mantém a pipeline determinística e auditável
 * quando nenhum provider de cross-encoder está configurado. */
export class NoopReranker {
  get model() { return 'noop'; }
  async rerank(_query, texts) {
    const n = Math.max(texts.length, 1);
    return texts.map((_, i) => ({ index: i, score: 1 - i / n }));
  }
}

/** Reranker cross-encoder REAL via Provider HTTP — API /rerank do TEI.
 * `url` é a base do provider (ex.: http://127.0.0.1:8080) ou a rota completa
 * já terminando em /rerank. Somente http:// (TEI self-hosted em
 * loopback/rede interna; p/ TLS, deposite atrás de proxy HTTP puro).
 * Timeout padrão: 2000 ms. */
export class HttpReranker {
  constructor({ url, model = RERANK_MODEL, timeoutMs = 2000 } = {}) {
    if (!url || !String(url).startsWith('http://')) {
      throw new Error(`rerank HTTP: esquema suportado é http:// (provider TEI self-hosted em loopback/rede interna); recebido '${url}'`);
    }
    this.url = String(url).replace(/\/+$/, '');
    this.model = model;
    this.timeoutMs = Math.max(100, timeoutMs | 0 || 2000);
  }

  /** Resolve `{base}[/rerank]` -> rota normalizada do endpoint. */
  get endpoint() {
    return this.url.endsWith('/rerank') ? this.url : `${this.url}/rerank`;
  }

  async rerank(query, texts) {
    if (!texts?.length) return [];
    const res = await fetch(this.endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ query, texts, raw_scores: false, truncate: true, return_text: false }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) {
      throw new Error(`rerank HTTP: status ${res.status} — ${String(await res.text()).slice(0, 200)}`);
    }
    const hits = await res.json();
    return validateAndSortRerank(hits, texts.length);
  }
}
