// ZFORGE 3D — Vector store JSON (ZBRAIN/store)
// Persistência simples e auditável: um arquivo, sem servidor, sem dependências.
// W2 troca o backend por sqlite/pgvector sem alterar a interface.
//
// Fase B (estado da arte 2026): além do ranking denso (cosseno TF-IDF),
// o store mantém um índice lexical BM25 e expõe `searchHybrid` — fundição
// por Reciprocal Rank Fusion (RRF, k=60), o padrão validado (arXiv
// 2604.01733: híbrido RRF domina denso puro e lexical puro; contextual
// retrieval Anthropic: híbrido −49% de falhas de recall@20).

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { TextEmbedder, cosine } from './embed.js';
import { Bm25Index } from './bm25.js';
import { validateAndSortRerank, RERANK_RETRIEVE_K } from './rerank.js';
import { SearchMode, HnswIndex } from './ann.js';

/** Constante k da Reciprocal Rank Fusion — padrão validado da literatura. */
export const RRF_K = 60;

export class VectorStore {
  constructor(path) {
    this.path = path;
    this.docs = []; // { id, text, meta, vec: number[] }
    this.embedder = new TextEmbedder();
    this.bm25 = new Bm25Index();
    this._fitted = false;
  }

  get size() { return this.docs.length; }

  /** Indexa documentos: refita IDF e recalcula TODOS os vetores (determinístico). */
  addDocs(docs) {
    const all = [...this.docs.map((d) => d.text), ...docs.map((d) => d.text)];
    this.embedder = new TextEmbedder({ dims: 384 });
    this.embedder.fit(all);
    this.docs = [
      ...this.docs.map((d) => ({ ...d, vec: [...this.embedder.embed(d.text)] })),
      ...docs.map((d) => ({
        id: d.id, text: d.text, meta: d.meta ?? {},
        vec: [...this.embedder.embed(d.text)],
      })),
    ];
    this._fitted = true;
    this.bm25.fit(this.docs.map((d) => d.text));
    return this.docs.length;
  }

