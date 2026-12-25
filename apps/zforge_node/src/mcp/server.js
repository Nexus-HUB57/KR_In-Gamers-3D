// ZFORGE 3D — Servidor MCP (ZMCP/server)
// Model Context Protocol sobre stdio (JSON-RPC 2.0, newline-delimited).
// 10 ferramentas: validate, spec_compile, gltf_inspect, material_presets,
// texture_bake, rag_query, rag_index, primitives_catalog, validate_gltf,
// optimize_gltf (Fase C — QA nativa de GLB + fetch reorder da próxima onda).
// Recursos: schema, presets, knowledge. Prompts: asset-authoring.
// Convenção MCP (2025-11-25+): erro de validação de input é Tool Execution
// Error — o modelo se auto-corrige; nomes de tools em [A-Za-z0-9_-].
// ONDA 2026 (spec STATELESS 2026-07-28, cf. docs/estado-da-arte-2026.md §6):
// - `server/discover` — descoberta em UMA viagem (sem sessão/estado);
// - negociação de protocolVersion (2024-11-05 → 2026-07-28);
// - listas com ttlMs + cacheScope (clientes podem cachear por versão);
// - MRTR: elicitação via `input_required` no RESULTADO da tool (server-
//   initiated requests removidos) — continuação STATELESS por `$input`
//   no novo call (a própria requisição carrega o estado, zero sessão).

import { validateSpec, specSchemaText, SHAPES } from '../spec/schema.js';
import { compileSpecToGLB } from '../spec/compiler.js';
import { inspectGLB } from '../import/gltf.js';
import { validateGLB } from '../import/validate.js';
import { optimizeVertexFetchGLB } from '../export/optimize.js';
import { listPresets } from '../materials/pbr.js';
import { bakePNGs } from '../texture/baker.js';
import { VectorStore } from '../rag/store.js';
import { indexDirectory, retrieveContext, retrieveContextRerank, ensureKnowledgeIndexed } from '../rag/pipeline.js';
import { HttpReranker } from '../rag/rerank.js';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const KNOWLEDGE_DIR = resolve(__dirname, '../../knowledge');
const VERSION = '0.1.0';

/** Protocolo vigente (STATELESS 2026-07-28) e versões negociáveis. */
export const PROTOCOL_LATEST = '2026-07-28';
export const PROTOCOL_SUPPORTED = ['2026-07-28', '2025-11-25', '2024-11-05'];

/** Cache de listas (spec 2026-07-28: ttlMs/cacheScope em vez de sessão). */
export const LIST_CACHE = { ttlMs: 300000, cacheScope: `zforge3d@${VERSION}` };

/** MRTR — elicitação STATELESS: a tool devolve `input_required` no resultado
 * (não é erro) e o cliente re-chama com `arguments.$input` resolvido. */
export class InputRequiredError extends Error {
  constructor({ prompt, schema, tool }) {
    super(prompt);
    this.name = 'InputRequiredError';
    this.inputRequired = { prompt, schema, tool };
  }
}

