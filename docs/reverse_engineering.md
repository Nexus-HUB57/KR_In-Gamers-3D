# Engenharia Reversa das Referências → Forge3D Studio

> Fontes analisadas (clonadas e lidas linha a linha em 2026-12-23):
> `Hyper3D/hyper3d` · `Hyper3D/hyper3d-envmapgen` · `DeemosTech/rodin3d-skills`
> · `DeemosTech/ChatAvatarImportTool-Omni`. Cada seção documenta o que a
> referência FAZ e o que a Studio reproduz nativamente (regra do CÉREBRO:
> copiar o que cada camada faz, não o código do vendor).

## 1. Hyper3D/hyper3d — renderer WebGL (TypeScript)

**O que é:** plugin/renderer 3D de navegador (WebGL 1/2) com pipeline de
PBR completo — sombras suaves, reflexos, HDR.

**Algoritmos extraídos:**

| Componente na ref | Arquivo | O que faz | Tradução na Studio |
|---|---|---|---|
| PoissonDiskSampler | `src/renderer/utils/PoissonDiskSampler.ts` | Tabela pré-computada de 256 pontos Poisson (coords fixas) para jitter estocástico sem clumping | `src/studio/poisson.mjs` — Bridson (2007) gerado nativamente por seed com `mulberry32` do repo; qualquer densidade, determinístico |
| ScreenSpaceSoftShadowFilter | `src/renderer/render/ScreenSpaceSoftShadowFilter.ts` | Penumbra suave por amostragem Poisson no espaço de tela | Receita `hdri-lighting-recipe` gera as direções que alimentam rigs de sombra suave |
| HdrDemosaicFilter / ReflectionRenderer | `src/renderer/render/` | Tratamento HDR e reflexos planos | Mapeamento roughness→σ do prefilter de envmap (cobre o mesmo papel por mip) |
| MaterialManager / TextureManager | `src/renderer/render/` | Cache e pooling de materiais/texturas | Contrato de **1 material por prop** (regra 10) + pooling já feito no loader do jogo (`assets3d.js` memoiza) |

**Parâmetros notáveis:** a tabela Poisson usa amostras no quadrado [-1.2, 1.2]
com espaçamento ~0.28 (densidade uniforme garantida a olho, não por
algoritmo) — a Studio troca a tabela fixa por geração algorítmica, mantendo a
propriedade testada de distância mínima.

## 2. Hyper3D/hyper3d-envmapgen — prefilter de envmap (Rust)

**O que é:** biblioteca (yvt, 2017) de **prefiltering** de environment maps
para PBR — o "linear-time approximate spherical Gaussian blur" (LTASG).

**Algoritmo extraído (`rust/src/ltasgblur.rs`):**

- Kernel gaussiano: `v[i] = exp(-0.5 · (i / σ)²)`, normalizado pela soma
  (linhas 23–30). **Copiado fielmente** em `src/studio/envmap.mjs::gaussianKernel`.
- Cubemap em 6 faces (PX, NX, PY, NY, PZ, NZ) — mesma ordem glTF/DDS
  (`rust/src/cubemap.rs::CubeFace`).
- Tempo linear: passes separáveis (horizontal → vertical) em vez de kernel 2D.
  A Studio usa a mesma separabilidade por face (com wrap nas bordas); a
  diferença (LTASG usa espaço tangente por texel) é **declarada no cabeçalho
  do módulo** — para receita de rig de luz o contrato testado é energia
  preservada + determinismo, e é o que os gates cobram.

**Parâmetros mapeados:** σ por roughness (`roughnessToSigma`: σ = r²·maxSigma,
piso 0.5), raio = ⌈3σ⌉ (99,7% da gaussiana), mips em degraus
[0, 0.25, 0.5, 0.75, 1].

## 3. DeemosTech/rodin3d-skills — formato de skills

**O que é:** pacote de skill para agentes (Claude/marketplace) que opera a
API Rodin Gen-2.5 (text/image-to-3D).

**Formato extraído (`skills/rodin3d-skill/SKILL.md`):**

- Frontmatter YAML: `name`, `description`, `metadata` (author, version,
  tags, documentation).
- Corpo com seções: Overview → Quick Start → Core Concepts → Parameter
  Reference (tabelas) → Usage Recipes → Error Handling → Security →
  Version Compatibility.

**O que a Studio copia e o que troca:**

| Rodin (vendor) | Forge3D Studio (nativo) |
|---|---|
| Tiers de geração (Extreme-Low…Extreme-High, créditos) | `detail` low/medium/high mapeado em subdivisão da icosfera — sem crédito, sem fila |
| `quality` (60k…1M faces) → LOD por interpolação no servidor | `lodRatios` [1, .5, .25, .12] da regra 10 aplicados pelo decimador local (busca binária no `cellSize`) |
| `material: PBR/Shaded/All` | `packORM` (R=AO, G=Rough, B=Metallic) + `orm_factors` do `pbr_orm.wgsl` |
| Polling de task + download expirável (10 min) | `compileBlueprint` devolve glTF base64 imediato, determinístico por seed |
| `seed` 0–65535 | `seed` int32 via `mulberry32` — mesma seed = mesmos bytes |
| API key (free `vibecoding` / produção) | **zero chave, zero rede** — o `fetch` é proibido por construção no grafo |

