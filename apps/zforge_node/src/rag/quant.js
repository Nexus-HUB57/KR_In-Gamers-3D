// ZFORGE 3D — Quantização int8 simétrica (W2), semântica sqlite-vec
// Prescrição `knowledge/rag-retrieval-optimization.md`: "quantização
// int8/binary corta o custo do store com perda desprezível" e "sqlite-vec
// (C puro, int8, roda embutido) é o caminho de crescimento on-device".
// Esta camada entrega o MESMO formato matemático do sqlite-vec (vetores
// quantizados com escala por vetor + produto interno acumulado em inteiro,
// cf. github.com/asg017/sqlite-vec) sem dependência externa; a troca de
// backend futura não altera a interface (plug point do VectorStore).
//
// O texto NÃO quantiza — o canal lexical (BM25) segue exato na camada W2.
// Zero dependências; determinístico (mesma entrada -> mesmos bytes).

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { TextEmbedder } from './embed.js';
import { Bm25Index } from './bm25.js';
import { RRF_K } from './store.js';

/** Versão do schema da camada quantizada. */
export const QUANT_SCHEMA_VERSION = 1;

/** Quantização int8 simétrica por vetor: q[i] = round(v[i]/scale),
 * scale = max|v|/127. Determinística. */
export function quantize(vec) {
  let maxAbs = 0;
  for (const x of vec) maxAbs = Math.max(maxAbs, Math.abs(x));
  const scale = Math.max(maxAbs / 127, 1e-12);
  const q = new Int8Array(vec.length);
  for (let i = 0; i < vec.length; i++) {
    q[i] = Math.max(-127, Math.min(127, Math.round(vec[i] / scale)));
  }
  return { scale, q };
}

/** Reconstrução f32 (exata em relação aos bytes int8). */
export function dequantize(qv) {
  return Array.from(qv.q, (x) => x * qv.scale);
}

/** Cosseno no espaço int8: produto interno acumulado em inteiro sobre os
 * BYTES quantizados — determinístico e independente da escala individual
 * dos vetores. */
export function cosineInt8(a, b) {
  let dot = 0, na = 0, nb = 0;
  const n = Math.min(a.q.length, b.q.length);
  for (let i = 0; i < n; i++) {
    const x = a.q[i], y = b.q[i];
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  if (!na || !nb) return 0;
  return Math.max(-1, Math.min(1, dot / (Math.sqrt(na) * Math.sqrt(nb))));
}

/** Índice RAG na camada W2 (int8): metadados intactos, vetores {scale, q},
 * canal lexical BM25 exato, fusão RRF idêntica ao VectorStore f32.
 * Serialização JSON determinística, mesmo padrão Git-friendly do f32. */
export class QuantizedStore {
  constructor(path = null) {
    this.path = path;
    this.dim = 0;
    this.embedder = null; // embedder original (f32) p/ embed da query
    this.docs = []; // { id, text, meta, q: {scale, q: Int8Array} }
    this.bm25 = new Bm25Index();
    this._fitted = false;
  }

  get size() { return this.docs.length; }

  /** Converte um VectorStore f32 para a camada int8 (W2): metadados
   * preservados; cada vetor vira {scale, q}. */
  static fromVectorStore(store, path = null) {
    const qs = new QuantizedStore(path);
    qs.embedder = store.embedder;
    qs.dim = store.embedder.dims;
    qs.docs = store.docs.map((d) => ({
      id: d.id, text: d.text, meta: d.meta ?? {}, q: quantize([...d.vec]),
    }));
    qs.bm25.fit(qs.docs.map((d) => d.text));
    qs._fitted = true;
    return qs;
  }

  _queryVec(query) {
    return quantize([...this.embedder.embed(query)]);
  }

  /** Busca denso int8 (varredura exata sobre os bytes — recall 100%). */
  search(query, k = 4) {
    if (!this.size) return [];
    const q = this._queryVec(query);
    return this.docs
      .map((d) => ({ id: d.id, score: +cosineInt8(q, d.q).toFixed(4), meta: d.meta, text: d.text }))
      .sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .slice(0, Math.max(1, k | 0));
  }

  /** Busca HÍBRIDA na camada W2: canal denso via cosseno int8 + canal
   * lexical BM25 exato, fundidos por RRF — mesma fórmula e filtros de
   * evidência zero do `VectorStore.searchHybrid`. */
  searchHybrid(query, k = 4, { rrfK = RRF_K } = {}) {
    if (!this.size) return [];
    const q = this._queryVec(query);
    const dense = this.docs
      .map((d, pos) => ({ pos, score: cosineInt8(q, d.q) }))
      .sort((a, b) => b.score - a.score || a.pos - b.pos);
    const lexical = this.bm25.rank(query);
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

  save() {
    if (this.path) {
      mkdirSync(dirname(this.path), { recursive: true });
      writeFileSync(this.path, JSON.stringify({
        version: QUANT_SCHEMA_VERSION,
        dim: this.dim,
        embedder: this.embedder?.serialize() ?? null,
        docs: this.docs.map((d) => ({
          id: d.id, text: d.text, meta: d.meta,
          scale: d.q.scale, q: Array.from(d.q.q),
        })),
      }));
    }
    return this;
  }

  load() {
    if (this.path && existsSync(this.path)) {
      const data = JSON.parse(readFileSync(this.path, 'utf8'));
      this.dim = data.dim;
      this.embedder = data.embedder ? TextEmbedder.load(data.embedder) : null;
      this.docs = data.docs.map((d) => ({
        id: d.id, text: d.text, meta: d.meta,
        q: { scale: d.scale, q: Int8Array.from(d.q) },
      }));
      this.bm25.fit(this.docs.map((d) => d.text));
      this._fitted = true;
    }
    return this;
  }
}

// ---------------------------------------------------------------------------
// Próxima onda — Matryoshka/MRL (dimensões truncáveis)
// ---------------------------------------------------------------------------

/**
 * Truncamento MRL (Matryoshka Representation Learning — cf.
 * estado-da-arte §4 e knowledge/rag-retrieval-optimization.md): recorta o
 * vetor para as primeiras `dims` dimensões e RENORMALIZA (o embedding
 * Matryoshka mantém qualidade nas dimensões iniciais — 3072 → 1024/256
 * no padrão da indústria; emulação client-side vale para QUALQUER vetor
 * denso, inclusive o nativo). Determinístico, zero dependência.
 * @param {number[]|Float32Array} vec vetor denso
 * @param {number} dims dimensão alvo (1 ≤ dims ≤ vec.length)
 * @returns {number[]} vetor truncado e renormalizado (norma L2 = 1)
 */
export function truncateMRL(vec, dims) {
  if (!Number.isInteger(dims) || dims < 1 || dims > vec.length) {
    throw new RangeError(`dims precisa ser inteiro em [1, ${vec.length}]`);
  }
  const out = new Array(dims);
  let norm = 0;
  for (let i = 0; i < dims; i++) { out[i] = vec[i]; norm += vec[i] * vec[i]; }
  norm = Math.sqrt(norm);
  if (norm === 0) return out; // vetor zero: devolve como está (contrato do nativo)
  for (let i = 0; i < dims; i++) out[i] = out[i] / norm;
  return out;
}
