// ZFORGE 3D — Testes: RAG (embedder, BM25, store denso+híbrido, pipeline, corpus nativo)
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tokenize, TextEmbedder, cosine } from '../src/rag/embed.js';
import { Bm25Index } from '../src/rag/bm25.js';
import { VectorStore, RRF_K } from '../src/rag/store.js';
import { chunkText, ensureKnowledgeIndexed, indexDirectory, retrieveContext } from '../src/rag/pipeline.js';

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

// ---------------------------------------------------------------------------
// Fase B — BM25 + busca híbrida (RRF k=60) + header contextual
// ---------------------------------------------------------------------------

test('BM25: ranqueia por termos exatos, determinístico', () => {
  const bm = new Bm25Index();
  bm.fit([
    'metallic roughness workflow do gltf',
    'fbm gera texturas procedurais tileáveis',
    'polos e T-junctions em retopologia',
  ]);
  const hits = bm.search('fbm texturas', 2);
  assert.equal(hits[0].id, 1, `top1 bm25: ${hits[0].id}`);
  assert.ok(hits[0].score > 0);
  // termo fora do corpus: score 0, não ranqueado
  assert.equal(bm.search('zebra inexistente', 3).length, 0);
  // ranking completo é determinístico
  const r1 = bm.rank('gltf metallic').map((r) => r.id);
  const r2 = bm.rank('gltf metallic').map((r) => r.id);
  assert.deepEqual(r1, r2);
});

test('searchHybrid: funde dense + lexical por RRF, doc presente nos dois sinais vence', () => {
  const s = new VectorStore();
  s.addDocs([
    { id: 'exato', text: 'convenção ORM: R=AO, G=roughness, B=metallic no glTF', meta: { source: 'orm.md' } },
    { id: 'vago', text: 'discussões vagas sobre cor, luz e material em geral', meta: { source: 'vago.md' } },
  ]);
  const hybrid = s.searchHybrid('ORM roughness gltf', 2);
  assert.equal(hybrid[0].id, 'exato', `top1 híbrido: ${JSON.stringify(hybrid[0])}`);
  // doc "exato" é top-1 nos DOIS rankings — RRF dele = 2/(k+1)
  const rrfTop = +(2 / (RRF_K + 1)).toFixed(6);
  assert.equal(hybrid[0].score, rrfTop, `score ${hybrid[0].score} ≠ ${rrfTop}`);
  assert.ok(hybrid[0].dense > 0);
  assert.ok(hybrid[0].lexical > 0);
  // nenhum outro resultado supera o vencedor de dupla evidência
  for (const h of hybrid.slice(1)) assert.ok(h.score < rrfTop, `${h.id} empatou/comprou o top1`);
  // doc sem NENHUMA evidência (dense=0 e lexical=0) não entra na fusão
  assert.ok(!hybrid.some((h) => h.id === 'vago'), 'doc sem evidência deveria ser filtrado');
  // store vazio: [] determinístico
  assert.deepEqual(new VectorStore().searchHybrid('qualquer', 3), []);
});

test('searchHybrid: determinístico e top-k honesto no corpus nativo', () => {
  const a = new VectorStore(join(TMP, 'h1.json'));
  const b = new VectorStore(join(TMP, 'h2.json'));
  ensureKnowledgeIndexed(a, KNOW);
  ensureKnowledgeIndexed(b, KNOW);
  const qa = a.searchHybrid('roughness musgo molhado', 5).map((h) => h.id);
  const qb = b.searchHybrid('roughness musgo molhado', 5).map((h) => h.id);
  assert.deepEqual(qa, qb);
  const q1 = a.searchHybrid('como funciona metallic e roughness no gltf convenção ORM', 2);
  assert.ok(q1[0].meta.source.includes('pbr'), `top1 híbrido: ${q1[0].meta.source}`);
});

test('pipeline: header contextual (doc › seção) entra no texto e no meta', () => {
  const doc = '# Guia de Ruído\n\n## FBM\n\nparágrafo sobre fbm tileável e oitavas.';
  const dir = join(TMP, 'mini-knowledge');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'mini.md'), doc);
  const s = new VectorStore();
  const n = indexDirectory(dir, s);
  assert.equal(n, 1);
  const d = s.docs[0];
  assert.equal(d.meta.docTitle, 'Guia de Ruído');
  assert.equal(d.meta.heading, 'FBM');
  assert.equal(d.meta.header, 'Guia de Ruído › FBM');
  assert.ok(d.text.startsWith('Guia de Ruído › FBM'), `texto sem header: ${d.text.slice(0, 40)}`);
  // busca híbrida bate no doc pelo termo do título também (efeito contextual)
  assert.equal(s.searchHybrid('guia de ruído', 1)[0].id, 'mini.md#0');
});

test('retrieveContext: modo híbrido reporta rrf/dense/lexical', async () => {
  const store = new VectorStore(join(TMP, 'ctx2.json'));
  ensureKnowledgeIndexed(store, KNOW);
  const { context, sources, mode } = retrieveContext('polos e T-junctions em retopologia', { store, k: 3 });
  assert.equal(mode, 'hybrid');
  assert.ok(context.startsWith('CONTEXTO RECUPERADO (RAG ZFORGE — modo hybrid)'));
  assert.equal(sources.length, 3);
  assert.ok(sources[0].score > 0);
  assert.ok(sources[0].header || sources[0].header === '');
  // modo denso continua disponível p/ comparação
  const dens = retrieveContext('polos e T-junctions em retopologia', { store, k: 3, mode: 'dense' });
  assert.equal(dens.mode, 'dense');
  assert.ok(dens.context.startsWith('CONTEXTO RECUPERADO (RAG ZFORGE — modo dense)'));
});

test.after(() => { try { rmSync(TMP, { recursive: true, force: true }); } catch {} });
