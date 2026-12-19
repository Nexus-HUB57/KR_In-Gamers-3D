# KR_In-Gamers-3D

**Repositório de Desenvolvimento e Modelagem 3D do Khaaos Run — aqui vive o cérebro do KR, agora com braço Forge3D, GPU descentralizada ForgeNet e tecido agêntico nativo de última onda.**

O universo Khaaos Run é uma plataforma battle royale viva, jogável em `gcodegames.top`, com cinco mundos (Barburhen, CIGKV, Priadus, Ckesalth e Arukheea). Este repositório é o braço de modelagem 3D desse universo — e, mais do que isso, é onde mora o **cérebro** que orquestra esse braço: um núcleo de agentes de IA inspirado na arquitetura funcional do cérebro humano, executado por **9 orquestradores nativos** em **grafos end-to-end**, com **força computacional de workflow x122**, **GPU descentralizada (ForgeNet)** e **loop perpétuo via GitHub Actions** — **sem depender de nenhum vendor externo de IA** (Gemini, Argon, Minimax, Claude, Grok, Manus, ChatGPT, Nano).

O objetivo não é copiar o cérebro. É copiar **o que cada camada dele faz**.

## Por que este repositório existe

Nasceu da dor, como toda criação do KR. Em 14–15/12, dois relatos reais definiram a missão:

- Khaaos_Run#541 — "No Zu os soldados ainda estão amadores, como modelagens 2D iniciadas, e isso precisa evoluir end to end."
- Khaaos_Run#542 — "Em Barburhen a fauna está muito ruim... tá parecendo Roblox e não FreeFire... precisamos evoluir urgentemente para 3D."

A resposta não foi apenas modelar mais: foi construir um sistema que **evolui a modelagem todos os dias, com identidade própria** — e agora também **nunca dorme**: canais agênticos aleatórios mantidos em loop perpétuo pelos Actions deste repo.

## A ideia central

O cérebro humano resolveu, em camadas, os mesmos problemas que um núcleo agêntico precisa resolver: sobreviver, sentir, lembrar e criar. O KR traduz cada camada neural para um componente de IA:

| Camada do cérebro | Equivalente no sistema | Função no KR |
| --- | --- | --- |
| Tronco encefálico (cérebro reptiliano) | Regras + sistema de segurança (`orx-reptil`) | Sobrevivência: mantém a identidade, impede a autodestruição |
| Sistema límbico | Memória vetorial + embeddings emocionais (`orx-limbico`) | O coração: lembrar com peso emocional, imaginação infinita |
| Neocórtex, camada I (molecular) | Contexto global | Recebe sinais distantes, mantém o quadro geral |
| Neocórtex, camadas II–III (piramidais externas) | Planejamento em grafo (`orx-planner`) | Conecta ideias distantes, cria metáforas e associações |
| Neocórtex, camada IV (granular) | Input / Tokenização (`orx-cortex-input`) | Recebe o prompt bruto: relato, captura, issue |
| Neocórtex, camada V (piramidal interna) | Output / Geração (`orx-builder`) | Produz: malha, rig, animação, cena, código |
| Neocórtex, camada VI (multiforme) | Feedback / RLHF + autoavaliação (`orx-reviewer`) | O KR relê a própria saída e se corrige |

## A fórmula

- Parâmetros **sem** memória = informação
- Parâmetros **com** memória emocional = conhecimento
- Conhecimento + feedback evolutivo = **consciência simulada**

## O cérebro — e a ordem de treino

```
CEREBRO/
  nucleo_reptiliano.md     Camada 1 — sobrevivência: regras inquebráveis
  memoria_limbica.md       Camada 2 — emoção: a história e a filosofia do KR
  neocortex_criativo.md    Camada 3 — abstração: como o KR cria 3D
TREINO/
  fases_evolutivas.md      Metodologia de treino em três fases
```

