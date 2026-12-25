// Forge3D Studio · servidores MCP (R4) — fábricas testáveis + binários stdio
//
// Os 3 servidores planejados no README desde a W1, agora implementados sobre
// o núcleo genérico (src/mcp/server.mjs) e as skills nativas (src/studio/*):
//   forge-asset-mcp    — inventário e inspeção de assets (fontes CC0 + GLBs)
//   forge-scene-mcp    — blueprint → cena → GLB / ORM / envmap (o caminho nativo)
//   forge-validate-mcp — convenções, orçamento G100 e execução de skills
// Zero vendor, zero rede: tudo roda no que já existe no repo.

import { readFileSync, existsSync, realpathSync } from 'node:fs';
import { join, resolve, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMcpServer } from './server.mjs';
import { listSkills, readSkill, runSkill, STUDIO_SKILLS } from '../studio/skills.mjs';
import { auditGlb, auditPath, parseGlb, G100_BUDGETS } from '../studio/audit.mjs';
import { compileBlueprint, packORM, lightingRecipe } from '../studio/skills.mjs';
import { listAgents, runAgent } from '../studio/agents.mjs';
import { allocateInvestment, expansionProfile, BASELINE_NODES } from '../bait/investment.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(__dirname, '../..');
const VERSION = '1.0.0';

const ok = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj, null, 2) }] });

// Degrau 0 (auditoria 2026-12-25): asset só de dentro do repo. Antes,
// qualquer caminho existente fora do repo era lido (path traversal).
// realpath fecha também symlink apontando para fora.
function resolveAssetPath(p, ctx) {
  const cwd = ctx?.cwd ?? process.cwd();
  const abs = resolve(cwd, String(p));
  const inside = (x) => x === REPO_ROOT || x.startsWith(REPO_ROOT + sep);
  if (!inside(abs)) throw new Error(`caminho fora do repo recusado: ${p}`);
  if (!existsSync(abs)) throw new Error(`arquivo não encontrado dentro do repo: ${p}`);
  const real = realpathSync(abs);
  if (!inside(real)) throw new Error(`caminho fora do repo recusado (symlink): ${p}`);
  return real;
}

function readLocalJson(rel) {
  const p = join(REPO_ROOT, rel);
  return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null;
}

// ── forge-asset-mcp ──────────────────────────────────────────────────────────
export const ASSET_TOOLS = [
  {
    name: 'studio_list_sources',
    description: 'Lista as fontes de assets registradas (política CC0-first de data/assets.json).',
    inputSchema: { type: 'object', properties: { cc0Only: { type: 'boolean', default: false, description: 'filtrar só fontes CC0' } } },
  },
  {
    name: 'studio_inspect_glb',
    description: 'Inspeciona um GLB: generator, materiais, texturas, tris por LOD, nós.',
    inputSchema: { type: 'object', required: ['path'], properties: { path: { type: 'string', description: '.glb relativo ao cwd ou ao repo' } } },
  },
  {
    name: 'studio_audit_glb',
    description: 'Audita um GLB contra as convenções (regras 9-17) e o orçamento G100.',
    inputSchema: {
      type: 'object', required: ['path'],
      properties: {
        path: { type: 'string' },
        budgets: { type: 'object', description: 'substituições do orçamento (trisLod0, textureMaxEdge…)' },
      },
    },
  },
];

