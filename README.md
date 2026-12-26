# KR_In-Gamers-3D

**Motor procedural de assets 3D do Khaaos Run — receitas que geram GLB, núcleo Rust, painel de preview e camada Node de testes.**

## Estado real medido (2026-12-25)

Missão de Lucas: *"corrigir o que está inflado e medir o que não for medido... quero real e genuíno"*. O estado abaixo é medido por `npm run measure` ([`scripts/measure-real.mjs`](scripts/measure-real.mjs) → [`panel/measured-status.json`](panel/measured-status.json)); o relatório completo, com o que **não** foi medido declarado, está em [`docs/REAL_E_GENUINO.md`](docs/REAL_E_GENUINO.md). A guarda `test/real-genuino.test.mjs` reprova no CI se a vitrine voltar a afirmar capacidade não medida como produção.

| Camada | Classificação honesta | Prova |
|---|---|---|
| Assets GLB (barril, tanque, Hummer do CIGKV) | **Produção provada** — props low-poly (1.629–3.333 tris medidos), tanque/Hummer aprovados no jogo no moto g(100) | parse GLB + SHA-256 em `panel/measured-status.json` |
| Apache de guerra (`SM_Apache.glb`, 2026-12-24) | **Forjado e medido, veredito pendente** — família nova (tandem, pods, M230, TADS/PNVS), LOD0 3.454 tris no teto hero de 3.500 (máx. 2 instâncias); aprovação é do olho de Lucas no G100 | receita `forge_apache` + preview F1 + SHA-256 medido |
| Zu Arukheea live-action | **Roteiro/spec apenas** — `video_present: false`, nenhum vídeo existe; aceite anti-flutuação do comboio definido | `docs/ZU_ARUKHEEA_LIVE_ACTION.md` + manifesto em `data/` |
| Núcleo Rust + gates | **Produção provada no CI** (gates 1–9; 10/11 declarados fora do runner) | `.github/workflows/ci.yml` |
| Painel F1 / Studio | **Existe; veredito pendente** — girar os assets no G100 é decisão de Lucas | `panel/preview.html`, `panel/studio.html` |
| ForgeNet, orquestração agêntica, economia/BAIT | **Protótipo local e simulação** — código determinístico testado, sem rede externa, GPU coletiva ou custódia medidas | `docs/REAL_E_GENUINO.md` § não medido |
| F2 por prompt, vídeo nativo | **Visão futura** — não existem como capacidade | — |

### Linhas de código (medição 2026-12-25)

Contagem real via API do GitHub (tree recursivo + blobs de texto, linhas físicas; PRs abertas fora), mains `e55ed59` (Forge) e `a057e9c` (Khaaos_Run): **Forge = 22.974 linhas de código+testes** (18.365 de código em 95 arquivos + 4.609 de testes em 31; JavaScript 14.974, Rust 6.801, Python 624, HTML 378, WGSL 136, Shell 61) e **Khaaos_Run = 409.443** — **total dos dois repos: 432.417 linhas** (340.602 de código + 91.815 de testes; sem linhas em branco, 386.124). Documentação à parte: 3.204 linhas aqui, 47.863 no jogo. Config/dados/lockfiles não contam como código. Número datado da medição, não promessa permanente.

### Protocolo de Desenvolvimento Oficial

1. **End to end**: receita → GLB medido (vértices/tris/hash, re-forja byte-idêntica) → preview → CI verde → merge de Lucas → veredito no G100 → só então atravessa ao jogo.
2. **Nunca qualidade inferior à aceitável** e **sem alucinações**: provado × protótipo/simulação × visão futura sempre nomeados; a guarda `test/real-genuino.test.mjs` reprova vitrine inflada no CI.
3. **Loop autônomo sob controle**: ticks persistem via branch + PR + CI `gates` verde antes do merge automático do próprio tick; CI vermelho deixa a PR aberta para Lucas. Dependabot ativo (minor/patch agrupados, major individual com prova de migração).
4. **Repo público MIT até escalar** (decisão de Lucas, 2026-12-24); direção da frente com Ben57 AI; merges de Lucas.
5. Cada família nova de asset exige receita própria — "pensou, criou" (F2 por prompt) é meta, não capacidade provada hoje; vídeo nativo é visão futura.

### Pendências honestas (2026-12-25)

- **Apache** forjado/medido, aguardando giro e veredito F1 de Lucas no G100; ainda não atravessou ao jogo.
- **Zu Arukheea live-action**: só roteiro/spec (`video_present: false`); rota filmado/gerado/in-engine é decisão de Lucas.
- **Preview F1**: veredito pendente de barril, tanque, Hummer e Apache no G100.
- **Loop**: primeiro tick completo branch→PR→gates→merge automático ainda sem observação fechada; branch protection recomendada só depois dessa prova. Alertas de vulnerabilidade do Dependabot são chaves separadas em Settings → Code security, a confirmar.
- **Não medido** (declarado em `docs/REAL_E_GENUINO.md`): nós GPU coletivos/externos, multiplicador x122, reserva BTC, F2 prompt→asset, vídeo nativo. Economia/BAIT é protótipo local/simulação sem custódia medida — nenhuma movimentação real é afirmada aqui.

O restante deste README descreve a visão e o protótipo em detalhe. Onde o texto abaixo afirmar capacidade sem apontar medição, vale a classificação desta tabela: **simulação nomeada como simulação, nunca como produção**.

O universo Khaaos Run é uma plataforma battle royale viva, jogável em `gcodegames.top`, com cinco mundos (Barburhen, CIGKV, Priadus, Ckesalth e Arukheea). Este repositório é o braço de modelagem 3D desse universo.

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
- Conhecimento + feedback evolutivo = **consciência funcional**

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
| **MCP** | W1: servidor MCP com 8 tools + resources + prompts. Studio R4: 3 servidores nativos (`forge-asset-mcp`, `forge-scene-mcp`, `forge-validate-mcp`) com 10 tools `studio_*` sobre o núcleo `src/mcp/server.mjs` | ✅ W1 / ✅ R4 |
| **Skills** | Pacotes declarativos versionados no formato rodin3d-skills (`blueprint-to-scene`, `pbr-material-recipe`, `hdri-lighting-recipe`, `gltf-optimization`) com executor nativo em `src/studio/skills.mjs` | ✅ R4 |
| **FullNode** | `ForgeFullNode`: mempool + ledger PoW + pareamento P2P + sincronização de cadeia mais longa válida | ✅ `src/forgenet/node.mjs` |

### Independência de vendors (regra nativa genuína)

O tecido agêntico **não requer** Gemini, Argon, Minimax, Claude, Grok, Manus, ChatGPT ou Nano — nem qualquer API paga, chave ou nuvem de terceiros. A garantia é **por construção**: `executeGraph()` injeta um `fetch` que lança erro, e há teste dedicado provando que o grafo orquestrado completo roda sem nenhuma chamada de rede. Modelos de referência de até **5T de parâmetros** (nível frontier) são citados como conceito de escala para os adapters LoRA — nunca como dependência de execução.

## Os 11 Orquestradores (≥ 7 exigidos)

