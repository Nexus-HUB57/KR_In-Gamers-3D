// ZFORGE 3D — Pipeline RAG (ZBRAIN/pipeline)
// Corpus de conhecimento nativo (knowledge/*.md) -> chunks -> store ->
// retriever -> context packer (o "prompt pack" que alimenta o LLM).
//
// Fase B (estado da arte 2026): cada chunk ganha HEADER CONTEXTUAL
// (doc › seção) prefixado ao texto indexado — a versão determinística do
// contextual retrieval (Anthropic: contexto por chunk reduz falhas de
// recall@20 em 35%; com BM25 híbrido, −49%). O retriever padrão passou a
// ser híbrido (dense + BM25 fundidos por RRF) via store.searchHybrid.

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

/** Indexa todos os .md/.txt de um diretório (recursivo), com header contextual
 * por chunk: `doc › seção` prefixado ao texto e espelhado no meta (a versão
 * determinística do contextual retrieval — nada de LLM na camada nativa). */
export function indexDirectory(dir, store) {
  let count = 0;
  const walk = (d) => {
    for (const entry of readdirSync(d)) {
      const full = join(d, entry);
      if (statSync(full).isDirectory()) { walk(full); continue; }
      const ext = extname(entry).toLowerCase();
      if (ext !== '.md' && ext !== '.txt' && ext !== '.json') continue;
      const text = readFileSync(full, 'utf8');
      const docTitle = (text.match(/^#\s+(.+)$/m)?.[1] ?? '').trim();
      const chunks = chunkText(text);
      const docs = chunks.map((c, i) => {
        const header = [docTitle, c.heading].filter(Boolean).join(' › ');
        return {
          id: `${basename(entry)}#${i}`,
          text: header ? `${header}\n\n${c.text}` : c.text,
          meta: { source: basename(entry), heading: c.heading, docTitle, header },
        };
      });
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
 * mode: 'hybrid' (default — dense + BM25 via RRF) | 'dense' (cosseno puro).
 * @returns {{ context: string, sources: [{id, score, dense, lexical, source, heading, header}] }}
 */
export function retrieveContext(query, { store, k = 4, mode = 'hybrid' } = {}) {
  const hits = mode === 'dense'
    ? store.search(query, k).map((h) => ({ ...h, lexical: 0 }))
    : store.searchHybrid(query, k);
  const sources = hits.map((h) => ({
    id: h.id, score: h.score, dense: h.dense, lexical: h.lexical,
    source: h.meta?.source, heading: h.meta?.heading, header: h.meta?.header,
  }));
  const context = hits.length
    ? [
        `CONTEXTO RECUPERADO (RAG ZFORGE — modo ${mode}):`,
        ...hits.map((h, i) =>
          `[${i + 1}] ${h.meta?.source ?? '?'} ${h.meta?.heading ? '· ' + h.meta.heading : ''} (rrf ${h.score}${mode === 'hybrid' ? ` · dense ${h.dense} · bm25 ${h.lexical}` : ''})\n${h.text}`),
      ].join('\n\n')
    : '(nenhum contexto relevante encontrado no corpus)';
  return { context, sources, mode };
}

/**
 * Recupera contexto com RERANK cross-encoder (W1 — opt-in, async):
 * recupera amplo (top-50 híbrido denso+lexical) e rerankeia para top-k com
 * um `HttpReranker` (bge-reranker-v2-m3 via API /rerank do TEI) ou
 * `NoopReranker`. O score principal passa a ser o do cross-encoder
 * (−67% de falhas de recall@20 — contextual retrieval, Anthropic).
 * @returns {{ context: string, sources: [{id, score, rerank, dense, lexical, source, heading, header}], mode: 'rerank' }}
 */
export async function retrieveContextRerank(query, { store, k = 4, reranker, retrieveK } = {}) {
  const hits = await store.searchRerank(query, k, reranker, { retrieveK });
  const sources = hits.map((h) => ({
    id: h.id, score: h.score, rerank: h.rerank, dense: h.dense, lexical: h.lexical,
    source: h.meta?.source, heading: h.meta?.heading, header: h.meta?.header,
  }));
  const model = reranker?.model ?? 'rerank';
  const context = hits.length
    ? [
        `CONTEXTO RECUPERADO (RAG ZFORGE — modo rerank · ${model}):`,
        ...hits.map((h, i) =>
          `[${i + 1}] ${h.meta?.source ?? '?'} ${h.meta?.heading ? '· ' + h.meta.heading : ''} (rerank ${h.score} · dense ${h.dense} · bm25 ${h.lexical})\n${h.text}`),
      ].join('\n\n')
    : '(nenhum contexto relevante encontrado no corpus)';
  return { context, sources, mode: 'rerank' };
}
