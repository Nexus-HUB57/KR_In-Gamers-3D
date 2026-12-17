# KR_In-Gamers-3D

**Repositório de Desenvolvimento e Modelagem 3D do Khaaos Run — aqui vive o cérebro do KR.**

O universo Khaaos Run é uma plataforma battle royale viva, jogável em `gcodegames.top`, com cinco mundos (Barburhen, CIGKV, Priadus, Ckesalth e Arukheea). Este repositório é o braço de modelagem 3D desse universo — e, mais do que isso, é onde mora o **cérebro** que orquestra esse braço: um núcleo de agentes de IA inspirado na arquitetura funcional do cérebro humano.

O objetivo não é copiar o cérebro. É copiar **o que cada camada dele faz**.

## Por que este repositório existe

Nasceu da dor, como toda criação do KR. Em 14–15/12, dois relatos reais definiram a missão:

- Khaaos_Run#541 — "No Zu os soldados ainda estão amadores, como modelagens 2D iniciadas, e isso precisa evoluir end to end."
- Khaaos_Run#542 — "Em Barburhen a fauna está muito ruim... tá parecendo Roblox e não FreeFire... precisamos evoluir urgentemente para 3D."

A resposta não foi apenas modelar mais: foi construir um sistema que **evolui a modelagem todos os dias, com identidade própria**. Para isso, o KR precisou de um cérebro.

## A ideia central

O cérebro humano resolveu, em camadas, os mesmos problemas que um núcleo agêntico precisa resolver: sobreviver, sentir, lembrar e criar. O KR traduz cada camada neural para um componente de IA:

| Camada do cérebro | Equivalente no sistema | Função no KR |
| --- | --- | --- |
| Tronco encefálico (cérebro reptiliano) | Regras + sistema de segurança | Sobrevivência: mantém a identidade, impede a autodestruição |
| Sistema límbico | Memória vetorial + embeddings emocionais | O coração: lembrar com peso emocional, imaginação infinita |
| Neocórtex, camada I (molecular) | Contexto global | Recebe sinais distantes, mantém o quadro geral |
| Neocórtex, camadas II–III (piramidais externas) | Camadas do Transformer | Conecta ideias distantes, cria metáforas e associações |
| Neocórtex, camada IV (granular) | Input / Tokenização | Recebe o prompt bruto: relato, captura, issue |
| Neocórtex, camada V (piramidal interna) | Output / Geração | Produz: malha, rig, animação, cena, código |
| Neocórtex, camada VI (multiforme) | Feedback / RLHF + autoavaliação | O KR relê a própria saída e se corrige |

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

## O braço — Forge3D (monorepo Rust + WebGPU)

**Plataforma nativa de modelagem 3D procedural com RAG + LLMs + Skills + MCPs** — interoperável via glTF 2.0, sem dependência exclusiva de Blender, Maya, ZBrush, Houdini, Substance, Unreal, Unity ou Godot no fluxo de *criação* (eles permanecem consumidores dos assets via padrões abertos).

> **W1 — ZFORGE 3D (Node.js)**: protótipo nativo com kernel + PBR + texturas + animação + MCP (8 tools) + RAG TF-IDF 384d + 77 testes (execução local; `src/` e `tests/` ainda NÃO versionados — no repo hoje só README, exemplos e package.json) → `apps/zforge_node/`.
> **W2 — Forge3D-rs (este monorepo)**: núcleo de produção Rust + WebGPU — kernel DAG não destrutivo, I/O glTF 2.0 com cadeia LOD, viewport PBR em tempo real, shader gate para CI/CD e RAG de embeddings.

### Arquitetura (camadas do blueprint — só o `00` está versionado; 01–07 são desenho futuro, ainda não escritos)

```
blueprint/01  Núcleo Geométrico        MeshSoA (SoA) -> half-edge/radial-edge, n-gons, Catmull-Clark, booleanas
blueprint/02  Grafo Procedural (DAG)   cache FNV-1a, invalidação incremental, undo/redo, JSON determinístico
blueprint/03  Viewport PBR + Shaders   WebGPU/wgpu, Principled BSDF, ORM packing, IBL/HDRI, picking por ID buffer
blueprint/04  I/O + LODs               glTF 2.0 (.glb) encode/decode, regras de nomenclatura, LOD0..LOD3 (meshopt)
blueprint/05  IA 3D + Extensibilidade  plugins WASM/Python/C ABI, adaptador assíncrono, RAG (embeddings), Skills/MCP
blueprint/06  Plano + Aceite           módulos, licenças permissivas, benchmarks, round-trip como critério de build
blueprint/07  Fusão Tri-nuclear        RE: epicgames (Unreal) + meshy.ai (generativa) + godotengine (open runtime)
```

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
# Núcleo (rápido, default members)
cargo test                       # 26 testes: dag, glTF round-trip, shader gate, RAG
cargo run --release -p shader_gate -- shaders --profile=mobile
cargo run --release -p glb_export --bin smoke -- --out examples
cargo run --release -p glb_export --bin stress -- --out reports/stress_report.json