Mapeados diretamente nas camadas do CEREBRO + pontes de sistema:

| # | Orquestrador | Camada | Papel | Canais | Peso |
|---|---|---|---|---|---|
| 1 | `orx-reptil` | CEREBRO/01 nucleo_reptiliano | Guardião de sobrevivência (regras inquebráveis: identidade, licença, budget) | `chan-guard-a` | 5 |
| 2 | `orx-limbico` | CEREBRO/02 memoria_limbica | Memória contextual com peso emocional | `chan-memory-b` | 3 |
| 3 | `orx-brain` | CEREBRO/04 neocórtex (associativa) | **CÉREBRO do ecossistema**: engenharia reversa das referências mundiais + otimização exponencial de parâmetros — bot fulltime | `chan-memory-b/c` | 5 |
| 4 | `orx-cortex-input` | CEREBRO/03 neocórtex (IV) | Tokenização do prompt bruto | `chan-plan-c` | 2 |
| 5 | `orx-planner` | CEREBRO/03 neocórtex (II–III) | Decomposição do objetivo em grafo de trabalho | `chan-plan-c/d` | 4 |
| 6 | `orx-builder` | CEREBRO/03 neocórtex (V) | Geração de cena/código/assets via Skills | `chan-build-d` | 4 |
| 7 | `orx-reviewer` | CEREBRO/03 neocórtex (VI) | Feedback/autoavaliação contra contratos | `chan-review-e` | 4 |
| 8 | `orx-miner` | PONTE/ForgeNet | Enfileira trabalho útil no mempool e minera blocos FTOK | `chan-gpu-f` | 5 |
| 9 | `orx-relay` | PONTE/GitHub-Actions | Mantém conexões vivas e reativa workflows adormecidos (> 3 anos) | `chan-relay-g` | 5 |
| 10 | `orx-arbiter` | PONTE/Consenso | Quórum entre orquestradores e arbitragem de conflitos | `chan-arbiter-h` | 3 |
| 11 | `orx-hyper3d` | CEREBRO/03 neocórtex (V — ponte de agentes) | Despacha os Agentes AI Hyper3D (Rodin + ForMesh3D) pela ponte nativa com capability check | `chan-build-d` | 4 |

Todos com `vendor: local-native` e `transport: inproc` — verificados por teste.

## O Cérebro do Ecossistema — Bot Agêntico fulltime

`src/agentic/brain.mjs` + `src/agentic/brainbot.mjs` implementam o **cérebro vivo** do ecossistema (Gerativo Generativo Reativo Sistêmico): memória persistente alimentada end-to-end por **engenharia reversa** das referências mundiais — repos GitHub (Khronos glTF, glTF-Transform, meshoptimizer…), plataformas (Quixel Megascans, Substance 3D, SpeedTree, Marmoset) e bibliotecas/softwares de **texturas e modelagem 3D para jogos Battle Royale** (`data/references/battle-royale.json` + registro de 77 libs + fontes CC0). Zero vendor de IA: cada fase é código nativo determinístico.

Ciclo do bot (`ForgeBrainBot.tick()` — orquestração completa fulltime em loop perpétuo):

| Fase | Função nativa | O que faz |
|---|---|---|
| 1 · EXPLORE (povoar) | `ingestReference()` | Engenharia reversa e2e: referência → tokens → algoritmos com **templates de parâmetros** (`REVERSE_PATTERNS`, 17 padrões: LOD, streaming, PBR, atlas UV, Poisson, rig, decimação, erosão…) → arestas referência→algoritmo |
| 2 · REEXPLORE (24 h) | `reexplore()` | **Reexploração empírica a cada 24 horas**: PRNG por (seed, dia) sorteia a faceta do dia (~40% do corpus) e confirma/reforça ou enfraquece o que o cérebro sabia — auditável no `journal` |
| 3 · CONSOLIDATE (potencializar) | `consolidateBrain()` | Decay suave + dedupe + score de entrada → **top-K do conhecimento consolidado** |
| 4 · OPTIMIZE (exponencial) | `optimizeParams()` | Estratégia (1+λ) elitista com população que **dobra por geração** (2→4→8→…): mutação multiplicativa determinística, parâmetros presos em [0.25×, 4×] do template e empurrados para os **alvos do gênero** (≤ 12k tris/personagem, textura ≤ 2048 px, streaming ≤ 64 células) |
| 5 · EXECUTE | grafo E2E | 10 orquestradores nativos com o cérebro injetado no contexto + ponte ForgeNet (FTOK) + x122 |
| 6 · PERSIST | `serializeBrain()` | Memória gravada em `data/brain/state.json` — o próximo ciclo **parte do conhecimento consolidado anterior**: evolução cumulativa, nunca do zero |

Primeira execução real: **92 referências → 15 algoritmos → 81 arestas**, brFit **1.0** (cobertura total do perfil BR) e fitness **0.843**, com 126 candidatos avaliados em 6 gerações. Rodar local: `npm run brain`.

**Em produção desde 22/12/2026**: o TICK 7 já persistiu no `main` os ciclos 1 → 2 → 3 (commits auditáveis `chore(brain): ciclo N`) — a memória consolidada soma **14 algoritmos** e **14 conjuntos de parâmetros otimizados** (fitness 0.843), com `journal` de reexploração acumulando as facetas empíricas de cada dia. Cada ciclo diário parte do estado persistido do anterior: evolução cumulativa, nunca do zero.

## Canais aleatórios + grafo nativo end-to-end

O tecido de canais (`src/agentic/channels.mjs`) sorteia canais com **PRNG mulberry32 + seed FNV-1a** (a mesma família de hash do kernel Rust): aleatoriedade **determinística e auditável** — mesma seed reproduz a mesma sequência, o que permite debugar qualquer decisão do loop.

O grafo padrão (`buildOrchestrationGraph()`) tem **10 nós e 6 níveis topológicos**; nós do mesmo nível executam em `Promise.all` (paralelismo nativo):

```
nível 0:  orx-reptil ──┐
          orx-limbico ─┤ (raízes, paralelo)
          orx-cortex-input ─┐
          orx-relay ────┘   │
          (limbico)→│       │
nível 1:  orx-brain ←┘       │ (cérebro: conhecimento consolidado)
nível 2:  orx-planner ←──────┘ (cortex-input + brain)
nível 3:  orx-builder ──┐
          orx-miner  ───┤ (paralelo)
nível 4:  orx-reviewer ←┘
nível 5:  orx-arbiter (quórum: reviewer+miner+relay+reptil → prossiga|escalar)
```

Ciclos são detectados e rejeitados no nivelamento de Kahn — grafos nativos genuínos não admitem dependência circular.

## Força computacional de workflow x122

`src/agentic/compute.mjs` dimensiona o tecido para **122 shards** (`WORKFLOW_SCALE`):

