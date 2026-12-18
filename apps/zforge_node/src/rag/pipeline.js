// ZFORGE 3D — Pipeline RAG (ZBRAIN/pipeline)
// Corpus de conhecimento nativo (knowledge/*.md) -> chunks -> store ->
// retriever -> context packer (o "prompt pack" que alimenta o LLM).

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, basename, extname } from 'node:path';
import { VectorStore } from './store.js';

/** Divide texto em chunks por parágrafo com sobreposição; captura o heading. */
export function chunkText(text, { size = 900, overlap = 150 } = {}) {
  const paras = String(text).split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const chunks = [];
  let buf = '', heading = '';
  const push = () => {
    if (buf.trim()) chunks.push({ text: buf.trim(), heading });
    buf = '';
  };
  for (const p of paras) {
    if (/^#{1,3}\s/.test(p)) heading = p.replace(/^#+\s*/, '').trim();
    // parágrafo maior que size: quebra por palavras (chunks não podem explodir)
    const pieces = [];
    if (p.length > size) {
      const words = p.split(' ');
      let cur = '';
      for (const w of words) {
        const cand = cur ? `${cur} ${w}` : w;
        if (cand.length > size && cur) { pieces.push(cur); cur = w; }
        else cur = cand;
      }
      if (cur) pieces.push(cur);
    } else pieces.push(p);
    for (const piece of pieces) {
      if ((buf + '\n\n' + piece).length > size && buf) {
        push();
        buf = buf.slice(-Math.min(overlap, buf.length)); // janela de sobreposição
      }
      buf = buf ? `${buf}\n\n${piece}` : piece;
    }
  }
  push();
  return chunks;
}

/** Indexa todos os .md/.txt de um diretório (recursivo). */
export function indexDirectory(dir, store) {
  let count = 0;
  const walk = (d) => {
    for (const entry of readdirSync(d)) {
      const full = join(d, entry);
      if (statSync(full).isDirectory()) { walk(full); continue; }
      const ext = extname(entry).toLowerCase();
      if (ext !== '.md' && ext !== '.txt' && ext !== '.json') continue;
      const text = readFileSync(full, 'utf8');
      const chunks = chunkText(text);
      const docs = chunks.map((c, i) => ({
        id: `${basename(entry)}#${i}`,
        text: c.text,
        meta: { source: basename(entry), heading: c.heading },
      }));
      count += docs.length;
      store.addDocs(docs);
    }
  };
  walk(dir);
  return count;
}

/** Garante que o corpus nativo está indexado (idempotente). */
export function ensureKnowledgeIndexed(store, knowledgeDir) {
  if (store.size > 0) return 0;
  return indexDirectory(knowledgeDir, store);
}

/**
 * Recupera contexto + empacota no formato consumido pelo LLM.
 * @returns {{ context: string, sources: [{id, score, source, heading}] }}
 */
export function retrieveContext(query, { store, k = 4 } = {}) {
  const hits = store.search(query, k);
  const sources = hits.map((h) => ({
    id: h.id, score: h.score, source: h.meta?.source, heading: h.meta?.heading,
  }));
  const context = hits.length
    ? [
        'CONTEXTO RECUPERADO (RAG ZFORGE):',
        ...hits.map((h, i) =>
          `[${i + 1}] ${h.meta?.source ?? '?'} ${h.meta?.heading ? '· ' + h.meta.heading : ''} (score ${h.score})\n${h.text}`),
      ].join('\n\n')
    : '(nenhum contexto relevante encontrado no corpus)';
  return { context, sources };
}
