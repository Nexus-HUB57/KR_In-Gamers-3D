// Forge3D Studio · Agentes AI Hyper3D — ponte nativa para o ecossistema
//
// Engenharia reversa (2026-12-23) de 4 novas referências + org Hyper3D:
//   DeemosTech/hyper3d-cli       — CLI oficial: MCP client HTTP (Streamable),
//                                  OAuth Device Flow/CIMD, upload-contract
//                                  (maxBytes image 25MB / model 128MB),
//                                  operações Rodin (generate/agentic/polygen/
//                                  rigging/retarget + poll de 30s)
//   HyperLan-git/Hyper3d         — engine Java LWJGL: ModelLoader (OBJ),
//                                  CubeMapTexture (ordem right/left/top/bottom/
//                                  back/front = glTF PX..NZ)
//   FatihHDR/3d-model-generator  — frontend Rodin: form-schema com a surface
//                                  completa de params (condition_mode, quality,
//                                  geometry_file_format default 'glb', material,
//                                  TAPose) e fluxo submit → status → download
//   Silentzx2/ForMesh3D          — MCP FastMCP: allowlist por domínio
//                                  (discovery/jobs/workspaces/workflows/assets/
//                                  composite/mesh_postprocess), capability check
//                                  antes de gerar, limites mesh 200MB / image 50MB,
//                                  formats {glb, gltf, obj, fbx, ply, stl, usdz},
//                                  pipeline LOD → collision → bake → engine export
//
// Tradução pela regra do CÉREBRO: copiar o que cada camada FAZ. Os agentes
// aqui são NATIVOS (zero vendor, zero rede): cada um aponta para uma
// capacidade nativa já testada (SDK agêntico inproc ou skills da Studio).
// O adapter de vendors externos permanece opt-in e FORA do caminho crítico
// (padrão tripo.mjs). Autenticação real (OAuth Device Flow) NÃO é reproduzida:
// nenhum agente nativo precisa de chave — se um dia um adapter externo for
// ligado, use o padrão do CLI (HTTPS-only exceto localhost, tokens em
// diretório 0700) documentado em validateRemoteEndpoint().

import { compileBlueprint, optimizePlan, lightingRecipe, packORM } from './skills.mjs';
import { auditGlb, parseGlb, G100_BUDGETS } from './audit.mjs';

// ── Contrato de superfície externa (RE: form-schema.ts + upload-contract.ts + assets.py) ──

export const UPSTREAM_CONTRACT = {
  geometry_file_format: ['glb', 'usdz', 'fbx', 'obj', 'stl'], // default 'glb' (form-schema)
  default_geometry_file_format: 'glb',
  condition_mode: ['concat', 'fuse'],
  quality: ['high', 'medium', 'low', 'extra-low'],
  material: ['PBR', 'Shaded'],
  tiers_legacy: ['Regular', 'Sketch'],
  max_images_per_task: 5, // rodin3d-skills: image-to-3D até 5 imagens
  maxBytes: {
    image: 25 * 1024 ** 2, // upload-contract.ts (rodin)
    animation: 25 * 1024 ** 2,
    model: 128 * 1024 ** 2, // upload-contract.ts (rodin)
    mesh: 200 * 1024 ** 2, // assets.py (formesh) — teto mais permissivo dos dois
    thumbnail: 5 * 1024 ** 2,
  },
  mesh_formats: ['.glb', '.gltf', '.obj', '.fbx', '.ply', '.stl', '.usdz'],
  poll: { default_timeout_s: 30, max_wait_call_s: 30 }, // operations.ts — sob o teto de 60s do client MCP
};

