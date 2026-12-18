// ZFORGE 3D — Embedder de texto nativo (ZBRAIN/embed)
// TF-IDF sobre n-grams (1-2) com hashing determinístico (FNV-1a) —
// sem modelo externo, sem API, sem download. Ajuste fino W2: adapter
// opcional p/ embeddings neurais (z-ai SDK) mantendo a MESMA interface.

const STOPWORDS = new Set([
  'a', 'o', 'e', 'de', 'da', 'do', 'das', 'dos', 'em', 'no', 'na', 'nos', 'nas',
  'um', 'uma', 'para', 'por', 'com', 'que', 'se', 'ao', 'aos', 'as', 'os',
  'the', 'of', 'and', 'or', 'to', 'in', 'on', 'a', 'an', 'is', 'are', 'for',
  'this', 'that', 'with', 'as', 'by', 'at', 'from', 'it', 'be', 'was',
]);

/** Tokenização com remoção de diacríticos (PT -> ASCII-ish) p/ recall. */
export function tokenize(text) {
  const norm = String(text)
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
  const raw = norm.split(/[^\p{L}\p{N}]+/u).filter((t) => t.length > 1);
  const toks = raw.filter((t) => !STOPWORDS.has(t));
  // n-grams: unigramas + bigramas
  const out = [...toks];
  for (let i = 0; i < toks.length - 1; i++) out.push(`${toks[i]}_${toks[i + 1]}`);
  return out;
}

function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export class TextEmbedder {
  constructor({ dims = 384 } = {}) {
    this.dims = dims | 0;
    this.idf = new Map(); // termo -> idf
  }

  /** Ajusta IDF sobre o corpus (documentos completos, pré-chunking ok). */
  fit(docs) {
    const df = new Map();
    const N = docs.length || 1;
    for (const doc of docs) {
      const terms = new Set(tokenize(doc));
      for (const t of terms) df.set(t, (df.get(t) || 0) + 1);
    }
    for (const [t, d] of df) this.idf.set(t, Math.log(1 + N / (1 + d)));
    return this;
  }

  /** Vetor TF-IDF normalizado (Float32Array). Determinístico. */
  embed(text) {
    const v = new Float32Array(this.dims);
    const counts = new Map();
    for (const t of tokenize(text)) counts.set(t, (counts.get(t) || 0) + 1);
    for (const [t, c] of counts) {
      const idf = this.idf.get(t) ?? Math.log(1 + 1); // termo fora do corpus
      const w = (1 + Math.log(c)) * idf;
      const h = fnv1a(t);
      v[h % this.dims] += w;
    }
    let norm = 0;
    for (let i = 0; i < this.dims; i++) norm += v[i] * v[i];
    norm = Math.sqrt(norm);
    if (norm > 0) for (let i = 0; i < this.dims; i++) v[i] /= norm;
    return v;
  }

  serialize() {
    return { dims: this.dims, idf: [...this.idf.entries()] };
  }

  static load(data) {
    const e = new TextEmbedder({ dims: data.dims });
    e.idf = new Map(data.idf);
    return e;
  }
}

/** Similaridade de cosseno entre vetores normalizados (= produto escalar). */
export function cosine(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}