export const TOOLS = [
  {
    name: 'zforge_validate',
    description: 'Valida um AssetSpec (contrato declarativo) sem compilar. Retorna valid + errors.',
    inputSchema: { type: 'object', required: ['spec'], properties: { spec: { type: 'object', description: 'AssetSpec v1' } } },
  },
  {
    name: 'zforge_spec_compile',
    description: 'Compila AssetSpec em GLB (glTF 2.0) determinístico e grava em disco. Sem spec, devolve input_required (MRTR) com o schema; re-chame com arguments.$input contendo o AssetSpec.',
    inputSchema: {
      type: 'object', required: ['spec'],
      properties: {
        spec: { type: 'object' },
        $input: { type: 'object', description: 'MRTR: continuação stateless do input_required anterior (o AssetSpec resolvido)' },
        out: { type: 'string', description: 'caminho de saída .glb (relativo ao cwd)' },
        embedTextures: { type: 'boolean', default: true },
      },
    },
  },
  {
    name: 'zforge_gltf_inspect',
    description: 'Inspeciona um arquivo GLB: meshes, vértices, tris, materiais, animações.',
    inputSchema: { type: 'object', required: ['path'], properties: { path: { type: 'string' } } },
  },
  {
    name: 'zforge_material_presets',
    description: 'Lista os presets PBR nativos (moss, acid, obsidian, gold, ...).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'zforge_texture_bake',
    description: 'Cozinha texturas PBR procedurais (baseColor/normal/ORM) de um preset em PNG. cascade=true ativa a cascata PBR (albedo primeiro, MR condicionado ao albedo, F0 por IOR).',
    inputSchema: {
      type: 'object', required: ['preset'],
      properties: {
        preset: { type: 'string' }, size: { type: 'integer', default: 256 }, out: { type: 'string' },
        cascade: { type: 'boolean', default: false, description: 'cascata PBR (Fase D)' },
        ior: { type: 'number', default: 1.5, description: 'IOR dielétrico p/ F0 (KHR_materials_ior)' },
      },
    },
  },
  {
    name: 'zforge_rag_query',
    description: 'Consulta RAG sobre o corpus de conhecimento (PBR, glTF, topologia, ruído, rig). Modo híbrido (dense+BM25 via RRF) por padrão; rerankUrl pluga o cross-encoder real bge-reranker-v2-m3 via API /rerank do TEI (W1 — recupera amplo top-50 e rerankeia, −67% de falhas de recall@20).',
    inputSchema: {
      type: 'object', required: ['query'],
      properties: {
        query: { type: 'string' },
        k: { type: 'integer', default: 4 },
        rerankUrl: { type: 'string', description: 'base do provider de rerank http:// (TEI /rerank); default: env ZFORGE_RERANK_URL' },
        rerankModel: { type: 'string', description: 'modelo do provider (default bge-reranker-v2-m3)' },
      },
    },
  },
  {
    name: 'zforge_rag_index',
    description: 'Indexa um diretório .md/.txt/.json no store RAG.',
    inputSchema: { type: 'object', required: ['path'], properties: { path: { type: 'string' } } },
  },
  {
    name: 'zforge_primitives_catalog',
    description: 'Catálogo de shapes paramétricos com defaults e modificadores suportados.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'zforge_validate_gltf',
    description: 'Validação estrutural nativa de GLB (glTF 2.0): contêiner, bufferViews, accessors, min/max de POSITION, contagens de atributos, range de índices, nós/ciclos, materiais/texturas. Zero dependências.',
    inputSchema: { type: 'object', required: ['path'], properties: { path: { type: 'string' } } },
  },
  {
    name: 'zforge_optimize_gltf',
    description: 'Otimização nativa de GLB: reordena índices por cache de vértices (Tipsify, cache FIFO 32) e remapeia vértices em ordem de primeira referência (fetch reorder) in-place — só aplica se o ACMR e a localidade de fetch melhorarem no simulador. Determinístico, zero dependências.',
    inputSchema: {
      type: 'object', required: ['path'],
      properties: {
        path: { type: 'string' },
        out: { type: 'string', description: 'caminho de saída .glb (relativo ao cwd); sem out, só o relatório' },
        vertexCacheSize: { type: 'integer', default: 32 },
        vertexFetch: { type: 'boolean', default: true, description: 'remap first-use dos vértices pós-Tipsify (próxima onda)' },
      },
    },
  },
];

export const RESOURCES = [
  { uri: 'zforge://schema', name: 'AssetSpec v1 (JSON Schema)', mimeType: 'application/schema+json' },
  { uri: 'zforge://presets', name: 'Presets PBR', mimeType: 'application/json' },
  { uri: 'zforge://knowledge', name: 'Corpus de conhecimento (índice)', mimeType: 'application/json' },
];

export const PROMPTS = [
  {
    name: 'asset-authoring',
    description: 'Gera um AssetSpec a partir de uma descrição em linguagem natural.',
    arguments: [{ name: 'description', description: 'descrição do asset', required: true }],
  },
];

/** Contexto de execução: cwd do cliente + store RAG preguiçoso. */
export function makeCtx({ cwd = process.cwd(), ragPath } = {}) {
  const ctx = { cwd, store: null };
  ctx.ragStore = () => {
    if (!ctx.store) {
      ctx.store = new VectorStore(ragPath ?? join(ctx.cwd, '.zforge', 'rag-store.json'));
      ctx.store.load();
      ensureKnowledgeIndexed(ctx.store, KNOWLEDGE_DIR);
    }
    return ctx.store;
  };
  return ctx;
}

const ok = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj, null, 2) }] });
const toolError = (msg) => ({ content: [{ type: 'text', text: JSON.stringify({ error: String(msg) }) }], isError: true });