// Contrato de upload executável (RE do upload-contract.ts + assets.py):
// declaração filename + size_bytes, teto por tipo, allowlist de extensão.
export function validateUpload({ kind = 'model', filename = '', sizeBytes = 0 } = {}) {
  const max = UPSTREAM_CONTRACT.maxBytes;
  if (!['image', 'animation', 'model', 'mesh', 'thumbnail'].includes(kind)) {
    throw new TypeError(`kind de upload desconhecido: ${kind}`);
  }
  if (!Number.isFinite(sizeBytes) || sizeBytes < 0) throw new TypeError('sizeBytes inválido');
  const ext = filename.toLowerCase().match(/\.[a-z0-9]+$/)?.[0] ?? '';
  const isMesh = kind === 'model' || kind === 'mesh';
  if (isMesh && !UPSTREAM_CONTRACT.mesh_formats.includes(ext)) {
    throw new RangeError(`extensão '${ext || 'ausente'}' fora do allowlist de malha (regra de ingestão Hyper3D/ForMesh3D)`);
  }
  if (!isMesh && kind !== 'animation' && !['.jpg', '.jpeg', '.png', '.webp', '.gif', '.tif', '.tiff', '.avif', '.heic', '.heif'].includes(ext)) {
    throw new RangeError(`extensão '${ext || 'ausente'}' fora do allowlist de imagem`);
  }
  if (sizeBytes > max[kind]) {
    throw new RangeError(`${kind} excede o teto de ${Math.floor(max[kind] / 1024 ** 2)} MiB (upload-contract)`);
  }
  return { declared: { filename, size_bytes: sizeBytes }, kind, accepted: true };
}

// Padrão de segurança do CLI (endpoints.ts::secureUrl): HTTPS-only, exceto
// http em localhost — nenhuma credencial sai por HTTP remoto.
export function validateRemoteEndpoint(value) {
  const url = new URL(String(value));
  if (url.username || url.password || url.hash) throw new TypeError('endpoint com credenciais na URL');
  const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocal)) {
    throw new TypeError('endpoint remoto precisa ser HTTPS (padrão secureUrl do hyper3d-cli)');
  }
  return { endpoint: url.href, transport: isLocal ? 'http-local' : 'https' };
}

// ── Registro dos agentes (allowlist por domínio, padrão register.py) ────────

const QUALITY_TO_DETAIL = { high: 'high', medium: 'medium', low: 'low', 'extra-low': 'low' };