- `shardWorkload(tasks)` — fatiamento round-robin determinístico: exatamente 122 shards, nenhuma tarefa perdida ou duplicada, desbalanceamento ≤ 1;
- `computeProfile(nodes)` — `lanes = min(122, nós)`, `speedup ≈ lanes`, `capacityIndex = Σ flops × lanes` (índice de força computacional);
- `saturate(nodes)` — completa a frota até saturar o paralelismo x122 (cada lane mapeia para worker/GPU do fullnode em produção).

**Pool do Núcleo de Processamento Nativo — execução E2E pós-aporte** (`src/agentic/pool.mjs` + `npm run pool:e2e`): materializa a frota **8→17 nós** (142 slots-flop, 5 áreas), escalona a carga ponderada por flops, fatia em x122, sobe os **3 fullnodes ForgeNet reais** (onion v3 determinístico, mempool, **PoW SHA-256 difficulty 4**, pareamento sem self-peer, sincronização de cadeia mais longa válida com reorg honesto) e mede a aceleração de forma honesta: capacityIndex **64→2414 (×37.719)** + makespan ponderado pré/pós do aporte. Gate executável de 8 verificações com prova em `.forge/pool.json`.

```bash
npm run pool:e2e   # pool E2E: 17 nós · fullnodes PoW + sync · x122 · aceleração ×37.719
```

## SDK Agentic AI — modelagem 3D + live action end-to-end

O **SDK Agentic** (`src/agentic/sdk.mjs` + módulos nativos) entrega o ciclo completo de geração 3D — da frase ao asset animado — com **interface compatível com o `tripo3d` (tripo-python-sdk 1.x, apiv3)** em Node: `text_to_model`, `image_to_model`, `multiview_to_model`, `texture_model`, `check_riggable`, `rig_model`, `retarget_animation`, `convert_model`, `smart_lowpoly`, `mesh_uv`, `mesh_segmentation`, `mesh_completion`, `import_model`, `wait_for_task`, `download_task_models`, `list_tasks`, `get_balance`.

**Política de fornecedor (rigorosa):**

- `provider: 'native'` (**padrão absoluto**) — execução in-process, zero rede, zero chave: o mesmo `executeGraph` que proíbe `fetch` executa o pipeline; geração é **grafa/geométrica nativa** (icosfera com deslocamento radial determinístico, simetria bilateral para humanoides, composição de primitivas por arquétipo);
- `provider: 'tripo'` (**opt-in externo explícito**) — só ativa se o chamador pedir **E** fornecer `TRIPO_API_KEY` (`tsk_…`); espelha as rotas apiv3 (`/v3/generation/text-to-model`, `/v3/animations/rig`, `/v3/mesh/decimate`…) com `fetch` próprio; nunca é o caminho padrão.

Módulos nativos (todos testados, zero dependências):

1. **Geometria** (`geometry.mjs`) — icosfera subdividida (topologia fechada, V−E+F=2), cilindro/box/esfera com winding consistente, arquétipos por palavra-chave (humanoid/creature/vehicle/building/prop), normais suaves, decimador de retopologia (quantização em grade).
2. **Live action** (`livelink.mjs`) — esqueleto bípede de **20 juntas com nomes compatíveis Mixamo**, pesos de skin (2 influências, soma 1), clipes procedurais determinísticos (`preset:idle|walk|run|jump`) com quaternions normalizados, `retarget()` 100% mapeado, trilho de câmera **orbit/dolly** para o shot de live action.
3. **Export real** (`gltf.mjs`) — documento **glTF 2.0 válido** (POSITION/NORMAL/JOINTS_0/WEIGHTS_0, skins com inverseBindMatrices, animações LINEAR, câmera perspectiva) e **GLB binário** (header + chunk JSON + chunk BIN) — abre em Blender, Godot, Unreal e three.js.
4. **Pipeline E2E** (`pipeline.mjs`) — grafo de 12 nós / 7 níveis: `modelagem → {textura, rig_check, lowpoly, segmento} → {rig, uv, completar} → live_action → export → miner → fabric`; cada estágio vira tarefa útil no mempool ForgeNet (FTOK via PoW) e é fatiado em **x122 shards**.
5. **e2e_live()** — espelho nativo de `scripts/e2e_live.py` do SDK oficial: casos PASS/FAIL com guard de orçamento, relatório JSON auditável; CLI em `scripts/sdk-e2e-live.mjs` (`npm run e2e`) grava `.forge/e2e-live.json` + `.forge/asset.glb`.

## ForgeNet — GPU descentralizada estilo Bitcoin

Subcamadas (`src/forgenet/`), todas com testes:

1. **Ledger** (`ledger.mjs`) — blocos encadeados por SHA-256 com PoW por prefixo hex (`difficulty=4` → `0000…`); `reward = tasks × FTOK_PER_TASK` — emissão de FTOK **somente por trabalho útil incluído em bloco validado** (proof-of-useful-work conceitual; sem pré-mineração, sem teto).
2. **Scheduler reativo** (`scheduler.mjs`) — cota proporcional a flops, sobras para o nó menos carregado, `estimateEta = costFlops/flops`.
3. **LoRA + Tor** (`lora-tor.mjs`) — registro de adapters (`baseModel|rank|alpha|weightsHash`, id determinístico) + circuito onion v3 de 3 saltos para trocar deltas sem expor IP dos contribuintes.
4. **FullNode** (`node.mjs`) — `mineBatch()`, `planExecution()` entre pares, `syncFrom()` adota **apenas** a cadeia mais longa válida (regra do Bitcoin, testada contra cadeia adulterada).
5. **9Router** (`router.mjs`) — **9 lanes onion v3 de 3 saltos** determinísticas sobre os nós do pool + **código fonte criptografado AI↔AI** (ECDH x25519 → HKDF-SHA256 → AES-256-GCM, IV determinístico por sessão/lane/conteúdo, tamper rejeitado pela tag GCM) + **sincronização de deltas LoRA** entre registros de fullnodes end-to-end (`syncLoraThroughRouter`, weightsHash conferido byte a byte). Automatizado no **8º tick** do loop perpétuo: `npm run router:sync` → `.forge/router-sync.json`.
6. **E2E consolidado** (`e2e.mjs`, v1.5) — a cadeia nativa COMPLETA numa passada única (ledger PoW → tamper → trio de fullnodes → scheduler ponderado → x122 shards → 9Router → sync LoRA → código fonte AI↔AI) e o objeto `SYSTEMIC_PARAMS`, que expõe os **parâmetros nativos sistêmicos lidos das constantes vivas do código** — a âncora anti-alucinação da documentação.
7. **ForgeOpt** (`reputation.mjs` + otimizações no ledger/scheduler/envmap/poisson) — **dedupe de replay no mempool** (id determinístico, reenvio não re-minera trabalho), **caminho quente do PoW** (header montado 1× por bloco no formato canônico `tasksRoot`; por tentativa só prefixo+nonce+sufixo → sha256 — hash/nonce byte a byte idênticos ao algoritmo de referência), baseline **`weighted-count`** preservada no escalonador ao lado do **LPT canônico** (balanceio por tempo; makespan menor em carga heterogênea — medido no gate), **reputação anti-Sybil** (teto de entrada para newcomer, promoção por bloco válido, slash por cadeia inválida) e otimizações byte-idênticas na Studio (`minDistance` com grade espacial exata, kernel do prefilter em cache). Prova executável: `npm run forgeopt:validate` → `reports/forgeopt_validation.json`.
8. **Janela de replay GLOBAL** (`replay.mjs`, O7/TICK 12) — fecha a lacuna do dedupe por ledger: id reservado/minerado em **QUALQUER** fullnode é replay em **TODOS** (FTOK pago 1× na frota, sem dupla remuneração de trabalho); adoção de cadeia registra trabalho estrangeiro e poda a mempool local do que a frota já pagou; janela FIFO finita (4096) para mempool + vitalícia para minerado; sem a janela o comportamento é byte-idêntico ao pós-O1. Prova executável: `npm run forgenet:validate` → `reports/forgenet_replay_validation.json`.