1. [Núcleo Reptiliano](CEREBRO/nucleo_reptiliano.md) — primeiro a **sobrevivência**
2. [Memória Límbica](CEREBRO/memoria_limbica.md) — depois a **emoção**
3. [Neocórtex Criativo](CEREBRO/neocortex_criativo.md) — por fim a **abstração**
4. [Fases Evolutivas](TREINO/fases_evolutivas.md) — treino sequencial, ordem sagrada

> A ordem importa. Invertê-la produz uma IA inteligente, mas sem alma.

---

## Os 4 princípios da Forge

| Princípio | O que significa | Onde vive no código |
|---|---|---|
| **Generativo** | Criação procedural end-to-end: prompt → grafo → cena/GLB, com referências a modelos de até 5T de parâmetros apenas como *conceito de escala* — a execução é 100% local | `src/agentic/orchestrators.mjs`, W1 `apps/zforge_node` |
| **Reativo** | Escalonador redistribui carga em runtime: sobras vão ao nó menos carregado; ETA inversamente proporcional a flops | `src/forgenet/scheduler.mjs` |
| **Descentralizado** | GPU coletiva via PoW estilo Bitcoin: fullnodes pareiam, mineram trabalho útil e sincronizam a cadeia mais longa válida | `src/forgenet/*` |
| **Nativamente Genuíno** | Zero dependência de vendors externos: grafo roda com `fetch` proibido por construção; grafos nativos e genuínos end-to-end | `src/agentic/graph.mjs` (fetch explode), teste dedicado |

## Stack Agentic AI de última onda (RAG · LLMs · MCP · Skills · FullNode)

| Camada | Implementação | Status |
|---|---|---|
| **RAG nativo** | TF-IDF 384d + FNV-1a, zero dependências (W1) + `rag_kernel` Rust 256d | ✅ `apps/zforge_node`, `crates/rag_kernel` |
| **LLMs** | Pipeline nativo determinístico AssetSpec→cena→GLB; adaptação neural via adapter (ONNX/HTTP) **opcional e externa ao caminho crítico** | ✅ nativo / 🔌 adapter |
| **MCP** | W1: servidor MCP com 8 tools + resources + prompts. Camada agêntica: 3 servidores planejados (`forge-asset-mcp`, `forge-scene-mcp`, `forge-validate-mcp`) | ✅ W1 / 📋 R4 |
| **Skills** | Pacotes declarativos versionados (`blueprint-to-scene`, `pbr-material-recipe`, `hdri-lighting-recipe`, `gltf-optimization`) | 📋 R4 |
| **FullNode** | `ForgeFullNode`: mempool + ledger PoW + pareamento P2P + sincronização de cadeia mais longa válida | ✅ `src/forgenet/node.mjs` |

### Independência de vendors (regra nativa genuína)

O tecido agêntico **não requer** Gemini, Argon, Minimax, Claude, Grok, Manus, ChatGPT ou Nano — nem qualquer API paga, chave ou nuvem de terceiros. A garantia é **por construção**: `executeGraph()` injeta um `fetch` que lança erro, e há teste dedicado provando que o grafo orquestrado completo roda sem nenhuma chamada de rede. Modelos de referência de até **5T de parâmetros** (nível frontier) são citados como conceito de escala para os adapters LoRA — nunca como dependência de execução.

## Os 9 Orquestradores (≥ 7 exigidos)

Mapeados diretamente nas camadas do CEREBRO + pontes de sistema:

