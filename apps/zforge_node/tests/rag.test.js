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

// ---------------------------------------------------------------------------
// W1 — rerank cross-encoder (Provider HTTP / TEI, plug point RerankProvider)
// ---------------------------------------------------------------------------

import { NoopReranker, HttpReranker, validateAndSortRerank, RERANK_MODEL, RERANK_RETRIEVE_K } from '../src/rag/rerank.js';
import { quantize, dequantize, cosineInt8, QuantizedStore, QUANT_SCHEMA_VERSION } from '../src/rag/quant.js';
import { SearchMode, HnswIndex, HNSW_MIN_VECTORS, HNSW_M, HNSW_EF_CONSTRUCT } from '../src/rag/ann.js';
import { retrieveContextRerank } from '../src/rag/pipeline.js';

/** Reranker scriptado: prefere candidatos que contêm a agulha (score 1). */
class NeedleReranker {
  constructor(needle) { this.needle = needle; }
  get model() { return 'needle-test'; }
  async rerank(_query, texts) {
    return texts.map((t, i) => ({ index: i, score: t.includes(this.needle) ? 1 : 0 }));
  }
}

test('rerank: contrato de permutação completa + ordem estável', () => {
  assert.throws(() => validateAndSortRerank([{ index: 0, score: 1 }, { index: 1, score: 0.5 }], 3), /2 scores para 3/);
  assert.throws(() => validateAndSortRerank([{ index: 0, score: 1 }, { index: 0, score: 0.5 }], 2), /duplicado/);
  assert.throws(() => validateAndSortRerank([{ index: 5, score: 1 }], 1), /inválido/);
  const ok = validateAndSortRerank([{ index: 1, score: 0.9 }, { index: 0, score: 0.9 }], 2);
  assert.deepEqual(ok.map((r) => r.index), [0, 1], 'empate de score: índice ascendente');
});

test('NoopReranker: preserva a ordem de entrada (pipeline auditável)', async () => {
  const r = await new NoopReranker().rerank('q', ['a', 'b', 'c']);
  assert.deepEqual(r.map((x) => x.index), [0, 1, 2]);
  assert.ok(r[0].score > r[1].score && r[1].score > r[2].score);
});