  /** Busca por similaridade de cosseno (ranking DENSO puro).
   * @returns [{id, score, meta, text}] */
  search(query, k = 4) {
    if (this.size === 0) return [];
    const q = this.embedder.embed(query);
    return this.docs
      .map((d) => ({ id: d.id, score: +cosine(q, d.vec).toFixed(4), meta: d.meta, text: d.text }))
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.max(1, k | 0));
  }

  /** Ranking denso COMPLETO sobre ids posicionais (determinístico). */
  _denseRank(query) {
    const q = this.embedder.embed(query);
    return this.docs
      .map((d, pos) => ({ pos, score: cosine(q, d.vec) }))
      .sort((a, b) => b.score - a.score || a.pos - b.pos);
  }

  /**
   * Busca HÍBRIDA (Fase B): funde ranking denso (cosseno) + lexical (BM25)
   * por RRF — score(d) = Σ 1/(rrfK + rank_i(d)) sobre os dois rankings.
   * Determinístico: desempate por id (comparação por codepoint).
   * @returns [{id, score(rrf), dense, lexical, meta, text}] — `dense`/`lexical`
   *   são os scores brutos de cada signal (0 = não ranqueado naquela lista).
   */
  searchHybrid(query, k = 4, { rrfK = RRF_K } = {}) {
    if (this.size === 0) return [];
    return this._fuseRRF(this._denseRank(query), this.bm25.rank(query), rrfK, k);
  }

  /** Fusão RRF compartilhada pelos modos exato (Fase B) e escalado (Fase 3):
   * score(d) = Σ 1/(rrfK + rank_i(d)); evidência zero em AMBOS os sinais
   * não entra na fusão; desempate por id. `dense` = [{pos, score}] completo;
   * `lexical` = [{id, score}] completo (id = posição no corpus). */
  _fuseRRF(dense, lexical, rrfK, k) {
    const entries = this.docs.map((d, pos) => ({
      pos, id: d.id, denseRank: null, lexRank: null, denseScore: 0, lexScore: 0,
      meta: d.meta, text: d.text,
    }));
    dense.forEach((r, i) => { if (r.score > 0) { entries[r.pos].denseRank = i + 1; entries[r.pos].denseScore = +r.score.toFixed(4); } });
    lexical.forEach((r, i) => { if (r.score > 0) { entries[r.id].lexRank = i + 1; entries[r.id].lexScore = +r.score.toFixed(4); } });
    return entries
      .filter((e) => e.denseRank !== null || e.lexRank !== null)
      .map((e) => ({
        id: e.id,
        score: +[e.denseRank, e.lexRank].filter(Boolean)
          .reduce((s, r) => s + 1 / (rrfK + r), 0).toFixed(6),
        dense: e.denseScore,
        lexical: e.lexScore,
        meta: e.meta,
        text: e.text,
      }))
      .sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .slice(0, Math.max(1, k | 0));
  }

  /**
   * W1 (prescrição: "rerank é o ganho mais barato") — recupera AMPLO
   * (hybrid top-retrieveK, default 50) e rerankeia para top-k com um
   * cross-encoder REAL via Provider HTTP (bge-reranker-v2-m3 no endpoint
   * /rerank do TEI). Plug point: objeto com `rerank(query, texts)` e
   * `model` (HttpReranker p/ cross-encoder real, NoopReranker p/ ordem de
   * entrada). O score principal passa a ser o do cross-encoder; dense/
   * lexical são preservados para auditoria. Determinístico: permutação
   * completa validada, desc por score, desempate por índice ascendente.
   */
  async searchRerank(query, k = 10, reranker, { retrieveK = RERANK_RETRIEVE_K } = {}) {
    if (this.size === 0) return [];
    if (!reranker || typeof reranker.rerank !== 'function') {
      throw new Error('searchRerank: reranker obrigatório (HttpReranker p/ cross-encoder real, NoopReranker p/ ordem de entrada)');
    }
    const broad = this.searchHybrid(query, Math.max(retrieveK | 0, k | 0));
    if (!broad.length) return [];
    const order = validateAndSortRerank(await reranker.rerank(query, broad.map((h) => h.text)), broad.length);
    return order
      .slice(0, Math.max(1, k | 0))
      .map((r) => ({ ...broad[r.index], score: +r.score.toFixed(4), rerank: +r.score.toFixed(4) }))
      .sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  /**
   * Fase 3 — híbrido com GATE DE ESCALA (prescrição: ANN/HNSW só acima de
   * ~50 mil vetores): abaixo do limite delega para searchHybrid (varredura
   * exata, recall 100%); acima, o canal denso vem do grafo HNSW
   * determinístico (m=16, ef_construct=100, ef_search=64) e o lexical segue
   * BM25 exato — fundição RRF idêntica ao modo exato.
   */
  searchHybridScaled(query, k = 4, { rrfK = RRF_K } = {}) {
    if (this.size === 0) return [];
    if (SearchMode.forScale(this.size) === SearchMode.BruteForce) {
      return this.searchHybrid(query, k, { rrfK });
    }
    const retrieve = Math.max(RERANK_RETRIEVE_K, k | 0);
    const hnsw = new HnswIndex(this.docs.map((d) => d.id), this.docs.map((d) => [...d.vec]));
    const dense = hnsw.search([...this.embedder.embed(query)], retrieve)
      .map(([pos, dist]) => ({ pos, score: 1 - dist }))
      .filter((r) => r.score > 0);
    return this._fuseRRF(dense, this.bm25.rank(query), rrfK, k);
  }

  save() {
    if (this.path) {
      mkdirSync(dirname(this.path), { recursive: true });
      writeFileSync(this.path, JSON.stringify({
        version: 1,
        embedder: this.embedder.serialize(),
        docs: this.docs.map((d) => ({ ...d, vec: Array.from(d.vec, (x) => +x.toFixed(5)) })),
      }));
    }
    return this;
  }

  load() {
    if (this.path && existsSync(this.path)) {
      const data = JSON.parse(readFileSync(this.path, 'utf8'));
      this.embedder = TextEmbedder.load(data.embedder);
      this.docs = data.docs.map((d) => ({ ...d, vec: Float32Array.from(d.vec) }));
      this._fitted = true;
      this.bm25.fit(this.docs.map((d) => d.text));
    }
    return this;
  }
}
