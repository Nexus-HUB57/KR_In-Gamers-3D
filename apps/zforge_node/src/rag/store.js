// ZFORGE 3D — Vector store JSON (ZBRAIN/store)
// Persistência simples e auditável: um arquivo, sem servidor, sem dependências.
// W2 troca o backend por sqlite/pgvector sem alterar a interface.

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { TextEmbedder, cosine } from './embed.js';

export class VectorStore {
  constructor(path) {
    this.path = path;
    this.docs = []; // { id, text, meta, vec: number[] }
    this.embedder = new TextEmbedder();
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
    return this.docs.length;
  }

  /** Busca por similaridade de cosseno. @returns [{id, score, meta, text}] */
  search(query, k = 4) {
    if (this.size === 0) return [];
    const q = this.embedder.embed(query);
    return this.docs
      .map((d) => ({ id: d.id, score: +cosine(q, d.vec).toFixed(4), meta: d.meta, text: d.text }))
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.max(1, k | 0));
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
    }
    return this;
  }
}
