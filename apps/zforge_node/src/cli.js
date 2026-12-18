#!/usr/bin/env node
// ZFORGE 3D — CLI (compile | validate | inspect | bake | rag | presets | mcp)

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { compileSpecToGLB } from './spec/compiler.js';
import { validateSpec } from './spec/schema.js';
import { inspectGLB } from './import/gltf.js';
import { listPresets } from './materials/pbr.js';
import { bakePNGs } from './texture/baker.js';
import { generatePreviewHTML } from './export/preview.js';
import { sceneToOBJ, sceneToSTL } from './export/obj-stl.js';
import { VectorStore } from './rag/store.js';
import { indexDirectory, retrieveContext, ensureKnowledgeIndexed } from './rag/pipeline.js';
import { makeCtx, startStdio, KNOWLEDGE_DIR } from './mcp/server.js';

const args = process.argv.slice(2);
const cmd = args[0];
const flags = new Map();
const rest = [];
for (let i = 1; i < args.length; i++) {
  const a = args[i];
  if (a.startsWith('-')) {
    const [k, v] = a.replace(/^-+/, '').split('=');
    if (v !== undefined) { flags.set(k, v || true); continue; }
    const next = args[i + 1];
    if (next !== undefined && !next.startsWith('-')) { flags.set(k, next); i++; }
    else flags.set(k, true);
  } else rest.push(a);
}

const say = (obj) => console.log(JSON.stringify(obj, null, 2));
const die = (msg) => { console.error('ERRO:', msg); process.exit(1); };
const loadSpec = (p) => JSON.parse(readFileSync(resolve(process.cwd(), p), 'utf8'));

switch (cmd) {
  case 'compile': {
    const specPath = rest[0];
    if (!specPath) die('uso: zforge compile <spec.json> [-o out.glb] [--preview out.html] [--obj] [--stl]');
    const spec = loadSpec(specPath);
    const texDir = flags.get('texdir') ? resolve(process.cwd(), flags.get('texdir')) : dirname(resolve(process.cwd(), specPath));
    const out = flags.get('o') ?? 'dist/asset.glb';
    const r = compileSpecToGLB(spec, {
      out: resolve(process.cwd(), out),
      embedTextures: flags.get('embed') !== 'false',
      texDir,
    });
    const res = { ...r.stats, glb: undefined };
    if (flags.get('preview')) {
      const html = generatePreviewHTML({ title: spec.name, glb: r.glb });
      const pOut = resolve(process.cwd(), flags.get('preview'));
      mkdirSync(dirname(pOut), { recursive: true });
      writeFileSync(pOut, html);
      res.preview = flags.get('preview');
    }
    if (flags.get('obj')) {
      const oOut = resolve(process.cwd(), String(flags.get('obj')));
      mkdirSync(dirname(oOut), { recursive: true });
      writeFileSync(oOut, sceneToOBJ(r.scene));
      res.obj = String(flags.get('obj'));
    }
    if (flags.get('stl')) {
      const sOut = resolve(process.cwd(), String(flags.get('stl')));
      mkdirSync(dirname(sOut), { recursive: true });
      writeFileSync(sOut, sceneToSTL(r.scene));
      res.stl = String(flags.get('stl'));
    }
    say(res);
    break;
  }
  case 'validate': {
    if (!rest[0]) die('uso: zforge validate <spec.json>');
    const r = validateSpec(loadSpec(rest[0]));
    say(r);
    if (!r.valid) process.exit(2);
    break;
  }
  case 'inspect': {
    if (!rest[0]) die('uso: zforge inspect <arquivo.glb>');
    say(inspectGLB(readFileSync(resolve(process.cwd(), rest[0]))));
    break;
  }
  case 'bake': {
    const preset = flags.get('preset');
    if (!preset) die('uso: zforge bake --preset moss [--size 256] [--out dir]');
    const out = resolve(process.cwd(), flags.get('out') ?? 'dist/textures');
    const { paths } = bakePNGs({ preset }, out, preset, { size: Number(flags.get('size') ?? 256) });
    say({ preset, size: Number(flags.get('size') ?? 256), files: paths });
    break;
  }
  case 'rag': {
    const sub = rest[0];
    const store = new VectorStore(resolve(process.cwd(), '.zforge', 'rag-store.json'));
    store.load();
    if (sub === 'index') {
      const dir = rest[1] ? resolve(process.cwd(), rest[1]) : KNOWLEDGE_DIR;
      const n = indexDirectory(dir, store);
      store.save();
      say({ indexed: n, chunks: store.size });
    } else if (sub === 'query') {
      const q = rest[1];
      if (!q) die('uso: zforge rag query "texto" [-k 4]');
      ensureKnowledgeIndexed(store, KNOWLEDGE_DIR);
      say(retrieveContext(q, { store, k: Number(flags.get('k') ?? 4) }));
    } else {
      die('uso: zforge rag index <dir> | zforge rag query "..."');
    }
    break;
  }
  case 'presets':
    say(listPresets());
    break;
  case 'mcp':
    startStdio(makeCtx({}));
    break;
  case 'help':
  case undefined:
    console.log(`ZFORGE 3D 0.1.0 — sistema nativo de modelagem procedural (RAG + LLM + Skills + MCP)

Comandos:
  zforge compile <spec.json> [-o out.glb] [--preview out.html] [--obj f.obj] [--stl f.stl] [--texdir dir]
  zforge validate <spec.json>
  zforge inspect <arquivo.glb>
  zforge bake --preset <nome> [--size 256] [--out dist/textures]
  zforge rag index [dir] | zforge rag query "..." [-k 4]
  zforge presets
  zforge mcp     (servidor MCP stdio p/ agentes/LLMs)`);
    break;
  default:
    die(`comando desconhecido: ${cmd} (use 'zforge help')`);
}