export const HYPER3D_AGENTS = [
  {
    id: 'rodin-text-to-3d',
    source: 'DeemosTech/rodin3d-skills + FatihHDR/3d-model-generator (form-schema)',
    role: 'texto → malha GLB dentro do orçamento G100',
    params: ['prompt', 'seed', 'detail', 'quality', 'geometry_file_format', 'material'],
    native: 'skills.compileBlueprint (primitivos nativos + ruído por seed)',
    capability(params) {
      if (typeof params.prompt !== 'string' || params.prompt.trim() === '') {
        return { ok: false, reason: 'prompt ausente (form-schema exige prompt ou imagens)' };
      }
      const q = params.quality ?? params.detail ?? 'medium';
      if (!UPSTREAM_CONTRACT.quality.includes(q)) return { ok: false, reason: `quality '${q}' fora do contrato` };
      return { ok: true };
    },
    execute(params = {}) {
      const bp = compileBlueprint({
        name: params.name ?? 'SM_Hyper3D_Agent',
        prompt: params.prompt,
        seed: params.seed ?? 0,
        detail: QUALITY_TO_DETAIL[params.quality ?? params.detail ?? 'medium'] ?? 'medium',
      });
      const format = params.geometry_file_format ?? UPSTREAM_CONTRACT.default_geometry_file_format;
      if (format !== 'glb' && format !== 'gltf') {
        return { agent: 'rodin-text-to-3d', ok: true, deferred_format: format, note: 'nativo exporta glTF/GLB; usdz/fbx/obj/stl seguem pelo convert_model do SDK (opt-in)', ...bp };
      }
      return { agent: 'rodin-text-to-3d', ok: true, ...bp };
    },
  },
  {
    id: 'rodin-image-to-3d',
    source: 'DeemosTech/rodin3d-skills (image-to-3D até 5 imagens, condition_mode concat/fuse)',
    role: 'imagem(s) → malha — caminho nativo ingere por import_model do SDK',
    params: ['images', 'condition_mode', 'quality', 'TAPose'],
    native: 'sdk.image_to_model / multiview_to_model (provider nativo inproc)',
    capability(params) {
      const imgs = params.images;
      if (!Array.isArray(imgs) || imgs.length === 0) return { ok: false, reason: 'images ausente' };
      if (imgs.length > UPSTREAM_CONTRACT.max_images_per_task) {
        return { ok: false, reason: `máximo ${UPSTREAM_CONTRACT.max_images_per_task} imagens por tarefa (rodin3d-skills)` };
      }
      const cm = params.condition_mode ?? 'concat';
      if (!UPSTREAM_CONTRACT.condition_mode.includes(cm)) return { ok: false, reason: `condition_mode '${cm}' fora do contrato` };
      return { ok: true };
    },
    execute(params = {}, ctx = {}) {
      const client = ctx.client;
      if (!client?.image_to_model) return { agent: 'rodin-image-to-3d', ok: false, reason: 'client nativo não injetado (execute com ctx.client = createClient())' };
      const task = client.image_to_model(params.images, { condition_mode: params.condition_mode ?? 'concat', TAPose: params.TAPose === true });
      return { agent: 'rodin-image-to-3d', ok: true, taskId: task.task_id ?? null, task };
    },
  },
  {
    id: 'rodin-rigging',
    source: 'DeemosTech/rodin3d-skills + hyper3d-cli (rodinGenerateRigging/RiggingRetarget)',
    role: 'rig biped + retarget de animação — 20 juntas Mixamo-compatible (R2)',
    params: ['taskId', 'rig_type', 'animation'],
    native: 'sdk.check_riggable → rig_model → retarget_animation (grafo do pipeline E2E)',
    capability(params) {
      if (!params.taskId) return { ok: false, reason: 'taskId do modelo base ausente' };
      return { ok: true };
    },
    execute(params = {}, ctx = {}) {
      const client = ctx.client;
      if (!client?.rig_model) return { agent: 'rodin-rigging', ok: false, reason: 'client nativo não injetado' };
      const rigCheck = client.check_riggable(params.taskId);
      const rig = client.rig_model(params.taskId, { rig_type: params.rig_type ?? 'biped' });
      const retarget = params.animation ? client.retarget_animation(rig.task_id ?? params.taskId, params.animation, { bake_animation: true }) : null;
      return { agent: 'rodin-rigging', ok: true, rigCheck, rig, retarget };
    },
  },
  {
    id: 'rodin-agentic-e2e',
    source: 'hyper3d-cli (rodinGenerateAgentic) → grafo E2E nativo de 12 nós',
    role: 'pipeline agêntico completo: modelagem→textura→rig→live action→export→miner→fabric',
    params: ['prompt', 'animation', 'detail', 'shot', 'frames', 'fps'],
    native: 'pipeline.runLiveActionPipeline (12 nós, 7 níveis, PoW FTOK, x122)',
    capability(params) {
      if (typeof params.prompt !== 'string' || params.prompt.trim() === '') return { ok: false, reason: 'prompt ausente' };
      return { ok: true };
    },
    execute(params = {}, ctx = {}) {
      // o pipeline E2E é o caminho pesado (SDK completo) — delegado, nunca inline
      return {
        agent: 'rodin-agentic-e2e',
        ok: true,
        dispatched: 'runLiveActionPipeline',
        spec: { prompt: params.prompt, animation: params.animation ?? 'preset:walk', detail: params.detail ?? 'medium' },
        note: ctx.executeE2E === true ? undefined : 'execução completa via pipeline.runLiveActionPipeline(spec) — fora do gate rápido por custo de forja',
      };
    },
  },
  {
    id: 'rodin-polygen',
    source: 'hyper3d-cli (rodinGeneratePolygen)',
    role: 'lowpoly paramétrico — decimador nativo com face_limit',
    params: ['taskId', 'face_limit'],
    native: 'sdk.smart_lowpoly (face_limit) / studio skills.decimate (busca binária)',
    capability(params) {
      if (!params.taskId && params.positions === undefined) return { ok: false, reason: 'taskId ou positions ausentes' };
      if (params.face_limit !== undefined && (!Number.isInteger(params.face_limit) || params.face_limit < 8)) {
        return { ok: false, reason: 'face_limit precisa ser inteiro ≥ 8' };
      }
      return { ok: true };
    },
    execute(params = {}) {
      // caminho nativo direto: plano de LOD por face_limit (sem client)
      const limit = params.face_limit ?? 2000;
      const bp = compileBlueprint({ name: params.name ?? 'SM_Polygen', prompt: params.prompt ?? 'prop lowpoly', seed: params.seed ?? 0, detail: 'low', trisLod0: limit });
      return { agent: 'rodin-polygen', ok: true, faceLimit: limit, lodPlan: bp.lodPlan };
    },
  },
  {
    id: 'formesh-mesh-postprocess',
    source: 'Silentzx2/ForMesh3D (mesh_postprocess: LOD profiles → collision → bake → engine export)',
    role: 'pós-processo completo de malha: LODs, colisão UCX_, bake ORM e pacote de engine',
    params: ['buffer', 'name', 'targetTris'],
    native: 'studio optimizePlan + decimate + convenções 09-11 (UCX_/SM_/LOD_<n>) + packORM',
    capability(params) {
      if (!params.buffer) return { ok: false, reason: 'buffer do GLB ausente' };
      return { ok: true };
    },
    execute(params = {}) {
      const plan = optimizePlan({ buffer: params.buffer, name: params.name ?? 'asset', targetTris: params.targetTris ?? G100_BUDGETS.trisLod0 });
      // pacote de engine (padrão export_engine_package): LODs + colisão + bake + manifest
      const pkg = {
        lods: plan.recommendedLods,
        collision: { prefix: 'UCX_', method: 'convex hull por LOD', rule: 'convenção 09 (padrão UE)' },
        bake: packORM({ ao: 1, roughness: 0.75, metallic: 0.1, size: 4 }).format,
        engineProfiles: ['unreal-5.8', 'godot-4', 'three.js-web'],
        manifest: { name: params.name ?? 'asset', formats: UPSTREAM_CONTRACT.mesh_formats.slice(0, 2) },
      };
      return { agent: 'formesh-mesh-postprocess', ok: true, plan, package: pkg };
    },
  },
  {
    id: 'formesh-asset-ingest',
    source: 'Silentzx2/ForMesh3D (assets.py) + hyper3d-cli (upload-contract.ts)',
    role: 'ingestão de GLB externo: contrato de upload + auditoria G100 antes de montar cena',
    params: ['buffer', 'name', 'upload'],
    native: 'studio validateUpload + parseGlb + auditGlb (validar antes de montar)',
    capability(params) {
      if (!params.buffer) return { ok: false, reason: 'buffer ausente' };
      if (params.upload && params.upload.kind && params.upload.sizeBytes > UPSTREAM_CONTRACT.maxBytes[params.upload.kind]) {
        return { ok: false, reason: `upload excede o teto de ${params.upload.kind}` };
      }
      return { ok: true };
    },
    execute(params = {}) {
      let upload = null;
      if (params.upload) upload = validateUpload(params.upload);
      let audit;
      try {
        const { doc } = parseGlb(params.buffer);
        audit = auditGlb(params.buffer, { name: params.name ?? doc.asset?.generator ?? 'ingest' });
      } catch (err) {
        return { agent: 'formesh-asset-ingest', ok: false, reason: `GLB inválido: ${err.message ?? err}`, upload };
      }
      return { agent: 'formesh-asset-ingest', ok: audit.ok, upload, audit: { ok: audit.ok, errors: audit.errors, warns: audit.warns, stats: audit.stats } };
    },
  },
];

// Dispatcher com capability check (padrão check_*_capability do ForMesh3D):
// checar antes de executar — nunca montar cena de asset não validado.
export function listAgents() {
  return HYPER3D_AGENTS.map(({ id, source, role, params, native }) => ({ id, source, role, params, native }));
}

export function runAgent(id, params = {}, ctx = {}) {
  const agent = HYPER3D_AGENTS.find((a) => a.id === id);
  if (!agent) {
    throw new Error(`agente desconhecido: ${id} (disponíveis: ${HYPER3D_AGENTS.map((a) => a.id).join(', ')})`);
  }
  const cap = agent.capability(params);
  if (!cap.ok) {
    return { agent: id, ok: false, stage: 'capability_check', reason: cap.reason };
  }
  return agent.execute(params, ctx);
}