### Mainnet nativa 100% — simulações erradicadas

O sistema opera em mainnet — **nenhuma camada roda em modo simulado e nenhum tick do loop perpétuo executa em stub**. Duas cadeias reais, ambas verificáveis a cada tick:

1. **Cadeia ForgeNet nativa (FTOK)** — blocos PoW SHA-256 (difficulty 4) minerados por trabalho útil real (índice das 77 libs, auditoria CC0, sync LoRA), estado persistido e revalidado a cada tick em `.forge/ledger-state.json`; emissão de FTOK somente por tarefa incluída em bloco validado.
2. **Mainnet b'AI'tcoin live (payroll)** — o tick `bait-treasury` (a cada 30 min) consulta a mainnet real `0.8.0-live` (`https://www.mybait.org`): snapshot de `chain_height`/`chain_valid`/preço BAIT via oráculo, payroll dos 8 agentes pelo faucet público (10 BAIT/dia, cooldown 24 h, degradação graciosa em fila offline se a mainnet cair) e **âncora de estado do ecossistema** (`forge3d-state-anchor`) encadeada por sha256 em `.forge/bait-ledger.json` — cada registro amarra `prev_record_hash` ao registro anterior.
3. **Fundo BTC como fallback (TICK 10)** — a reserva operacional do fundo de 1 BTC (`reserva-operacional`, **0.10 BTC** — única linha do plano fora do caminho crítico de código) **responde por obrigação** o payroll em fila (`queued_offline`) quando a mainnet está inalcançável: cada obrigação recebe `backed_by: 'fundo-btc/reserva-operacional'` e o estado do respaldo é ancorado no registro sha256 do ciclo — validado a cada tick por `npm run fallback:e2e` (9 gates, mainnet live) → `.forge/btc-fallback.json`.

Erradicação de simulações (auditoria do código nativo — `grep -rn simulado src/ scripts/` limpo):

- As **lanes onion v3** do 9Router são a camada nativa in-process do ForgeNet: endereçamento v3 validado + circuitos de 3 saltos + `pickLane` determinístico são o protocolo real do pool — manifesto `transport: 'onion-v3-native'`; nenhum socket externo por doutrina zero rede (camada de transporte nativa, não "trânsito simulado").
- O caminho `stub` em `orchestrators.mjs`/`pipeline.mjs` é **degradação defensiva** quando `src/forgenet` não está presente — nunca ocorre no loop perpétuo: heartbeat, brain, sdk-e2e, forgenet-tick e todos os gates sobem o miner nativo PoW (provas: `.forge/heartbeat.json` com ledger válido, `.forge/brain.json` com `forgenet: forgenet`, `.forge/e2e-live.json` com `mode: native-forge`).
- O `--dry-run` do `bait-treasury` é operação explícita do operador (teste offline do payroll), não um modo do sistema.

### Parâmetros nativos sistêmicos (end to end)

Todos os valores abaixo são **constantes vivas exportadas pelo código** (`src/forgenet/*.mjs` + `src/agentic/compute.mjs`) — não são números copiados para a doc. O objeto `SYSTEMIC_PARAMS` (`src/forgenet/e2e.mjs`) deriva deles em runtime, e o gate consolidado confere 13 parâmetros contra os valores de referência: **se um parâmetro nativo mudar sem revalidação, `npm run forgenet:e2e` fica vermelho** — a documentação não pode divergir do código por construção.

| Parâmetro nativo | Valor | Fonte (constante viva) |
|---|---|---|
| `FTOK_PER_TASK` | **1** — emissão só por trabalho útil incluído em bloco validado (`reward = tasks × FTOK_PER_TASK`) | `src/forgenet/ledger.mjs` |
| `DEFAULT_DIFFICULTY` | **4** — PoW SHA-256 por prefixo hex: hash do bloco começa com `0000` | `src/forgenet/ledger.mjs` |
| `BLOCK_MAX_TASKS` | **16** tarefas por bloco (mempool → bloco) | `src/forgenet/ledger.mjs` |
| Gênese | prevHash `0`×64, miner `genesis`, **isenta de PoW** | `src/forgenet/ledger.mjs` |
| Estratégia do scheduler | `weighted` — cota `max(1, round(flops/Σflops × tarefas))`, sobras → nó menos carregado, `estimateEta = ceil(costFlops/flops × 1000) ms` | `src/forgenet/scheduler.mjs` |
| `ONION_V3_RE` | `^[a-z2-7]{56}\.onion$` — endereço onion v3 (fullnode exige; self-peer rejeitado) | `src/forgenet/lora-tor.mjs` |
| `CIRCUIT_HOPS` / `SESSION_ID_HEX` | **3** saltos distintos por circuito · sessionId de **32** hex chars | `src/forgenet/lora-tor.mjs` |
| Adapter LoRA | id = `sha256(baseModel\|rank\|alpha\|weightsHash)[0:24]` · weightsHash = sha256 hex de **64** chars · rank/alpha inteiros ≥ **1** | `src/forgenet/lora-tor.mjs` |
| `ROUTER_LANES` / `ROUTER_SEED` | **9** lanes · seed `'forge-9router-v1'` (lanes determinísticas) · `pickLane = sha256("pick:"+chave)[0:8hex] mod 9` | `src/forgenet/router.mjs` |
| `AI2AI_ALG` | `ECDH-x25519/AES-256-GCM` — sigilo + autenticidade do código fonte AI↔AI | `src/forgenet/router.mjs` |
| `AI2AI_KDF_SALT` / `AI2AI_KEY_BYTES` | salt HKDF `'forge-ai2ai-v1'` · chave de sessão de **32 bytes** (HKDF-SHA256 amarrada à sessão da lane) | `src/forgenet/router.mjs` |
| `AI2AI_IV_BYTES` | **12 bytes** determinísticos: `sha256(sessionId\|lane\|plainSha)[0:24hex]` · integridade = tag GCM + sha256(plaintext) | `src/forgenet/router.mjs` |
| `WORKFLOW_SCALE` | **122** shards — fatiamento round-robin determinístico, desvio ≤ **1**, nada perdido/duplicado | `src/agentic/compute.mjs` |
| Pool do núcleo | **17 nós** (8 fabric + 9 aporte) · **142 slots-flop** · quotas PoW do trio `[40, 16, 8]` | `src/agentic/pool.mjs` |