Os 4 pacotes em `skills/` seguem o mesmo esqueleto de seções (lintado por
`listSkills()` e pelo gate `skills_lint`).

## 4. DeemosTech/ChatAvatarImportTool-Omni — ingestão de asset no motor

**O que é:** extensão Omniverse (Python/PySide6) que importa avatares do
ChatAvatar na cena com material/texturas corretas.

**Padrões extraídos (`exts/deemos.chatavatar.import_tool/…/web_funcs.py`):**

- Conexão HTTP(S) com context manager e download do pacote do asset antes de
  montar a cena (`import_pack(model_path, obj_name, texture_paths, …)`) —
  **validação antes da montagem**.
- Opções de pack (DEFAULT/BLEND/4K/2K, rigged, tex) viram seleção explícita
  na UI — o que entra na cena é sempre declarado.

**Tradução na Studio:** o auditor `src/studio/audit.mjs` é esse "validar
antes de montar" formalizado: nenhum GLB entra no jogo sem passar pelo
contrato (nomenclatura `SM_`/`UCX_`/`SK_`, cadeia LOD, ORM, pivô). O MCP
`forge-asset-mcp` expõe a inspeção/auditoria como tool — o papel da UI do
plugin, em protocolo neutro. Fluxos de import legado (Blender,
`tools/blender_batch_export.py`) continuam permitidos **só para acervo
antigo** (regra 17).

## 5. O fluxo end-to-end do ecossistema (prompt → grafo → GLB → UE5)

```
prompt/relato (issue, brief)
   │
   ▼  orx-cortex-input (tokeniza) ── orx-planner (grafo DAG, metáforas)
BLUEPRINT declarativo {name SM_, prompt, seed, detail, material}
   │  skill blueprint-to-scene (src/studio/skills.mjs::compileBlueprint)
   ▼
CENA NATIVA ─ generateMesh (primitivos + ruído por seed, arquétipo detectado)
   │           vertexNormals → assembleGltf (buffer alinhado 4 bytes, min/max POSITION)
   │           lodPlan: decimate + busca binária → LOD0..3 monotônico (G100)
   ▼
GLB forge3d-glb-export 2.0 ─ 1 material, PNG 512² embutida, nós SM_<Nome>_LOD<n>
   │                          só LOD0 na cena (contrato do loader)
   ▼
GATE STUDIO ─ scripts/studio-validate.mjs (6 gates) + reports/audit_report.json
   │          espelha o teste do jogo game-runtime/test/forge3d-barril-cigkv.test.js
   ▼
CAMADA WEB (hoje, ao vivo) ─ game-runtime/public/assets/models/<nome>.glb
   │  assets3d.js: GLB_MODELS {barrel, tank, hummer} → GLTFLoader → instância
   │  barrelLod3d.js: nós *_LOD<n> fora da cena → campo instanciado por distância
   │  Prova de integridade: sha256(SM_Barril_CIGKV.glb) == sha256(barrel.glb)
   ▼
CAMADA UE5 (cook pendente do runner licenciado — README do jogo)
   ▼  convenções 09-11: prefixos UCX_/SM_/SK_, LOD_<n>, UV1 lightmap
Intake determinístico (asset_import_report.json: 67 assets, 100% PASS) +
generate_species_abilities.py (48 abilities → C++/GAS + DataTable + GE manifest)
   ▼
.uasset/.umap finais exigem import/cook no editor UE 5.8
```

**Evidências de integração verificadas em 2026-12-23:**

1. `sha256(SM_Barril_CIGKV.glb)` = `58675eae2877862b…` = `sha256(barrel.glb)`
   do jogo — o asset da Forge entra **byte a byte idêntico**.
2. `assets3d.js` trata `barrel`, `tank`, `hummer` como GLB-first com fallback
   procedural — zero regressão visual se o asset faltar.
3. O teste G100 do jogo (≤ 2000 tris, 1 material, 512², LOD monotônico) é o
   MESMO contrato do gate `game_contract` da Studio — duplicação proposital
   dos dois lados do gate (convenções, cabeçalho).

## 6. Bibliotecas e ferramentas por camada

| Camada | Ferramenta da Studio | Origem (RE) |
|---|---|---|
| Prefilter envmap | `src/studio/envmap.mjs` | hyper3d-envmapgen (LTASG) |
| Amostragem | `src/studio/poisson.mjs` | hyper3d (PoissonDiskSampler) |
| Skills | `skills/*/SKILL.md` + `src/studio/skills.mjs` | rodin3d-skills (formato) |
| Ingestão/validação | `src/studio/audit.mjs` | ChatAvatarImportTool-Omni (validar antes de montar) + convenções 9-17 |
| MCP | `src/mcp/server.mjs` + `mcp/forge-*.mjs` | protocolo do W1 (apps/zforge_node) — 3 servidores planejados no README, agora implementados |
| Gate/harness | `scripts/studio-validate.mjs` | hardwriten/harness.md (gates executáveis, exit 0/1, artefato de prova) |
| Painel | `panel/studio.html` + `panel/studio_status.json` | hardwriten/aprendizados.md ("número sem status gerado é narrativa") |