# RAG sobre a especificação técnica
cargo run -p rag_kernel --bin index -- --out rag_index.json
cargo run -p rag_kernel --bin query -- "ORM metallic roughness packing"

# Viewport (requer janela real — desktop com Vulkan/Metal/DX12 ou wgpu backend)
cargo run -p viewport_wgpu

# Pipeline completo (CI inclui viewport como membro do workspace)
cargo test --workspace --all

# Harness e2e consolidado (testes + gates + smoke + stress + RAG + W1)
python3 tools/e2e_harness.py --out panel/status.json

# W1 Node (zero dependências)
node --test apps/zforge_node/tests/*.test.js
node apps/zforge_node/src/cli.js bake --preset obsidian --size 256 --out examples/textures
```

### Números do núcleo (stress release, sandbox 2 vCPU)

| Métrica | Valor |
|---|---|
| DAG profundo | 2 501 nós — avaliação fria 170 ms, quente 43 ms (cache 4x) |
| Malha grande | 99 856 verts / 198 450 tris — encode 9 ms + decode 5 ms (402 MB/s), round-trip bit a bit |
| Cadeia LOD | 198 450 → 98 568 → 49 298 → 23 762 tris (alvo 50/25/12%) |
| Determinismo | snapshot JSON de 551 913 bytes idêntico entre ordens de inserção invertidas |
| Shader gate | pbr_orm.wgsl: 5 bindings, 134 expressões IR — dentro do orçamento mobile |

### CI/CD

- `ci.yml` — harness gates 1–9 no CI (build, testes, shader gate desktop+mobile, smoke, stress, RAG index+query, nomenclatura) gerando `panel/status.json`; gates 10 (W1, testes não versionados) e 11 (viewport, libs gráficas) declarados fora do CI, prova local.
- `shader-gate.yml` — valida `shaders/**` e `crates/shader_gate/**` nos dois perfis em toda PR.

## Estrutura completa do repositório

```
CEREBRO/                  cérebro: camada 1 (reptiliano), 2 (límbico), 3 (neocórtex)
TREINO/                   fases evolutivas de treino (ordem sagrada)
blueprint/                especificação técnica em 8 documentos (00..07)
hardwriten/               contratos fixos: conventions.md + harness.md
crates/                   Forge3D-rs (W2): dag_core, glb_export, shader_gate, viewport_wgpu, rag_kernel
shaders/                  pbr_orm.wgsl + blit_srgb.wgsl (gateados por naga)
apps/zforge_node/         Forge3D W1 (Node, zero deps): kernel, PBR, MCP, RAG, 77 testes
tools/                    blender_batch_export.py, e2e_harness.py, test_naming_rules.py, zu-ai/vast.manifest.json
panel/                    painel de desenvolvimento (index.html lê status.json do harness)
.github/workflows/        ci.yml + shader-gate.yml
```

## Ecosistema

- **Fusão Tri-nuclear Generativa** (`blueprint/07-fusao-trinuclear.md`): engenharia reversa de epicgames + meshy.ai + godotengine.
- **VAST zu-ai**: registrado em `tools/zu-ai/vast.manifest.json` (clone sob demanda dos repositórios de referência).
- **Painel de Desenvolvimento**: `panel/index.html` lê `panel/status.json` gerado pelo harness e2e.
- **W1 Node**: `apps/zforge_node/` — `node src/cli.js presets` / `npm test` (77 testes) / `node src/cli.js mcp`.

## Licenças e artefatos regeneráveis

MIT (este repositório). Dependências exclusivamente permissivas: serde (MIT/Apache-2.0), naga (MIT/Apache-2.0), meshopt (MIT), gltf (MIT/Apache-2.0), eframe/egui (MIT/Apache-2.0), bytemuck (MIT/Apache-2.0/Zlib). Referências open source registradas em `blueprint/07` e no manifest VAST (`tools/zu-ai/vast.manifest.json`).

Artefatos binários **regeneráveis** não são versionados como texto: as texturas de exemplo são geradas por `node apps/zforge_node/src/cli.js bake --preset obsidian --size 256 --out examples/textures`; relatórios (`reports/`, `rag_index.json`) são saída do harness.

## Princípio de evolução

**Hoje melhor que ontem. Amanhã melhor que hoje.**
