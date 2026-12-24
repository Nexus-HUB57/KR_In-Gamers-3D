// ZFORGE 3D — Índice lexical BM25 (ZBRAIN/bm25)
// Segunda signal do RAG híbrido (Fase B do estado da arte 2026, cf.
// docs/estado-da-arte-2026.md): BM25 (k1=1,2, b=0,75 — valores clássicos
// do Robertson/Sparck Jones) sobre o MESMO tokenizer do embedder
// (PT-BR/EN, sem diacríticos, bigramas). A fundição com o ranking denso
// é feita por RRF (k=60) no store.searchHybrid — o padrão validado pelo
// benchmark 2026 (arXiv 2604.01733: híbrido RRF + rerank domina denso
// puro e lexical puro em todos os métricos).
// Zero dependências; determinístico; refit completo em addDocs/load.

import { tokenize } from './embed.js';

/** Saturação de termo (k1) — padrão da literatura BM25. */
export const BM25_K1 = 1.2;
/** Normalização por comprimento (b) — padrão da literatura BM25. */
export const BM25_B = 0.75;

export class Bm25Index {
  constructor({ k1 = BM25_K1, b = BM25_B } = {}) {
    this.k1 = k1;
    this.b = b;
    this.docs = []; // [{ tf: Map(termo -> freq), len: tokens }]
    this.df = new Map(); // termo -> nº de documentos que o contêm
    this.avgLen = 0;
  }

  get size() { return this.docs.length; }

  /** Refit sobre todos os textos do corpus (determinístico). */
  fit(texts) {
    this.docs = [];
    this.df = new Map();
    for (const text of texts) {
      const tf = new Map();
      for (const t of tokenize(text)) tf.set(t, (tf.get(t) || 0) + 1);
      for (const t of tf.keys()) this.df.set(t, (this.df.get(t) || 0) + 1);
      let len = 0;
      for (const f of tf.values()) len += f;
      this.docs.push({ tf, len });
    }
    this.avgLen = this.docs.length
      ? this.docs.reduce((a, d) => a + d.len, 0) / this.docs.length
      : 0;
    return this;
  }

  /** Score BM25 bruto de um documento para a query (soma por termo). */
  _score(queryTf, doc) {
    if (!doc.len || !this.avgLen) return 0;
    const N = this.docs.length;
    let s = 0;
    for (const [t, qf] of queryTf) {
      const dft = this.df.get(t) || 0;
      if (!dft) continue;
      const f = doc.tf.get(t) || 0;
      if (!f) continue;
      // IDF saturado (forma clássica, sempre > 0 p/ termo presente no corpus)
      const idf = Math.log(1 + (N - dft + 0.5) / (dft + 0.5));
      const norm = (f * (this.k1 + 1)) /
        (f + this.k1 * (1 - this.b + (this.b * doc.len) / this.avgLen));
      s += idf * norm * qf;
    }
    return s;
  }

  /** Ranking COMPLETO do corpus ({ id posicional, score }), desc, desempate por id. */
  rank(query) {
    const qt = new Map();
    for (const t of tokenize(query)) qt.set(t, (qt.get(t) || 0) + 1);
    return this.docs
      .map((d, id) => ({ id, score: this._score(qt, d) }))
      .sort((a, b) => b.score - a.score || a.id - b.id);
  }

  /** Top-k com termos em comum (score > 0). */
  search(query, k = 4) {
    return this.rank(query).filter((r) => r.score > 0).slice(0, Math.max(1, k | 0));
  }
}