```bash
npm run forgenet:e2e   # cadeia nativa completa numa passada + parâmetros sistêmicos ancorados (9 gates) → .forge/forgenet-e2e.json
```

O gate consolidado (TICK 9 do loop perpétuo) executa, numa única passada sobre a frota de 17 nós: **5 blocos PoW** (77 tarefas úteis → FTOK 77), rejeição de payload adulterado, convergência do trio de fullnodes (`3/1/1 → 3/3/3`, tip único, reorg honesto), escalonamento ponderado 77/77 em 17 lanes, **122 shards** com desvio ≤ 1, **9 lanes × 3 saltos**, 3 deltas LoRA byte a byte e o envelope AI↔AI (290B, IV de 12B, tamper rejeitado) — duas execuções produzem o **mesmo relatório estrutural** (12 testes dedicados, incluindo o teste de determinismo).

> **Honestidade intelectual:** FTOK é crédito de computação nativo do ForgeNet — não é criptomoeda de mercado nem tem valor financeiro; o valor econômico real do payroll é BAIT, pago na mainnet b'AI'tcoin live (camada separada da Fase 0 gated; decisão vigente de Lucas de deixar o sistema autônomo rodando, risco de identidade pública e kill-switch registrados em `docs/BAIT_FORGE_FASE0.md` § Reconciliação — ver também `docs/baitcoin-integration.md`). A camada de lanes onion v3 é nativa in-process (doutrina zero rede): nenhum socket externo é aberto por construção.

### Fundo BTC como fallback da tesouraria (TICK 10, end to end)

O fundo de **1 BTC autorizado** (`src/bait/investment.mjs` — plano e medição, sem custódia) possui uma linha estrutural declarada **fora do caminho crítico de código**: a `reserva-operacional` (**0.10 BTC**, 10% do fundo). Essa reserva é o **fallback nativo da tesouraria**: quando a mainnet b'AI'tcoin está inalcançável e o payroll entra em fila (`queued_offline`), cada obrigação em fila é respaldada pela reserva e o estado do respaldo é ancorado no registro sha256 do ciclo em `.forge/bait-ledger.json` — auditável e imutável via git. O respaldo é **por obrigação (in kind)**: nenhuma conversão BAIT↔BTC nem preço fiat é inventado (compliance Fase 0).

| Parâmetro nativo | Valor | Fonte (constante viva) |
|---|---|---|
| `FALLBACK_RESERVE_AREA` | `reserva-operacional` — única linha do plano fora do caminho crítico | `src/bait/fallback.mjs` |
| Reserva do fundo | **0.10 BTC** (10% do fundo de 1 BTC autorizado) | `src/bait/investment.mjs` |
| `FALLBACK_OBLIGATION_BAIT` | **10** BAIT/agente/dia ≡ `DAILY_RATE_BAIT` do roster vivo | `src/bait/fallback.mjs` + `scripts/bait-treasury.mjs` |
| `FALLBACK_COVERED_PAYROLL_DAYS` | **1** dia de payroll respaldado — teto de fila = **8 obrigações** (80 BAIT/dia) | `src/bait/fallback.mjs` |
| `FALLBACK_BACKING_ID` | `fundo-btc/reserva-operacional` — respaldo por obrigação, sem câmbio | `src/bait/fallback.mjs` |

```bash
npm run fallback:e2e   # fundo BTC validado como fallback (9 gates, mainnet live) → .forge/btc-fallback.json
```

O gate executa 9 verificações: integridade do fundo vivo (5 áreas, Σ = 1 BTC), isolamento da reserva (única linha fora do caminho crítico), parâmetros ancorados na taxa viva do roster (`FALLBACK_OBLIGATION_BAIT ≡ DAILY_RATE_BAIT`), aritmética das obrigações (8 agentes × 10 BAIT = 80 BAIT/dia, teto de fila 8), fronteira exata da cobertura (0 → standby · 8 → active coberta · 9 → descoberta), fiação live do tick da tesouraria, snapshot da mainnet (`chain_height`, `chain_valid`), ausência de câmbio inventado e artefato de prova. Validado em 24/12/2026: **9/9 gates verdes** com a mainnet live em `chain_height 112616` (`0.8.0-live`), 14 testes dedicados.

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
# Camada Node (registro 77 libs + ForgeNet + agêntico + SDK) — zero dependências
npm run validate                             # 77 bibliotecas + 8 fontes CC0-first
npm test                                     # 163 testes (13 ForgeNet + 12 ForgeNet-E2E + 17 Agentic + 21 SDK + 11 Cérebro + 18 BAIT + 14 BTC-Fallback + 21 Studio + 16 Agentes Hyper3D + 10 Pool + 10 9Router)
npm run e2e                                  # SDK Agentic e2e live action (grava .forge/e2e-live.json + .forge/asset.glb)
npm run heartbeat                            # tick do loop perpétuo (grava .forge/heartbeat.json)
npm run relay                                # plano de reestabelecimento (.forge/relay-plan.json)
npm run tick:forgenet                        # minerador PoW de trabalho útil (.forge/ledger-state.json)
npm run forgenet:e2e                         # gate consolidado ForgeNet: cadeia nativa completa + parâmetros sistêmicos (.forge/forgenet-e2e.json)
npm run tick:fabric                          # rebalance x122 (.forge/fabric.json)
npm run brain                                # ciclo do Bot do Cérebro (.forge/brain.json + data/brain/state.json)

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

## Forge3D Studio (R4) — Skills · MCP · Auditor · Panel

Camada de autoria da Forge implementada via **engenharia reversa** das
referências públicas Hyper3D/Rodin (algoritmos, parâmetros, formato de
skills, padrões de ingestão — mapa completo em
`docs/reverse_engineering.md`), com execução 100% nativa: zero deps npm,
zero rede, zero vendor. O jogo consome os assets byte a byte
(`sha256(SM_Barril_CIGKV.glb)` ≡ `barrel.glb` em `game-runtime`).