export function createAssetServer() {
  return createMcpServer({
    name: 'forge-asset-mcp',
    version: VERSION,
    tools: ASSET_TOOLS,
    resources: [
      { uri: 'studio://assets-catalog', name: 'Catálogo de fontes de assets (CC0-first)', mimeType: 'application/json' },
      { uri: 'studio://g100-budget', name: 'Orçamento G100 (contrato de asset)', mimeType: 'application/json' },
    ],
    resourcesRead: {
      'studio://assets-catalog': { mimeType: 'application/json', text: () => JSON.stringify(readLocalJson('data/assets.json'), null, 2) },
      'studio://g100-budget': { mimeType: 'application/json', text: () => JSON.stringify(G100_BUDGETS, null, 2) },
    },
    prompts: [
      {
        name: 'asset-intake',
        description: 'Checklist de entrada de um asset novo na Forge (origem CC0, orçamento, nomenclatura).',
        arguments: [{ name: 'asset', description: 'nome do asset', required: true }],
        text: 'Para o asset "{{asset}}": 1) confirme a fonte em data/assets.json (CC0-first); 2) rode studio_audit_glb; 3) confirme nomenclatura SM_/M_/LOD; 4) só então propor a entrada no jogo.',
      },
    ],
    callTool: async (name, args, ctx) => {
      switch (name) {
        case 'studio_list_sources': {
          const catalog = readLocalJson('data/assets.json');
          const assets = catalog?.assets ?? [];
          const filtered = args.cc0Only ? assets.filter((a) => a.cc0 === true) : assets;
          return ok({ policy: catalog?.policy ?? null, count: filtered.length, sources: filtered.map((a) => ({ name: a.name, cc0: !!a.cc0, url: a.url })) });
        }
        case 'studio_inspect_glb': {
          const buf = readFileSync(resolveAssetPath(args.path, ctx));
          const { doc } = parseGlb(buf);
          return ok({
            generator: doc.asset?.generator,
            materials: (doc.materials ?? []).map((m) => m.name),
            images: (doc.images ?? []).map((i) => i.mimeType),
            nodes: (doc.nodes ?? []).map((n) => n.name),
            trisByMesh: (doc.meshes ?? []).map((m) => m.primitives.reduce((a, pr) => a + Math.floor(doc.accessors[pr.indices].count / 3), 0)),
          });
        }
        case 'studio_audit_glb': {
          const buf = readFileSync(resolveAssetPath(args.path, ctx));
          const budgets = args.budgets ? { ...G100_BUDGETS, ...args.budgets } : G100_BUDGETS;
          return ok(auditGlb(buf, { name: String(args.path), budgets }));
        }
        default:
          throw new Error(`ferramenta desconhecida: ${name}`);
      }
    },
  });
}

// ── forge-scene-mcp ──────────────────────────────────────────────────────────
export const SCENE_TOOLS = [
  {
    name: 'studio_blueprint_to_scene',
    description: 'Blueprint declarativo → cena nativa com plano LOD + GLB (LOD0 na cena).',
    inputSchema: {
      type: 'object', required: ['blueprint'],
      properties: {
        blueprint: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'nome SM_ do asset' },
            prompt: { type: 'string', description: 'descrição (arquétipo detectado nativamente)' },
            seed: { type: 'integer' },
            detail: { type: 'string', enum: ['low', 'medium', 'high'] },
          },
        },
      },
    },
  },
  {
    name: 'studio_pack_orm',
    description: 'Empacota canais ORM (R=AO, G=Roughness, B=Metallic) + orm_factors do pbr_orm.wgsl.',
    inputSchema: {
      type: 'object',
      properties: {
        ao: { type: 'number' }, roughness: { type: 'number' }, metallic: { type: 'number' },
        size: { type: 'integer' }, aoStrength: { type: 'number' }, alphaCutoff: { type: 'number' },
      },
    },
  },
  {
    name: 'studio_lighting_recipe',
    description: 'Rig de luz por Poisson-disk determinístico + mips de prefilter de envmap por roughness.',
    inputSchema: {
      type: 'object',
      properties: { roughness: { type: 'number' }, lightCount: { type: 'integer' }, seed: { type: 'integer' } },
    },
  },
  {
    name: 'studio_list_agents',
    description: 'Lista os Agentes AI Hyper3D da ponte nativa (Rodin + ForMesh3D) com capacidades e fontes RE.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'studio_run_agent',
    description: 'Executa um agente da ponte Hyper3D com capability check (rodin-text-to-3d, formesh-asset-ingest, …).',
    inputSchema: {
      type: 'object', required: ['id'],
      properties: { id: { type: 'string' }, params: { type: 'object' } },
    },
  },
];

export function createSceneServer() {
  return createMcpServer({
    name: 'forge-scene-mcp',
    version: VERSION,
    tools: SCENE_TOOLS,
    resources: [
      { uri: 'studio://conventions', name: 'Convenções hard-written (contratos de pipeline)', mimeType: 'text/markdown' },
    ],
    resourcesRead: {
      'studio://conventions': { mimeType: 'text/markdown', text: () => readFileSync(join(REPO_ROOT, 'hardwriten/conventions.md'), 'utf8') },
    },
    prompts: [
      {
        name: 'prop-authoring',
        description: 'Autoria de um prop forjado dentro do orçamento G100.',
        arguments: [{ name: 'descricao', description: 'o que forjar', required: true }],
        text: 'Forje "{{descricao}}" como prop: chame studio_blueprint_to_scene com detail=medium, confirme withinBudget=true e lodPlan monotônico antes de exportar.',
      },
    ],
    callTool: async (name, args) => {
      switch (name) {
        case 'studio_blueprint_to_scene': {
          const r = compileBlueprint(args.blueprint ?? {});
          return ok({ ...r, export: { format: r.export.format, bytes: r.export.bytes, dataBase64Prefix: r.export.data.slice(0, 48) + '…' } });
        }
        case 'studio_pack_orm':
          return ok(packORM(args));
        case 'studio_lighting_recipe':
          return ok(lightingRecipe(args));
        case 'studio_list_agents':
          return ok({ agents: listAgents(), note: 'ponte nativa zero-vendor — adapter externo é opt-in (padrão tripo.mjs)' });
        case 'studio_run_agent': {
          const r = runAgent(String(args.id), args.params ?? {}, {});
          return ok(r);
        }
        default:
          throw new Error(`ferramenta desconhecida: ${name}`);
      }
    },
  });
}

