// ZFORGE 3D — Testes: RAG (embedder, store, pipeline, corpus nativo)
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tokenize, TextEmbedder, cosine } from '../src/rag/embed.js';
import { VectorStore } from '../src/rag/store.js';
import { chunkText, ensureKnowledgeIndexed, retrieveContext } from '../src/rag/pipeline.js';

const TMP = mkdtempSync(join(tmpdir(), 'zforge-rag-'));
const KNOW = new URL('../knowledge/', import.meta.url).pathname;

test('tokenize: minúsculas, sem diacríticos, bigramas', () => {
  const t = tokenize('Emissão de Cânfora Verde!');
  assert.ok(t.includes('emissao'));
  assert.ok(t.includes('canfora'));
  assert.ok(t.includes('verde'));
  assert.ok(t.some((x) => x.includes('_')));
  assert.ok(!t.includes('de')); // stopword
});

test('TextEmbedder: determinístico, normalizado', () => {
  const e = new TextEmbedder({ dims: 64 });
  e.fit(['metallic roughness workflow pbr gltf', 'ruído procedural fbm texturas']);
  const a = e.embed('roughness do gltf');
  const b = e.embed('roughness do gltf');
  assert.deepEqual([...a], [...b]);
  const norm = Math.hypot(...a);
  assert.ok(Math.abs(norm - 1) < 1e-5, `norma ${norm}`);
  assert.ok(cosine(e.embed('pbr metallic'), e.embed('metallic pbr workflow')) > 0.3);
  assert.ok(cosine(e.embed('pbr metallic'), e.embed('cachorro voa')) < 0.5);
});

test('VectorStore: add/search/save/load consistentes', () => {
  const s = new VectorStore(join(TMP, 'store.json'));
  s.addDocs([
    { id: 'd1', text: 'metallic roughness é o workflow do glTF', meta: { source: 'a.md' } },
    { id: 'd2', text: 'fbm gera texturas procedurais', meta: { source: 'b.md' } },
  ]);
  assert.equal(s.size, 2);
  const hits = s.search('workflow metallic gltf', 1);
  assert.equal(hits[0].id, 'd1');
  assert.ok(hits[0].score > 0.1);
  s.save();
  const s2 = new VectorStore(join(TMP, 'store.json')).load();
  assert.equal(s2.size, 2);
  assert.deepEqual(s2.search('fbm texturas', 1)[0].id, 'd2');
});

test('chunkText: respeita tamanho e captura heading', () => {
  const text = `# Título\n\n${'parágrafo um. '.repeat(40)}\n\n## Sub\n\n${'parágrafo dois. '.repeat(40)}`;
  const chunks = chunkText(text, { size: 400, overlap: 80 });
  assert.ok(chunks.length >= 2);
  assert.ok(chunks.some((c) => c.heading === 'Sub'));
  assert.ok(chunks.every((c) => c.text.length < 600));
});

test('corpus nativo: indexação idempotente e queries acertam o documento', () => {
  const store = new VectorStore(join(TMP, 'corpus.json'));
  const n = ensureKnowledgeIndexed(store, KNOW);
  assert.ok(n >= 20, `poucos chunks: ${n}`);
  assert.equal(ensureKnowledgeIndexed(store, KNOW), 0, 're-indexar deveria ser no-op');

  const q1 = store.search('como funciona metallic e roughness no gltf convenção ORM', 2);
  assert.ok(q1[0].meta.source.includes('pbr'), `top1: ${q1[0].meta.source}`);

  const q2 = store.search('ruído fbm tileável para texturas', 2);
  assert.ok(q2[0].meta.source.includes('procedural-noise'), `top1: ${q2[0].meta.source}`);

  const q3 = store.search('easing k³ mordida snaptrap hinge pivô', 2);
  assert.ok(q3[0].meta.source.includes('articulation'), `top1: ${q3[0].meta.source}`);

  const q4 = store.search('accessor POSITION min max GLB validação', 2);
  assert.ok(q4[0].meta.source.includes('gltf'), `top1: ${q4[0].meta.source}`);
});

test('retrieveContext: empacota contexto com fontes', () => {
  const store = new VectorStore(join(TMP, 'ctx.json'));
  ensureKnowledgeIndexed(store, KNOW);
  const { context, sources } = retrieveContext('polos e T-junctions em retopologia', { store, k: 3 });
  assert.ok(context.startsWith('CONTEXTO RECUPERADO'));
  assert.equal(sources.length, 3);
  assert.ok(sources[0].score >= 0);
  assert.ok(sources.every((s) => s.source));
});

test('RAG determinístico: dois stores independentes, mesmo top-1', () => {
  const a = new VectorStore(join(TMP, 'd1.json'));
  const b = new VectorStore(join(TMP, 'd2.json'));
  ensureKnowledgeIndexed(a, KNOW);
  ensureKnowledgeIndexed(b, KNOW);
  const qa = a.search('roughness musgo molhado', 3).map((h) => h.id);
  const qb = b.search('roughness musgo molhado', 3).map((h) => h.id);
  assert.deepEqual(qa, qb);
});

test.after(() => { try { rmSync(TMP, { recursive: true, force: true }); } catch {} });