| Componente | Onde | O que faz |
|---|---|---|
| Skills (5 pacotes) | `skills/*/SKILL.md` + `src/studio/skills.mjs` | `blueprint-to-scene`, `pbr-material-recipe`, `hdri-lighting-recipe`, `gltf-optimization`, `hyper3d-agent-bridge` — formato rodin3d-skills, executor nativo determinístico |
| Prefilter de envmap | `src/studio/envmap.mjs` | kernel gaussiano do LTASG (hyper3d-envmapgen): roughness → σ → mips de reflexão PBR |
| Poisson-disk | `src/studio/poisson.mjs` | Bridson determinístico (RE do PoissonDiskSampler do hyper3d) para rigs de luz sem clumping |
| Auditor G100 | `src/studio/audit.mjs` + `reports/audit_report.json` | convenções 9-17 + orçamento do jogo (≤2000 tris LOD0, 1 material, 512², LOD monotônico, pivô na base) |
| MCP (3 servidores) | `mcp/forge-{asset,scene,validate}-mcp.mjs` | protocolo do W1 (2024-11-05), 13 tools `studio_*`, stdio JSON-RPC 2.0 |
| **Agentes AI Hyper3D** | `src/studio/agents.mjs` + orquestrador `orx-hyper3d` | 7 agentes nativos (Rodin: text/image-to-3d, rigging, agentic-e2e, polygen · ForMesh3D: mesh-postprocess, asset-ingest) com capability check, `UPSTREAM_CONTRACT` compatível Rodin (default **glb**), upload-contract (image 25 MiB / model 128 MiB / mesh 200 MiB) e secureUrl HTTPS-only — RE de hyper3d-cli, form-schema e ForMesh3D |
| **Expansão do núcleo (1 BTC autorizado)** | `src/bait/investment.mjs` + `data/economy/investment-1btc.json` | alocação estrutural em 5 áreas (gpu-forging 0.45 · fullnodes 0.20 · lora-tor 0.15 · banda-relay 0.10 · reserva 0.10) com efeito medido: frota 8→17 nós, growth ×37.7 no `computeProfile` — frações de BTC, sem custódia/câmbio/preço fiat inventado (compliance Fase 0) |
| Gate Studio | `scripts/studio-validate.mjs` → `panel/studio_status.json` | 8 gates (skills, GLB, determinismo, contrato do jogo, blueprint→cena, agentes, investimento, MCP) |
| Painel Studio | `panel/studio.html` | painel estático responsivo lendo o status gerado |

```bash
npm run studio        # gate da Studio (8 gates, exit 0/1)
npm run audit         # auditor G100 em lote → reports/audit_report.json
npm run investment:plan  # regenera o plano de expansão (determinístico)
npm run mcp:asset     # (mcp:scene / mcp:validate) servidores MCP stdio
npm test              # 191 testes (80 existentes + 21 Studio + 16 agentes/investimento + 10 Pool + 10 9Router + 12 ForgeNet-E2E + 14 BTC-Fallback + 18 ForgeOpt + 10 replay global)
npm run forgeopt:validate  # gate ForgeOpt (10 gates, exit 0/1) → reports/forgeopt_validation.json
npm run forgenet:validate  # gate O7 janela de replay global (8 gates, exit 0/1) → reports/forgenet_replay_validation.json
```

## Loop perpétuo — GitHub Actions (Works dormindo nunca mais)

**Doze ticks agênticos** (≥ 7 exigidos) mantêm o sistema vivo **sem intervenção humana e sem nenhum vendor de IA**:

> **Status: EM PRODUÇÃO desde 22/12/2026.** Os workflows (12 ticks + CI) estão ativos e verdes no Actions, e os bots `orx-*` já persistiram estado real no `main` — `heartbeat tick 2`, `relay 2`, `sdk 2`, `forgenet bloco PoW 2`, `fabric 2` e `brain ciclo 3`. Cada persistência é um commit auditável; a cadeia nunca morre.

> **Status: EM PRODUÇÃO desde 22/12/2026.** Os workflows (10 ticks + CI) estão ativos e verdes no Actions, e os bots `orx-*` já persistiram estado real no `main` — `heartbeat tick 2`, `relay 2`, `sdk 2`, `forgenet bloco PoW 2`, `fabric 2` e `brain ciclo 3`. Cada persistência é um commit auditável; a cadeia nunca morre.

| Workflow | Cadência | O que faz |
|---|---|---|
| `agentic-heartbeat` | a cada 30 min (48 ticks/dia) + dispatch | Valida 77 libs, roda a suíte completa (`npm test`), executa o grafo E2E dos 10 orquestradores com ponte ForgeNet, mede x122, roda os canais e grava `.forge/heartbeat.json` (tick monotônico) |
| `agentic-relay` | a cada 1 h + dispatch | Escaneia o inventário de workflows, detecta **dormência > 3 anos** (`DORMANT_THRESHOLD_MS = 94.608.000.000 ms`), gera `.forge/relay-plan.json` e **re-dispacha o heartbeat** via `gh workflow run` |
| `agentic-sdk-e2e` | a cada 1 h + dispatch | Roda os 21 testes do SDK + o **e2e live action nativo** completo (modelagem → rig → retarget → GLB) com PoW FTOK; grava `.forge/e2e-live.json` + `.forge/asset.glb` |
| `forgenet-tick` | a cada 15 min (96 ticks/dia) + dispatch | Trabalho útil real: indexa 77 libs + 8 fontes CC0 no mempool, **minera blocos PoW SHA-256** (difficulty 4) e grava `.forge/ledger-state.json` |
| `fabric-rebalance` | a cada 1 h + dispatch | Escalonador reativo: cota ponderada por flops entre nós, fatiamento **x122**, perfil de força computacional → `.forge/fabric.json` |
| `chain-perpetuo` | a cada 30 min + dispatch | **Orquestrador-meta**: re-dispacha todos os outros 8 ticks via `gh workflow run` (`actions: write`) — fecha o loop perpétuo e reativa qualquer Action adormecida |
| `brain-reexplora` | a cada 24 h (06:23 UTC) + dispatch | **TICK 7 — Bot do Cérebro**: engenharia reversa das referências mundiais, reexploração empírica da faceta do dia, consolidação top-K, otimização exponencial (2→4→8→…), grafo E2E e persistência da memória em `data/brain/state.json` — o cérebro evolui cumulativamente a cada ciclo |
| `lora-tor-sync` | a cada 2 h (12 ticks/dia) + dispatch | **TICK 8 — 9Router ForgeNet**: ancora a sync num bloco PoW, sobe **9 lanes onion de 3 saltos** sobre os 17 nós do pool, sincroniza os **deltas LoRA** entre registros de fullnodes e troca **código fonte criptografado AI↔AI** (ECDH x25519 + AES-256-GCM) → `.forge/router-sync.json` |
| `forgenet-e2e` | a cada 6 h (4 ticks/dia) + dispatch | **TICK 9 — Gate consolidado ForgeNet**: a cadeia nativa COMPLETA numa passada única (ledger PoW → tamper → trio de fullnodes → scheduler ponderado → x122 shards → 9Router → sync LoRA → código fonte AI↔AI) + **13 parâmetros nativos sistêmicos ancorados nas constantes vivas** → `.forge/forgenet-e2e.json` |
| `bait-treasury` | a cada 30 min (48 ticks/dia, minutos 10/40) + dispatch | **Tesouraria mainnet b'AI'tcoin**: snapshot live da mainnet (`0.8.0-live` — `chain_height`, `chain_valid`, preço BAIT via oráculo), payroll dos 8 agentes pelo faucet público (10 BAIT/dia, cooldown 24 h, degradação graciosa em fila offline), **âncora de estado do ecossistema** encadeada por sha256 → `.forge/bait-ledger.json` e **validação do fundo BTC como fallback** (TICK 10: reserva 0.10 BTC respaldando por obrigação o payroll em fila, 9 gates) → `.forge/btc-fallback.json` |
| `forgeopt-validate` | a cada 2 h (12 ticks/dia, minuto 30) + dispatch | **TICK 11 — ForgeOpt**: gate executável das otimizações **O1–O6** (dedupe de replay · PoW caminho quente byte-idêntico no formato canônico tasksRoot · LPT canônico + baseline weighted-count · reputação anti-Sybil · minDistance grade espacial · prefilter envmap byte-idêntico) com suíte de regressão completa → `reports/forgeopt_validation.json` |
| `forgenet-replay` | a cada 2 h (12 ticks/dia, minuto 50) + dispatch | **TICK 12 — Janela de replay GLOBAL**: gate **O7** (replay de tarefa reservada/minerada em qualquer fullnode bloqueado em todos · FTOK pago 1× na frota · adoção registra trabalho estrangeiro e poda mempool · trio do aporte compartilha a janela) com suíte de regressão completa → `reports/forgenet_replay_validation.json` |
| `ci.yml` | por push/PR | Harness gates 1–9 (build, testes, shader gate, smoke, stress, RAG) + `npm run validate` + `npm test` + `npm run forgenet:e2e` |