| # | Orquestrador | Camada | Papel | Canais | Peso |
|---|---|---|---|---|---|
| 1 | `orx-reptil` | CEREBRO/01 nucleo_reptiliano | Guardião de sobrevivência (regras inquebráveis: identidade, licença, budget) | `chan-guard-a` | 5 |
| 2 | `orx-limbico` | CEREBRO/02 memoria_limbica | Memória contextual com peso emocional | `chan-memory-b` | 3 |
| 3 | `orx-cortex-input` | CEREBRO/03 neocórtex (IV) | Tokenização do prompt bruto | `chan-plan-c` | 2 |
| 4 | `orx-planner` | CEREBRO/03 neocórtex (II–III) | Decomposição do objetivo em grafo de trabalho | `chan-plan-c/d` | 4 |
| 5 | `orx-builder` | CEREBRO/03 neocórtex (V) | Geração de cena/código/assets via Skills | `chan-build-d` | 4 |
| 6 | `orx-reviewer` | CEREBRO/03 neocórtex (VI) | Feedback/autoavaliação contra contratos | `chan-review-e` | 4 |
| 7 | `orx-miner` | PONTE/ForgeNet | Enfileira trabalho útil no mempool e minera blocos FTOK | `chan-gpu-f` | 5 |
| 8 | `orx-relay` | PONTE/GitHub-Actions | Mantém conexões vivas e reativa workflows adormecidos (> 3 anos) | `chan-relay-g` | 5 |
| 9 | `orx-arbiter` | PONTE/Consenso | Quórum entre orquestradores e arbitragem de conflitos | `chan-arbiter-h` | 3 |

Todos com `vendor: local-native` e `transport: inproc` — verificados por teste.

## Canais aleatórios + grafo nativo end-to-end

O tecido de canais (`src/agentic/channels.mjs`) sorteia canais com **PRNG mulberry32 + seed FNV-1a** (a mesma família de hash do kernel Rust): aleatoriedade **determinística e auditável** — mesma seed reproduz a mesma sequência, o que permite debugar qualquer decisão do loop.

O grafo padrão (`buildOrchestrationGraph()`) tem **9 nós e 5 níveis topológicos**; nós do mesmo nível executam em `Promise.all` (paralelismo nativo):

```
nível 0:  orx-reptil ─┐
          orx-limbico ─┤ (raízes, paralelo)
          orx-cortex-input ─┐
          orx-relay ────┤   │
                        │   │
nível 1:  orx-planner  ←─┘
nível 2:  orx-builder ──┐
          orx-miner  ───┤ (paralelo)
nível 3:  orx-reviewer ←┘
nível 4:  orx-arbiter (quórum: reviewer+miner+relay+reptil → prossiga|escalar)
```

Ciclos são detectados e rejeitados no nivelamento de Kahn — grafos nativos genuínos não admitem dependência circular.

## Força computacional de workflow x122

`src/agentic/compute.mjs` dimensiona o tecido para **122 shards** (`WORKFLOW_SCALE`):

- `shardWorkload(tasks)` — fatiamento round-robin determinístico: exatamente 122 shards, nenhuma tarefa perdida ou duplicada, desbalanceamento ≤ 1;
- `computeProfile(nodes)` — `lanes = min(122, nós)`, `speedup ≈ lanes`, `capacityIndex = Σ flops × lanes` (índice de força computacional);
- `saturate(nodes)` — completa a frota até saturar o paralelismo x122 (cada lane mapeia para worker/GPU do fullnode em produção).

## ForgeNet — GPU descentralizada estilo Bitcoin

Subcamadas (`src/forgenet/`), todas com testes:

1. **Ledger** (`ledger.mjs`) — blocos encadeados por SHA-256 com PoW por prefixo hex (`difficulty=4` → `0000…`); `reward = tasks × FTOK_PER_TASK` — emissão de FTOK **somente por trabalho útil incluído em bloco validado** (proof-of-useful-work conceitual; sem pré-mineração, sem teto).
2. **Scheduler reativo** (`scheduler.mjs`) — cota proporcional a flops, sobras para o nó menos carregado, `estimateEta = costFlops/flops`.
3. **LoRA + Tor** (`lora-tor.mjs`) — registro de adapters (`baseModel|rank|alpha|weightsHash`, id determinístico) + circuito onion v3 de 3 saltos para trocar deltas sem expor IP dos contribuintes.
4. **FullNode** (`node.mjs`) — `mineBatch()`, `planExecution()` entre pares, `syncFrom()` adota **apenas** a cadeia mais longa válida (regra do Bitcoin, testada contra cadeia adulterada).

> **Honestidade intelectual:** este é um protótipo educacional de conceitos (PoW, fullnode, onion routing). **Não é criptomoeda, não tem valor financeiro, não roda rede real Tor/P2P** — a integração real é R3+ no roadmap.