async function callTool(name, args, ctx) {
  switch (name) {
    case 'zforge_validate': {
      const r = validateSpec(args.spec);
      return ok(r);
    }
    case 'zforge_spec_compile': {
      // MRTR stateless: sem spec → input_required (com schema) para o modelo
      // resolver; a continuação vem em arguments.$input (a requisição CARREGA
      // o estado — nenhum estado de sessão no servidor).
      const specIn = args.spec ?? args.$input;
      if (!specIn) {
        const { specSchemaText: schemaText } = await import('../spec/schema.js');
        throw new InputRequiredError({
          prompt: 'Envie o AssetSpec v1 completo (JSON com id, parts[].shape.type, materials).',
          schema: JSON.parse(schemaText()),
          tool: 'zforge_spec_compile',
        });
      }
      const r = compileSpecToGLB(specIn, {
        out: args.out ? resolve(ctx.cwd, args.out) : undefined,
        embedTextures: args.embedTextures !== false,
        texDir: ctx.cwd,
      });
      return ok({ saved: !!r.stats.path, stats: r.stats });
    }
    case 'zforge_gltf_inspect': {
      const buf = readFileSync(resolve(ctx.cwd, args.path));
      return ok(inspectGLB(buf));
    }
    case 'zforge_material_presets':
      return ok(listPresets());
    case 'zforge_texture_bake': {
      const dir = resolve(ctx.cwd, args.out ?? 'dist/textures');
      const opts = { size: args.size ?? 256, cascade: args.cascade === true, ior: args.ior ?? 1.5 };
      const { paths, set } = bakePNGs({ preset: args.preset }, dir, args.preset, opts);
      return ok({ baked: Object.keys(paths).length, paths, cascade: set.cascade ?? null });
    }
    case 'zforge_rag_query': {
      const store = ctx.ragStore();
      // W1 opt-in: args.rerankUrl (ou env ZFORGE_RERANK_URL) pluga o
      // cross-encoder REAL (bge-reranker-v2-m3 via TEI /rerank); sem URL, a
      // resposta segue no modo híbrido determinístico (dense+BM25 via RRF).
      const rerankUrl = args.rerankUrl ?? process.env.ZFORGE_RERANK_URL;
      if (rerankUrl) {
        const reranker = new HttpReranker({ url: rerankUrl, model: args.rerankModel });
        const r = await retrieveContextRerank(args.query, { store, k: args.k ?? 4, reranker });
        return ok({ ...r, chunks: store.size });
      }
      const { context, sources } = retrieveContext(args.query, { store, k: args.k ?? 4 });
      return ok({ context, sources, chunks: store.size });
    }
    case 'zforge_rag_index': {
      const store = ctx.ragStore();
      const n = indexDirectory(resolve(ctx.cwd, args.path), store);
      store.save();
      return ok({ indexed: n, chunks: store.size });
    }
    case 'zforge_primitives_catalog': {
      return ok({ shapes: SHAPES, modifiers: ['displace', 'twist', 'taper', 'mirror', 'smooth', 'subdivide', 'weld', 'dropDegenerate'], animModes: ['pulse', 'sin', 'loop'] });
    }
    case 'zforge_validate_gltf': {
      const buf = readFileSync(resolve(ctx.cwd, args.path));
      return ok(validateGLB(buf));
    }
    case 'zforge_optimize_gltf': {
      const buf = readFileSync(resolve(ctx.cwd, args.path));
      const { glb, report } = optimizeVertexFetchGLB(buf, {
        vertexCacheSize: args.vertexCacheSize ?? 32,
        vertexFetch: args.vertexFetch !== false,
      });
      const out = { ...report, saved: null };
      if (args.out) {
        const target = resolve(ctx.cwd, args.out);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, glb);
        out.saved = target;
      }
      return ok(out);
    }
    default:
      throw new Error(`ferramenta desconhecida: ${name}`);
  }
}

/** Manipula UMA mensagem JSON-RPC. Notificações (sem id) retornam null.
 * Puro/testável: injeção via (msg, ctx). Sem estado de sessão — STATELESS
 * 2026-07-28: descoberta única via `server/discover`, continuação de tool
 * via `$input` (MRTR), cache de listas via ttlMs/cacheScope. */