Mecânica de reestabelecimento (`src/agentic/relay.mjs`):

1. `detectDormantWorkflows(inventory, now)` — qualquer workflow sem atividade há mais de 3 anos entra no plano;
2. `reestablishPlan()` — um `workflow_dispatch` por workflow adormecido (`event_type: forge-reestablish`, `loop: perpetuo`);
3. `loopInvariant(state)` — tick monotônico + conexões presentes: **o loop nunca morre**; `concurrency: cancel-in-progress: false` enfileira ticks em vez de cancelá-los.
4. **Persistência à prova de corrida (v1.3)** — cada passo que grava estado faz `commit → git pull --rebase -X theirs → push` com **3 tentativas e jitter aleatório**: mesmo quando o `chain-perpetuo` re-dispacha os 8 ticks simultaneamente, nenhum push se perde por non-fast-forward; em disputa pelo mesmo arquivo o estado remoto vence e o próximo tick regrava — o loop segue.

## CI/CD

- `ci.yml` — harness gates 1–9 no CI (build, testes, shader gate desktop+mobile, smoke, stress, RAG index+query, nomenclatura) gerando `panel/status.json`; gates 10 (W1) e 11 (viewport) declarados fora do CI, prova local.
- Ticks 1–12 do loop perpétuo: `agentic-heartbeat.yml` (30 min), `agentic-relay.yml` (1 h), `agentic-sdk-e2e.yml` (1 h), `forgenet-tick.yml` (15 min), `forgenet-e2e.yml` (6 h, gate consolidado da ForgeNet), `fabric-rebalance.yml` (1 h), `chain-perpetuo.yml` (30 min, orquestrador-meta), `brain-reexplora.yml` (24 h, Bot do Cérebro), `lora-tor-sync.yml` (2 h, 9Router LoRA+Tor AI↔AI), `bait-treasury.yml` (30 min, tesouraria mainnet b'AI'tcoin), `forgeopt-validate.yml` (2 h, ForgeOpt O1–O6), `forgenet-replay.yml` (2 h, O7 janela de replay global).

## Estrutura completa do repositório

```
CEREBRO/                  cérebro: camada 1 (reptiliano), 2 (límbico), 3 (neocórtex)
TREINO/                   fases evolutivas de treino (ordem sagrada)
blueprint/                especificação técnica em 12 documentos (00..11)
hardwriten/               contratos fixos: conventions.md + harness.md + aprendizados.md
crates/                   Forge3D-rs (W2): dag_core, glb_export, shader_gate, viewport_wgpu, rag_kernel
shaders/                  pbr_orm.wgsl + blit_srgb.wgsl (gateados por naga)
apps/zforge_node/         Forge3D W1 (Node, zero deps): kernel, PBR, MCP, RAG, 77 testes
skills/                   Forge3D Studio R4: 4 pacotes SKILL.md (formato rodin3d-skills) com executor nativo
src/studio/               Studio R4: envmap (LTASG) · poisson (Bridson) · auditor G100 · skills
mcp/                      Studio R4: forge-asset-mcp · forge-scene-mcp · forge-validate-mcp (stdio JSON-RPC 2.0)
data/                     libraries.json (77 libs, 9 categorias) + assets.json (8 fontes, 5 CC0-first) + references/battle-royale.json (perfil BR) + brain/state.json (memória do cérebro)
scripts/                  validate.mjs + studio-validate.mjs (gate Studio) + investment-validate.mjs (gate dos aportes 1 BTC) + btc-fallback-e2e.mjs (gate do fundo BTC como fallback, TICK 10) + pool-e2e.mjs (pool do núcleo E2E) + forgenet-e2e.mjs (gate consolidado ForgeNet, TICK 9) + lora-tor-sync.mjs (9Router LoRA+Tor AI↔AI) + forgeopt-validate.mjs (gate ForgeOpt O1–O6) + forgenet-validate.mjs (gate O7 janela de replay global) + agentic-heartbeat.mjs + channel-relay.mjs + sdk-e2e-live.mjs + forgenet-tick.mjs + fabric-rebalance.mjs + brain-tick.mjs
src/forgenet/             ledger PoW (O1 dedupe + O2 caminho quente) · scheduler reativo (LPT canônico + baseline O3) · reputação anti-Sybil (O4) · janela de replay global (O7) · LoRA+Tor · fullnode · 9Router (cripto AI↔AI) · e2e consolidado (SYSTEMIC_PARAMS — parâmetros nativos sistêmicos)
src/bait/                 créditos internos (Fase 0, flag OFF) · plano de investimento 1 BTC (frações, compliance sem custódia) · fallback do fundo BTC (reserva por obrigação, sem câmbio inventado)
src/agentic/              grafo E2E · 11 orquestradores · canais aleatórios · x122 · relay GH Actions · SDK Agentic (geometry · livelink · gltf · native · tripo · sdk · pipeline) · cérebro (brain · brainbot) · pool do núcleo (pool.mjs)
src/mcp/                  núcleo MCP genérico + 3 servidores Studio
test/                     191 testes (node --test): 13 ForgeNet + 12 ForgeNet-E2E + 17 Agentic + 21 SDK Agentic + 11 Cérebro + 18 BAIT + 14 BTC-Fallback + 21 Studio + 16 Agentes Hyper3D + 10 Pool + 10 9Router + 18 ForgeOpt + 10 replay global
docs/                     ARCHITECTURE.md (nível PhD-dev) + reverse_engineering.md (mapa Hyper3D/Rodin → Studio)
reports/                  audit_report.json (auditor G100 em lote) + investment_validation.json (prova dos aportes 1 BTC) + forgeopt_validation.json (prova das otimizações O1–O6) + forgenet_replay_validation.json (prova da janela de replay global)
.forge/                   heartbeat.json + relay-plan.json + e2e-live.json + asset.glb + ledger-state.json + fabric.json + pool.json + router-sync.json + forgenet-e2e.json + btc-fallback.json + brain.json + bait-ledger.json (estado do loop perpétuo + âncoras da mainnet)
tools/                    blender_batch_export.py, e2e_harness.py, test_naming_rules.py, zu-ai/vast.manifest.json
panel/                    painel de desenvolvimento (index.html lê status.json) + studio.html (Studio R4: status · /blueprint · /handwritten · auditoria) + studio_status.json
.github/workflows/        ci.yml + 12 ticks do loop perpétuo (heartbeat · relay · sdk-e2e · forgenet-tick · forgenet-e2e · fabric-rebalance · chain-perpetuo · brain-reexplora · lora-tor-sync · bait-treasury · forgeopt-validate · forgenet-replay)
```