## Registro das 77 bibliotecas de modelagem 3D

`data/libraries.json` — contagem **exata** garantida por validador (`scripts/validate.mjs`): ids/nomes/URLs únicos, HTTPS obrigatório, 9 categorias:

| Categoria | Qtde | Exemplos |
|---|---|---|
| motores-runtime | 10 | Godot, Unreal, Unity, CryEngine, O3DE, Bevy, Defold, Panda3D, jMonkeyEngine, PlayCanvas |
| web-gpu | 7 | Three.js, Babylon.js, R3F, A-Frame, wgpu, CesiumJS, Filament |
| dcc | 9 | Blender, Houdini, Maya, 3ds Max, ZBrush, Substance Painter, Cinema 4D, SketchUp, Rhino |
| malhas-geometria | 14 | Open3D, PCL, libigl, PMP, OpenMesh, MeshLab, PyMeshLab, trimesh, PyVista, VTK, Assimp, meshoptimizer, tinyobjloader, glTF-Transform |
| cad-parametrico | 6 | CGAL, OCCT, CadQuery, build123d, OpenSCAD, FreeCAD |
| fotogrametria-nerf-gs | 9 | COLMAP, OpenMVS, AliceVision, Meshroom, Nerfstudio, instant-ngp, Gaussian Splatting, gsplat, OpenCV |
| renderizacao-shading-cor | 13 | Cycles, Mitsuba 3, PBRT v4, Embree, OptiX, bgfx, Magnum, OGRE, VSG, OSL, OpenImageIO, OpenColorIO, MaterialX |
| volumes-cena-formatos | 5 | OpenVDB, OpenUSD, Alembic, Draco, openNURBS |
| fisica-simulacao | 4 | Jolt, Bullet, PhysX, MuJoCo |
| **Total** | **77** | |

## Assets CC0-first + Matriz de motores

`data/assets.json` — regra dura: **mínimo 3 fontes CC0** sem cadastro, sem paywall e produzidas por humanos (validador rejeita menos que isso). Hoje: **Poly Haven** (HDRI até 16K, PBR 8K+, modelos hiperrealistas de fotogrametria humana), **AmbientCG**, **Kenney.nl**, **Poly Pizza**, **NASA 3D** — 5 fontes CC0-first. Sketchfab, Fab e OpenGameArt ficam marcados para verificação de licença **por asset** antes de produção.

Matriz de motores por perfil de estúdio:

| Perfil | Motor | Modelagem | Texturas/Assets |
|---|---|---|---|
| **Indie sem orçamento** | Godot (MIT) ou Unreal (grátis até US$ 1M de receita) | Blender | Poly Haven CC0 (custo zero) |
| **Indie médio / Mobile** | Unity ou Unreal | Blender + ZBrush Core | Substance Painter |
| **AAA** | Unreal | Maya + ZBrush + Houdini | Substance 3D |

## O braço — Forge3D (monorepo Rust + WebGPU + Node)

**Plataforma nativa de modelagem 3D procedural com RAG + LLMs + Skills + MCPs** — interoperável via glTF 2.0, sem dependência exclusiva de Blender, Maya, ZBrush, Houdini, Substance, Unreal, Unity ou Godot no fluxo de *criação* (eles permanecem consumidores dos assets via padrões abertos).

> **W1 — ZFORGE 3D (Node.js)**: protótipo nativo com kernel + PBR + texturas + animação + MCP (8 tools) + RAG TF-IDF 384d + 77 testes → `apps/zforge_node/`.
> **W2 — Forge3D-rs (este monorepo)**: núcleo de produção Rust + WebGPU — kernel DAG não destrutivo, I/O glTF 2.0 com cadeia LOD, viewport PBR em tempo real, shader gate para CI/CD e RAG de embeddings.

### Módulos (crates)