export async function handleMessage(msg, ctx) {
  if (!msg || typeof msg !== 'object') {
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'requisição inválida' } };
  }
  const { method, id, params = {} } = msg;
  const reply = (result) => id === undefined || id === null ? null : { jsonrpc: '2.0', id, result };
  const fail = (code, message) => id === undefined || id === null ? null : { jsonrpc: '2.0', id, error: { code, message } };

  switch (method) {
    case 'initialize': {
      // Negociação de protocolo: ecoa a versão do cliente se suportada;
      // sem pedido (ou pedido desconhecido) → a vigente (2026-07-28).
      const requested = params.protocolVersion;
      const pv = PROTOCOL_SUPPORTED.includes(requested) ? requested : PROTOCOL_LATEST;
      return reply({
        protocolVersion: pv,
        capabilities: { tools: { listChanged: false }, resources: {}, prompts: {} },
        serverInfo: { name: 'zforge3d', version: VERSION },
      });
    }
    case 'server/discover':
      // STATELESS 2026-07-28: TUDO em uma viagem — serverInfo + capabilities
      // + listas com ttlMs/cacheScope (o cliente cacheia por versão do server).
      return reply({
        protocolVersion: PROTOCOL_LATEST,
        serverInfo: { name: 'zforge3d', version: VERSION },
        capabilities: { tools: { listChanged: false }, resources: {}, prompts: {} },
        tools: { items: TOOLS, ttlMs: LIST_CACHE.ttlMs, cacheScope: LIST_CACHE.cacheScope },
        resources: { items: RESOURCES, ttlMs: LIST_CACHE.ttlMs, cacheScope: LIST_CACHE.cacheScope },
        prompts: { items: PROMPTS, ttlMs: LIST_CACHE.ttlMs, cacheScope: LIST_CACHE.cacheScope },
      });
    case 'notifications/initialized':
    case 'notifications/cancelled':
      return null;
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: TOOLS, ttlMs: LIST_CACHE.ttlMs, cacheScope: LIST_CACHE.cacheScope });
    case 'tools/call': {
      try {
        const r = await callTool(params.name, params.arguments ?? {}, ctx);
        return reply(r);
      } catch (err) {
        // MRTR: elicitação STATELESS — input_required é RESULTADO normal
        // (não é isError); o modelo resolve e re-chama com arguments.$input.
        if (err?.inputRequired) return reply({ inputRequired: err.inputRequired });
        return reply(toolError(err.message ?? err));
      }
    }
    case 'resources/list':
      return reply({ resources: RESOURCES, ttlMs: LIST_CACHE.ttlMs, cacheScope: LIST_CACHE.cacheScope });
    case 'resources/read': {
      const uri = String(params.uri ?? '');
      if (uri === 'zforge://schema') {
        return reply({ contents: [{ uri, mimeType: 'application/schema+json', text: specSchemaText() }] });
      }
      if (uri === 'zforge://presets') {
        return reply({ contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(listPresets(), null, 2) }] });
      }
      if (uri === 'zforge://knowledge') {
        const store = ctx.ragStore();
        return reply({
          contents: [{
            uri, mimeType: 'application/json',
            text: JSON.stringify(store.docs.map((d) => ({ id: d.id, source: d.meta?.source, heading: d.meta?.heading })), null, 2),
          }],
        });
      }
      return fail(-32602, `recurso desconhecido: ${uri}`);
    }
    case 'prompts/list':
      return reply({ prompts: PROMPTS, ttlMs: LIST_CACHE.ttlMs, cacheScope: LIST_CACHE.cacheScope });
    case 'prompts/get': {
      const name = params.name;
      if (name === 'asset-authoring') {
        const desc = params.arguments?.description ?? '<descreva o asset>';
        return reply({
          messages: [
            { role: 'user', content: { type: 'text', text:
              `Você é um artista técnico 3D. Usando o schema AssetSpec v1 (recurso zforge://schema) e o catálogo de primitivas (zforge_primitives_catalog), gere um AssetSpec JSON válido para: "${desc}". Regras: use presets de material quando fizer sentido; animações com mode pulse/sin/loop; ids claros; valide mentalmente tipos e ranges; devolva SOMENTE o JSON.` } },
          ],
        });
      }
      return fail(-32602, `prompt desconhecido: ${name}`);
    }
    default:
      return fail(-32601, `método desconhecido: ${method}`);
  }
}

/** Loop stdio para uso real como servidor MCP. */
export function startStdio(ctx = makeCtx()) {
  const stdin = process.stdin;
  let acc = '';
  stdin.setEncoding('utf8');
  stdin.on('data', (chunk) => {
    acc += chunk;
    let idx;
    while ((idx = acc.indexOf('\n')) >= 0) {
      const line = acc.slice(0, idx).trim();
      acc = acc.slice(idx + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch {
        process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }) + '\n');
        continue;
      }
      handleMessage(msg, ctx).then((res) => {
        if (res) process.stdout.write(JSON.stringify(res) + '\n');
      }).catch((err) => {
        process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id ?? null, error: { code: -32603, message: String(err) } }) + '\n');
      });
    }
  });
  stdin.on('end', () => process.exit(0));
  return 'zforge3d MCP server on stdio';
}