// ── forge-validate-mcp ───────────────────────────────────────────────────────
export const VALIDATE_TOOLS = [
  {
    name: 'studio_check_naming',
    description: 'Valida nomenclatura dos nós (regras 09-10): prefixo SM_/SK_, cadeia LOD<n> contígua.',
    inputSchema: { type: 'object', required: ['names'], properties: { names: { type: 'array', items: { type: 'string' } } } },
  },
  {
    name: 'studio_budget_check',
    description: 'Orçamento G100 de um .glb (tris LOD0 ≤ 2000, 1 material, textura ≤ 512²).',
    inputSchema: { type: 'object', required: ['path'], properties: { path: { type: 'string' } } },
  },
  {
    name: 'studio_list_skills',
    description: 'Lista os pacotes de skill e o lint de cada SKILL.md.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'studio_run_skill',
    description: 'Executa uma skill Studio nativa (blueprint-to-scene, pbr-material-recipe, hdri-lighting-recipe, gltf-optimization, hyper3d-agent-bridge).',
    inputSchema: { type: 'object', required: ['name'], properties: { name: { type: 'string' }, params: { type: 'object' } } },
  },
  {
    name: 'studio_investment_plan',
    description: 'Plano de expansão do núcleo (investimento autorizado, frações de BTC) + efeito na força computacional do tecido.',
    inputSchema: { type: 'object', properties: { btc: { type: 'number', default: 1 } } },
  },
];

export function createValidateServer() {
  return createMcpServer({
    name: 'forge-validate-mcp',
    version: VERSION,
    tools: VALIDATE_TOOLS,
    resources: [
      { uri: 'studio://harness', name: 'Harness de engenharia (gates executáveis)', mimeType: 'text/markdown' },
    ],
    resourcesRead: {
      'studio://harness': { mimeType: 'text/markdown', text: () => readFileSync(join(REPO_ROOT, 'hardwriten/harness.md'), 'utf8') },
    },
    prompts: [],
    callTool: async (name, args, ctx) => {
      switch (name) {
        case 'studio_check_naming': {
          const names = Array.isArray(args.names) ? args.names.map(String) : [];
          const findings = names.map((n) => {
            const issues = [];
            if (!/^(SM_|SK_|UCX_)/.test(n)) issues.push('sem prefixo SM_/SK_/UCX_ (regra 09)');
            if (/_LOD\d+$/.test(n)) {
              const m = Number(n.match(/_LOD(\d+)$/)[1]);
              if (m > 3) issues.push('LOD além de LOD3 (regra 10)');
            }
            return { name: n, ok: issues.length === 0, issues };
          });
          return ok({ checked: names.length, allOk: findings.every((f) => f.ok), findings });
        }
        case 'studio_budget_check': {
          const buf = readFileSync(resolveAssetPath(args.path, ctx));
          return ok(auditGlb(buf, { name: String(args.path) }));
        }
        case 'studio_list_skills':
          return ok({ skills: listSkills(), expected: STUDIO_SKILLS });
        case 'studio_run_skill': {
          const detail = readSkill(String(args.name));
          if (!detail.valid) throw new Error(`skill inválida: ${detail.errors.join('; ')}`);
          return ok(runSkill(String(args.name), args.params ?? {}));
        }
        case 'studio_investment_plan': {
          const plan = allocateInvestment({ btc: args.btc ?? 1 });
          const profile = expansionProfile({ baseline: BASELINE_NODES });
          return ok({ plan, computeExpansion: { before: profile.before, after: profile.after, growthFactor: profile.growthFactor, capacityIndexGain: profile.capacityIndexGain, saturated: profile.saturated, note: profile.note } });
        }
        default:
          throw new Error(`ferramenta desconhecida: ${name}`);
      }
    },
  });
}

export { auditPath };