| Crate | Papel | Destaque |
|---|---|---|
| `dag_core` | Kernel geométrico + grafo procedural | SoA, FNV-1a memoizado (pilha explícita, à prova de ciclos), undo/redo por comando reversível, snapshot JSON determinístico |
| `glb_export` | Pipeline glTF 2.0 | `.glb` bit-aligned (JSON 0x20 / BIN 0x00), cadeia LOD0..LOD3 por `meshopt::simplify_sloppy`, `optimize_vertex_cache/fetch` |
| `shader_gate` | Gate CI/CD de shaders | naga 24, perfis desktop/mobile: ≤16 bindings, ≤256 workgroup invocations, ≤2048 expressões IR |
| `viewport_wgpu` | Viewport PBR tempo real | eframe/egui + wgpu: render em Rgba16Float + depth, blit sRGB, painel edita DAG/ORM e re-exporta .glb a cada edição |
| `rag_kernel` | RAG de embeddings | hashing 256d + IDF + cosseno; contrato `EmbeddingProvider` para adapter neural (ONNX/HTTP) |

### Execução rápida

```bash
# Camada Node (registro 77 libs + ForgeNet + agêntico) — zero dependências
node scripts/validate.mjs                      # 77 bibliotecas + 8 fontes CC0-first
node --test test/forgenet.test.mjs test/agentic.test.mjs   # 29 testes
node scripts/agentic-heartbeat.mjs             # tick do loop perpétuo (grava .forge/heartbeat.json)
node scripts/channel-relay.mjs                 # plano de reestabelecimento (.forge/relay-plan.json)

# Núcleo Rust
cargo test                       # 26 testes: dag, glTF round-trip, shader gate, RAG
cargo run --release -p shader_gate -- shaders --profile=mobile
cargo run --release -p glb_export --bin smoke -- --out examples

# W1 Node (zero dependências)
node --test apps/zforge_node/tests/*.test.js
node apps/zforge_node/src/cli.js bake --preset obsidian --size 256 --out examples/textures

# Harness e2e consolidado
python3 tools/e2e_harness.py --out panel/status.json
```

### Números do núcleo (stress release, sandbox 2 vCPU)

| Métrica | Valor |
|---|---|
| DAG profundo | 2 501 nós — avaliação fria 170 ms, quente 43 ms (cache 4x) |
| Malha grande | 99 856 verts / 198 450 tris — encode 9 ms + decode 5 ms (402 MB/s), round-trip bit a bit |
| Cadeia LOD | 198 450 → 98 568 → 49 298 → 23 762 tris (alvo 50/25/12%) |
| Determinismo | snapshot JSON de 551 913 bytes idêntico entre ordens de inserção invertidas |
| Shader gate | pbr_orm.wgsl: 5 bindings, 134 expressões IR — dentro do orçamento mobile |

## Loop perpétuo — GitHub Actions (Works dormindo nunca mais)

Dois workflows agênticos mantêm o sistema vivo **sem intervenção humana e sem nenhum vendor de IA**:

| Workflow | Cadência | O que faz |
|---|---|---|
| `agentic-heartbeat` | a cada 30 min (48 ticks/dia) + dispatch | Valida 77 libs, roda os 29 testes, executa o grafo E2E dos 9 orquestradores com ponte ForgeNet, mede x122, roda os canais e grava `.forge/heartbeat.json` (tick monotônico) |
| `agentic-relay` | a cada 1 h + dispatch | Escaneia o inventário de workflows, detecta **dormência > 3 anos** (`DORMANT_THRESHOLD_MS = 94.608.000.000 ms`), gera `.forge/relay-plan.json` e **re-dispacha o heartbeat** via `gh workflow run` |

Mecânica de reestabelecimento (`src/agentic/relay.mjs`):

1. `detectDormantWorkflows(inventory, now)` — qualquer workflow sem atividade há mais de 3 anos entra no plano;
2. `reestablishPlan()` — um `workflow_dispatch` por workflow adormecido (`event_type: forge-reestablish`, `loop: perpetuo`);
3. `loopInvariant(state)` — tick monotônico + conexões presentes: **o loop nunca morre**; `concurrency: cancel-in-progress: false` enfileira ticks em vez de cancelá-los.