test('HttpReranker: só http://, endpoint /rerank normalizado, modelo padrão', () => {
  assert.throws(() => new HttpReranker({ url: 'https://tei.local' }), /http:\/\//, 'https deve falhar explícito');
  assert.equal(new HttpReranker({ url: 'http://127.0.0.1:8080/' }).endpoint, 'http://127.0.0.1:8080/rerank');
  assert.equal(new HttpReranker({ url: 'http://127.0.0.1:8080/rerank' }).endpoint, 'http://127.0.0.1:8080/rerank');
  assert.equal(RERANK_MODEL, 'bge-reranker-v2-m3');
  assert.equal(RERANK_RETRIEVE_K, 50);
});

test('store.searchRerank: cross-encoder reordena os candidatos (score principal = rerank)', async () => {
  const s = new VectorStore();
  s.addDocs([
    { id: 'orm', text: 'convenção ORM: R=AO, G=roughness, B=metallic no glTF', meta: { source: 'orm.md' } },
    { id: 'notas', text: 'notas de reconciliação da reunião sobre o glTF', meta: { source: 'notas.md' } },
  ]);
  const broad = s.searchHybrid('convenção ORM roughness gltf', 5);
  assert.equal(broad[0].id, 'orm', 'sanity: híbrido vence o doc técnico');
  const hits = await s.searchRerank('convenção ORM roughness gltf', 2, new NeedleReranker('reconciliação'));
  assert.equal(hits[0].id, 'notas', `cross-encoder promove notas: ${hits.map((h) => h.id)}`);
  assert.equal(hits[0].rerank, 1);
  assert.equal(hits[0].score, 1);
  assert.ok(hits[0].dense > 0 && hits[0].lexical > 0, 'dense/lexical preservados p/ auditoria');
  // sem reranker: erro explícito (nada de rerank silencioso)
  await assert.rejects(() => s.searchRerank('q', 2), /reranker obrigatório/);
  // store vazio: []
  assert.deepEqual(await new VectorStore().searchRerank('q', 2, new NeedleReranker('x')), []);
});

test('retrieveContextRerank: modo rerank empacota contexto com score do cross-encoder', async () => {
  const store = new VectorStore(join(TMP, 'ctx3.json'));
  ensureKnowledgeIndexed(store, KNOW);
  const { context, sources, mode } = await retrieveContextRerank(
    'polos e T-junctions em retopologia',
    { store, k: 3, reranker: new NoopReranker() },
  );
  assert.equal(mode, 'rerank');
  assert.ok(context.includes('modo rerank'));
  assert.equal(sources.length, 3);
  assert.ok(sources.every((x) => typeof x.rerank === 'number'));
});

// ---------------------------------------------------------------------------
// W2 — quantização int8 (semântica sqlite-vec)
// ---------------------------------------------------------------------------

test('quant.js (W2): int8 simétrico — round-trip, paridade de ranking e store', () => {
  const v = [0.5, -0.25, 0.125, -1.0, 0.0, 0.75];
  const qv = quantize(v);
  assert.equal(qv.q.length, v.length);
  const rec = dequantize(qv);
  v.forEach((a, i) => assert.ok(Math.abs(a - rec[i]) <= qv.scale / 2 + 1e-6, `${a} vs ${rec[i]}`));
  // paridade de ranking: cosseno int8 preserva a ordem do f32
  const qa = quantize([0.9, 0.1, 0.0, 0.0]);
  const qb = quantize([0.8, 0.2, 0.1, 0.0]);
  const qc = quantize([-0.5, 0.0, 0.5, 0.9]);
  assert.ok(cosineInt8(qa, qb) > cosineInt8(qa, qc));
  assert.ok(cosineInt8(qa, qb) > 0);
  assert.ok(cosineInt8(qa, qc) < 0.5);
  // determinístico: mesma entrada -> mesmos bytes
  assert.deepEqual([...quantize(v).q], [...qv.q]);
});

test('QuantizedStore (W2): top-1 paridade com o f32 + híbrido int8 + round-trip', () => {
  const src = new VectorStore(join(TMP, 'q-src.json'));
  ensureKnowledgeIndexed(src, KNOW);
  const qs = QuantizedStore.fromVectorStore(src, join(TMP, 'q-store.json'));
  assert.equal(QUANT_SCHEMA_VERSION, 1);
  assert.equal(qs.size, src.size);
  const q1 = 'como funciona metallic e roughness no gltf convenção ORM';
  assert.equal(src.search(q1, 1)[0].id, qs.search(q1, 1)[0].id, 'paridade do top-1 denso');
  const hyb = qs.searchHybrid(q1, 2);
  assert.ok(hyb.length > 0);
  assert.ok(hyb[0].meta.source.includes('pbr'), `top-1 híbrido int8: ${hyb[0].meta.source}`);
  assert.ok(hyb[0].dense > 0);
  // round-trip de bytes: save/load/save -> mesmo ranking
  qs.save();
  const qs2 = new QuantizedStore(qs.path).load();
  assert.equal(qs2.size, qs.size);
  assert.deepEqual(
    qs2.searchHybrid('ruído fbm tileável', 3).map((h) => h.id),
    qs.searchHybrid('ruído fbm tileável', 3).map((h) => h.id),
  );
});

// ---------------------------------------------------------------------------
// Fase 3 — gate de escala (HNSW só >~50k) + HNSW determinístico
// ---------------------------------------------------------------------------

test('ann.js (Fase 3): gate de escala — HNSW só acima de ~50k vetores', () => {
  assert.equal(SearchMode.forScale(0), 'bruteforce');
  assert.equal(SearchMode.forScale(999), 'bruteforce');
  assert.equal(SearchMode.forScale(HNSW_MIN_VECTORS - 1), 'bruteforce');
  assert.equal(SearchMode.forScale(HNSW_MIN_VECTORS), 'hnsw');
  assert.equal(SearchMode.forScale(150_000), 'hnsw');
  assert.equal(HNSW_MIN_VECTORS, 50_000);
  assert.equal(HNSW_M, 16);
  assert.equal(HNSW_EF_CONSTRUCT, 100);
});

test('ann.js: HNSW determinístico e recupera vizinho exato', () => {
  const n = 256, dim = 8;
  const ids = [], vecs = [];
  for (let i = 0; i < n; i++) {
    ids.push(`v${i}`);
    vecs.push(Array.from({ length: dim }, (_, j) => {
      let s = (BigInt(i) << 32n) ^ BigInt(j);
      s = (s * 0x9e3779b97f4a7c15n) & 0xffffffffffffffffn;
      s ^= s >> 29n;
      const x = Number((s >> 11n) & ((1n << 20n) - 1n)) / (1 << 20);
      return (x - 0.5) * 2;
    }));
  }
  const a = new HnswIndex(ids, vecs);
  const b = new HnswIndex(ids, vecs);
  assert.equal(a.size, n);
  assert.equal(a.adjacencySnapshot(), b.adjacencySnapshot(), 'mesma entrada -> mesmo grafo byte-a-byte');
  const hits = a.search(vecs[100], 5);
  assert.equal(hits[0][0], 100, `self-retrieval: ${JSON.stringify(hits[0])}`);
  assert.ok(hits[0][1] < 1e-6, `distância do próprio nó ~0 (${hits[0][1]})`);
  assert.ok(hits.every((h, i) => i === 0 || hits[i - 1][1] <= h[1]), 'distâncias ascendentes');
});

test('store.searchHybridScaled: abaixo de 50k devolve exatamente o híbrido exato', () => {
  const s = new VectorStore(join(TMP, 'scaled.json'));
  ensureKnowledgeIndexed(s, KNOW);
  assert.equal(SearchMode.forScale(s.size), 'bruteforce');
  const a = s.searchHybrid('roughness musgo molhado', 5);
  const b = s.searchHybridScaled('roughness musgo molhado', 5);
  assert.deepEqual(a, b, 'gate abaixo de 50k: scaled == exato (recall 100%)');
});

// ---------------------------------------------------------------------------
// Próxima onda — CRAG gate, MRL truncate, prefixo de tarefa assimétrico
// ---------------------------------------------------------------------------
import { needsRetrieval, SPEC_VOCABULARY, applyTaskPrefix, TASK_PREFIXES } from '../src/rag/pipeline.js';
import { truncateMRL } from '../src/rag/quant.js';
// NoopReranker já importado no bloco W1 (rerank) acima

test('CRAG gate: pergunta de vocabulário da spec NÃO precisa de retrieval', () => {
  assert.equal(needsRetrieval('roughness metallic basecolor'), false, 'todos os termos são vocabulário da spec');
  assert.equal(needsRetrieval('assetspec shape box twist'), false, '100% vocabulário da spec');
  // pergunta fora do vocabulário → retrieval necessário
  assert.equal(needsRetrieval('como otimizar ACMR no vertex cache'), true);
  // sem termos significativos → deixa o retriever decidir (true)
  assert.equal(needsRetrieval('e a?'), true);
  // vocabulário custom (injeção p/ outros domínios)
  assert.equal(needsRetrieval('foo bar baz', { specTerms: ['foo', 'bar', 'baz'] }), false);
});

test('CRAG corrective: sinal fraco (nenhum rank-1) marca fallback auditável', () => {
  const store = new VectorStore('mem:crag');
  store.addDocs([
    { id: 'd1', text: 'roughness metallic basecolor do preset gold' },
    { id: 'd2', text: 'orm occlusion roughness metallic convenção glTF' },
  ]);
  const r = retrieveContext('roughness metallic', { store, k: 2 });
  assert.ok(r.sources.length > 0);
  assert.equal(typeof r.corrective, 'undefined', 'sinal forte (rank-1 em canal) → sem corrective');
  // pergunta sem relação nenhuma com o corpus → corrective auditável
  const r2 = retrieveContext('zigota quanticada zafazfaz', { store, k: 2 });
  if (r2.sources.length === 0 || r2.sources[0].score < 0.0164) {
    assert.ok(r2.corrective?.triggered, 'fallback CRAG marcado');
    assert.ok(r2.corrective.reason);
  }
});

test('truncateMRL: prefixo renormalizado, norma 1, prefixo de qualidade preservado', () => {
  const v = [0.3, 0.4, 0, 0, 0.8, 0, 0, 0];
  const t = truncateMRL(v, 2);
  assert.equal(t.length, 2);
  const n = Math.hypot(...t);
  assert.ok(Math.abs(n - 1) < 1e-12, `norma L2 = 1 (got ${n})`);
  // direção preservada: proporcional ao prefixo original
  assert.ok(Math.abs(t[0] / t[1] - 0.3 / 0.4) < 1e-12);
  // vetor zero tratado sem NaN
  const z = truncateMRL([0, 0, 0, 0], 2);
  assert.deepEqual(z, [0, 0]);
  // dims inválidas
  assert.throws(() => truncateMRL(v, 0), /dims/);
  assert.throws(() => truncateMRL(v, 99), /dims/);
});

test('prefixo de tarefa assimétrico: query ≠ passage por família (plug point BGE/jina)', () => {
  assert.equal(applyTaskPrefix('orm map', 'query', 'bge'), 'orm map', 'BGE query sem prefixo');
  assert.ok(applyTaskPrefix('orm map', 'passage', 'bge').startsWith('Represent this sentence'));
  assert.ok(applyTaskPrefix('orm map', 'query', 'jina').startsWith('Query: '));
  assert.ok(applyTaskPrefix('orm map', 'passage', 'jina').startsWith('Passage: '));
  assert.throws(() => applyTaskPrefix('x', 'juju', 'bge'), /desconhecidos/);
  assert.throws(() => applyTaskPrefix('x', 'query', 'openai'), /desconhecidos/);
  assert.ok(TASK_PREFIXES.bge.passage.length > 0);
});

test('retrieveContextRerank: corrective no canal rerank (NoopReranker com corpus vazio)', async () => {
  const empty = new VectorStore('mem:crag-rerank');
  const r = await retrieveContextRerank('qualquer coisa', { store: empty, k: 2, reranker: new NoopReranker() });
  assert.equal(r.sources.length, 0);
  assert.ok(r.corrective?.triggered, 'corpus vazio → fallback corretivo');
  assert.ok(r.mode, 'rerank');
});