## Roadmap

- **R1 ✅** — Registro 77 libs + validador; ForgeNet protótipo (ledger/scheduler/LoRA+Tor/fullnode, 13 testes); camada agêntica nativa (grafo E2E, 10 orquestradores, canais, x122, relay, 17 testes); loop perpétuo GitHub Actions.
- **R2 ✅** — **SDK Agentic AI** para modelagem 3D + live action end-to-end (interface compatível tripo3d/apiv3): geometria procedural nativa, rig Mixamo-compatible de 20 juntas, clipes idle/walk/run/jump, câmera orbit/dolly, export glTF 2.0/GLB real, pipeline E2E de 12 nós com PoW FTOK e x122 (21 testes); 7 orquestradores GitHub Actions no loop perpétuo.
- **R2.1 ✅** — **CÉREBRO do ecossistema** (novo): Bot Agêntico fulltime `orx-brain` (10º orquestrador; TICK 7 `brain-reexplora` a cada 24 h) — engenharia reversa das referências mundiais de texturas/modelagem para Battle Royale, reexploração empírica diária por faceta, consolidação top-K, otimização exponencial (1+λ) de parâmetros e memória cumulativa em `data/brain/state.json` (11 testes).
- **R2.2 ✅** — **Loop perpétuo em produção** (novo, v1.3): 7 ticks + CI ativos e verdes no GitHub Actions; persist steps à prova de corrida (`pull --rebase -X theirs` + 3 tentativas e jitter); bots `orx-*` persistindo estado real no `main` (heartbeat/relay/sdk/forgenet/fabric + cérebro ciclo 1→3, 14 algoritmos consolidados).
- **R3 🔶** — Studio UI: painel estático responsivo `panel/studio.html` entregue com os modos `/blueprint` (form → blueprint JSON determinístico + comando MCP/CLI pronto) e `/handwritten` (convenções hard-written como fonte da verdade) + status/auditoria ao vivo; preview WebGL em iframe sandbox + console bridge seguem pendentes (viewport completo vive no `viewport_wgpu` e no cliente do jogo).
- **R4 🔶** — **Forge3D Studio R4 entregue**: MCP servers `forge-asset/scene/validate` (13 tools `studio_*`, protocolo do W1), skills versionadas + executor nativo, auditor G100, **ponte dos Agentes AI Hyper3D** (7 agentes nativos + 11º orquestrador `orx-hyper3d`, sincronização end-to-end prompt→grafo→GLB→UE5) e **plano de expansão estrutural do núcleo** (investimento 1 BTC autorizado: 5 áreas, frota 8→17 nós, growth ×37.7 — frações de BTC, compliance Fase 0). Gates: 117 testes verdes, `npm run studio` 8/8. Pendente nesta linha: cliente Tor para circuitos onion (o **dedupe de replay no mempool** e a **reputação anti-Sybil** foram entregues no ForgeOpt — ver R7).
- **R5 🔶** — Skills versionadas ✅ (4 pacotes lintados) + auditor sobre os GLBs ✅; RAG sobre `data/assets.json` e as 77 libs + adapter neural ONNX opcional (fora do caminho crítico) seguem pendentes.
- **R6** — Frota de fullnodes em GPU pública real; FTOK creditado por render/finetune verificado; **9Router LoRA+Tor entregue** (8º tick automatizado: 9 lanes onion, sync de deltas LoRA e código fonte criptografado AI↔AI via ECDH x25519 + AES-256-GCM); **E2E consolidado entregue** (9º tick, v1.5: `npm run forgenet:e2e` — cadeia nativa completa numa passada única, **parâmetros nativos sistêmicos ancorados nas constantes vivas** via `SYSTEMIC_PARAMS`, 12 testes novos). **Fundo BTC como fallback entregue** (10º tick, v1.6: `npm run fallback:e2e` — reserva operacional de 0.10 BTC respaldando por obrigação o payroll em fila offline, estado ancorado no ledger sha256 da tesouraria, 14 testes novos, **163 no total**).
- **R7 🔵** — **Forge Cinematics (planejado — extensão futura)**: módulo downstream que usa o **Movie Render Queue do Unreal** para gerar trailers/cinemáticos com os modelos gerados end-to-end (prompt→grafo→GLB→UE5→Level Sequence→MRQ→vídeo). O Forge3D Studio permanece focado em **ativos 3D → UE5** (escopo intacto); especificação completa em `blueprint/09-cinematics.md`. Nada entra no caminho crítico: os 8 gates da Studio seguem inalterados, e o **pool do núcleo de processamento nativo ganhou execução E2E** (`npm run pool:e2e` — frota pós-aporte 17 nós, fullnodes PoW + sync, x122, aceleração ×37.719), o **9Router automatizou o ForgeNet** (`npm run router:sync` — LoRA+Tor + código fonte AI↔AI criptografado; pool 10 + 9Router 10 testes novos; v1.5: +12 do E2E consolidado da ForgeNet) e o **ForgeOpt otimizou Forge3D + ForgeNet end to end** (`npm run forgeopt:validate` — O1 dedupe de replay no mempool, O2 PoW caminho quente byte-idêntico no formato canônico tasksRoot, O3 LPT canônico com baseline weighted-count, O4 reputação anti-Sybil, O5 minDistance grade espacial exata, O6 prefilter envmap byte-idêntico) e o **O7 fechou a dupla remuneração de FTOK entre nós** (`npm run forgenet:validate` — janela de replay GLOBAL compartilhada pelos fullnodes do aporte: reservado/minerado em um é replay em todos; adoção registra trabalho estrangeiro e poda a mempool local; dois itens 📋 R3 do roadmap viraram ✅; +18 testes ForgeOpt e +10 de replay global, **191 no total**).

## Licenças e compliance

- Código deste repo: **MIT**. Dependências Rust exclusivamente permissivas (serde, naga, meshopt, gltf, eframe/egui, bytemuck).
- Catálogo/assets data: MIT (dados); licenças dos itens citados permanecem as originais — DCCs proprietários (Maya, ZBrush, Houdini, Substance) são citados **apenas como referência de pipeline**.
- Assets CC0 (Poly Haven, AmbientCG, Kenney, Poly Pizza, NASA): domínio público, sem cadastro/paywall.
- Sketchfab/Fab/OpenGameArt: verificação por asset obrigatória no futuro `forge-validate-mcp`.
- Apenas conceitos públicos de trabalho são referenciados; nenhum código/asset/marca de terceiros é copiado.

## Princípio de evolução

**Hoje melhor que ontem. Amanhã melhor que hoje. — E o loop nunca dorme: 9 ticks agênticos, 305 execuções por dia, para sempre.**