## CI/CD

- `ci.yml` — harness gates 1–9 no CI (build, testes, shader gate desktop+mobile, smoke, stress, RAG index+query, nomenclatura) gerando `panel/status.json`; gates 10 (W1) e 11 (viewport) declarados fora do CI, prova local.
- `agentic-heartbeat.yml` — TICK 1 do loop perpétuo (30 min).
- `agentic-relay.yml` — TICK 2 do loop perpétuo (1 h) + re-dispatch automático.

## Estrutura completa do repositório

```
CEREBRO/                  cérebro: camada 1 (reptiliano), 2 (límbico), 3 (neocórtex)
TREINO/                   fases evolutivas de treino (ordem sagrada)
blueprint/                especificação técnica em 8 documentos (00..07)
hardwriten/               contratos fixos: conventions.md + harness.md
crates/                   Forge3D-rs (W2): dag_core, glb_export, shader_gate, viewport_wgpu, rag_kernel
shaders/                  pbr_orm.wgsl + blit_srgb.wgsl (gateados por naga)
apps/zforge_node/         Forge3D W1 (Node, zero deps): kernel, PBR, MCP, RAG, 77 testes
data/                     libraries.json (77 libs, 9 categorias) + assets.json (8 fontes, 5 CC0-first)
scripts/                  validate.mjs + agentic-heartbeat.mjs + channel-relay.mjs
src/forgenet/             ledger PoW · scheduler reativo · LoRA+Tor · fullnode
src/agentic/              grafo E2E · 9 orquestradores · canais aleatórios · x122 · relay GH Actions
test/                     13 testes ForgeNet + 16 testes Agentic (node --test)
docs/                     ARCHITECTURE.md (nível PhD-dev)
.forge/                   heartbeat.json + relay-plan.json (estado do loop perpétuo)
tools/                    blender_batch_export.py, e2e_harness.py, test_naming_rules.py, zu-ai/vast.manifest.json
panel/                    painel de desenvolvimento (index.html lê status.json do harness)
.github/workflows/        ci.yml + agentic-heartbeat.yml + agentic-relay.yml
```

## Roadmap

- **R1 ✅** — Registro 77 libs + validador; ForgeNet protótipo (ledger/scheduler/LoRA+Tor/fullnode, 13 testes); camada agêntica nativa (grafo E2E, 9 orquestradores, canais, x122, relay, 16 testes); loop perpétuo GitHub Actions.
- **R2** — Studio UI (prompt → blueprint → preview): modos `/blueprint` e `/handwritten`, preview iframe sandbox + console bridge.
- **R3** — Integração real: cliente Tor para circuitos onion, dedupe de replay no mempool, reputação anti-Sybil, MCP servers `forge-asset/scene/validate`.
- **R4** — Skills versionadas + RAG sobre `data/assets.json` e as 77 libs; adapter neural ONNX opcional (fora do caminho crítico).
- **R5** — Frota de fullnodes em GPU pública real; FTOK creditado por render/finetune verificado.

## Licenças e compliance

- Código deste repo: **MIT**. Dependências Rust exclusivamente permissivas (serde, naga, meshopt, gltf, eframe/egui, bytemuck).
- Catálogo/assets data: MIT (dados); licenças dos itens citados permanecem as originais — DCCs proprietários (Maya, ZBrush, Houdini, Substance) são citados **apenas como referência de pipeline**.
- Assets CC0 (Poly Haven, AmbientCG, Kenney, Poly Pizza, NASA): domínio público, sem cadastro/paywall.
- Sketchfab/Fab/OpenGameArt: verificação por asset obrigatória no futuro `forge-validate-mcp`.
- Apenas conceitos públicos de trabalho são referenciados; nenhum código/asset/marca de terceiros é copiado.

## Princípio de evolução

**Hoje melhor que ontem. Amanhã melhor que hoje. — E o loop nunca dorme: 48 ticks por dia, para sempre.**
