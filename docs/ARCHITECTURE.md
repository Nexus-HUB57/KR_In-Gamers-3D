# KR In-Gamers 3D — Arquitetura (nível PhD-dev)

Referência técnica dos módulos, contratos e protocolos da camada Node do KR In-Gamers 3D: registro de 77 bibliotecas, ForgeNet (GPU descentralizada) e tecido agêntico nativo com loop perpétuo via GitHub Actions. Complementa os blueprints Rust (`blueprint/00..07`) e os contratos fixos (`hardwriten/`).

## 1. Componentes

### C1 — Studio UI (R2, planejado)
- Fluxo em dois modos de trabalho: `/blueprint` (agente planeja specs antes de gerar) e `/handwritten` (autoria direta de código/cena).
- Preview em iframe sandbox com console bridge (`postMessage`), switch de dispositivo e hot-reload com debounce.
- Contrato com o backend: `POST /api/generate {prompt, currentCode, mode}` → `{code, warnings[]}`; `GET /api/health`.

### C2 — Camada Agentic clássica (RAG · LLMs · MCP · Skills)
- **Planner → Builder → Reviewer** sobre LLM nativo; RAG TF-IDF 384d (W1) e `rag_kernel` 256d (Rust).
- **MCP**: W1 já roda servidor com 8 tools; R4 adiciona `forge-asset-mcp`, `forge-scene-mcp`, `forge-validate-mcp`.
- **Skills** versionadas: `blueprint-to-scene`, `pbr-material-recipe`, `hdri-lighting-recipe`, `gltf-optimization`.

### C3 — Camada Agentic nativa (nova, `src/agentic/`)
Tecido de orquestração **sem nenhum vendor externo** (Gemini/Argon/Minimax/Claude/Grok/Manus/ChatGPT/Nano): todo orquestrador declara `vendor: local-native`, `transport: inproc`, e a execução proíbe rede por construção.

1. **Grafo end-to-end** (`graph.mjs`)
   - `createGraph/addNode/addEdge`: DAG de trabalho; `addNode` exige dependências pré-registradas (ordem determinística).
   - `levels()`: nivelamento de Kahn; nós do mesmo nível executam em `Promise.all`; ciclos rejeitados com erro explícito.
   - `executeGraph(graph, input, ctx)`: injeta `fetch` que lança erro — qualquer tentativa de chamada externa explode; nós raiz recebem `input`, nós dependentes recebem `{depId: saída}`; resultado com `provenance: 'local-native-e2e'`.
2. **9 Orquestradores** (`orchestrators.mjs`) — mapeados nas camadas do CEREBRO:
   - `orx-reptil` (guarda de sobrevivência) · `orx-limbico` (memória) · `orx-cortex-input` (tokenização) · `orx-planner` (decomposição) · `orx-builder` (geração) · `orx-reviewer` (feedback) — camadas cerebrais;
   - `orx-miner` (ponte ForgeNet via `ctx.mine` injetável) · `orx-relay` (ponte GitHub Actions) · `orx-arbiter` (quórum ≥ maioria → `prossiga|escalar`).
   - `buildOrchestrationGraph()`: 9 nós, 5 níveis — raízes (reptil, limbico, cortex-input, relay) → planner → builder+miner → reviewer → arbiter.
3. **Canais aleatórios determinísticos** (`channels.mjs`)
   - PRNG `mulberry32(hashSeed FNV-1a)` — mesma seed ⇒ mesma sequência de sorteios (auditável, mesma família de hash do `dag_core` Rust).
   - `DORMANT_THRESHOLD_MS = 3 anos = 94.608.000.000 ms`; `isDormant()` por `lastSeenAt`.
   - `reconnect()`: máquina de estados `dormant → reconnecting → active|failed` com backoff exponencial `baseMs·2^i` e `probe` injetável (handshake local por padrão).
   - `loopPerpetuo()`: versão embutida/limitada — a perpetuidade real é o cron dos Actions.
4. **Força computacional x122** (`compute.mjs`)
   - `WORKFLOW_SCALE = 122`; `shardWorkload()` = 122 shards round-robin, desbalanceamento ≤ 1, nada perdido/duplicado.
   - `computeProfile()`: `lanes = min(122, nós)`, `speedup ≈ lanes`, `capacityIndex = Σ flops × lanes`; `saturate()` completa a frota até x122.
5. **Relay GitHub Actions** (`relay.mjs`)
   - `detectDormantWorkflows()`: dormência > 3 anos (ms ou ISO).
   - `dispatchPayload()`: `{event_type: 'forge-reestablish', workflow, ref: 'main', inputs: {reason, loop}}`.
   - `heartbeat()`: estado `{tick, at, loop: 'perpetuo', connections[], revived[], plan[], nextTickAt}` → `.forge/heartbeat.json`.
   - `loopInvariant()`: tick monotônico + conexões presentes — o loop nunca morre.
6. **SDK Agentic AI** (`sdk.mjs` + `native.mjs` + `tripo.mjs` + `geometry.mjs` + `livelink.mjs` + `gltf.mjs` + `pipeline.mjs`)
   - Interface compatível com `tripo3d.TripoClient` (tripo-python-sdk 1.x, apiv3): `text_to_model`, `image_to_model`, `multiview_to_model`, `text_to_image`, `texture_model`, `check_riggable`, `rig_model`, `retarget_animation`, `convert_model`, `smart_lowpoly`, `mesh_uv`, `mesh_segmentation`, `mesh_completion`, `import_model`, `wait_for_task`, `list_tasks`, `get_balance`, `get_usage`, `download_task_models`.
   - **Provider nativo** (padrão absoluto): ciclo de vida de tarefas in-process (queued→running→success, créditos FTOK por trabalho útil); geometria procedural determinística (icosfera V−E+F=2, simetria bilateral humanoide, primitivas por arquétipo); rig bípede 20 juntas nomes Mixamo; pesos de skin 2 influências normalizados; clipes procedurais idle/walk/run/jump (quaternions normalizados, tempos monotônicos); retarget 100% mapeado; câmera orbit/dolly para shots de live action.
   - **Export real**: glTF 2.0 válido (POSITION/NORMAL/JOINTS_0/WEIGHTS_0, skins + inverseBindMatrices, animações LINEAR, câmera) e GLB binário (header + chunk JSON + chunk BIN, magic `glTF` v2) — builder próprio com alinhamento de 4 bytes.
   - **Adaptador Tripo** (opt-in externo explícito): rotas apiv3 espelhadas (`/v3/generation/text-to-model`, `/v3/animations/rig|rig-check|retarget`, `/v3/mesh/segment|complete|decimate|uv`, `/v3/tasks/{id}`, `/v3/tasks/list`, `/v3/account/balance|usage`); exige `TRIPO_API_KEY` (`tsk_`) + escolha explícita de `provider:'tripo'`; `fetch` injetável para testes sem rede.
   - **Pipeline E2E** (`pipeline.mjs`): grafo 12 nós / 7 níveis (modelagem → ramo textura/rig_check/lowpoly/segmento → rig/uv/completar → live_action → export → miner → fabric); cada estágio vira tarefa ForgeNet (FTOK PoW) e é fatiado em x122 shards; `e2e_live()` espelha `scripts/e2e_live.py` (budget guard, casos PASS/FAIL, relatório JSON).

### C4 — ForgeNet (GPU descentralizada, `src/forgenet/`)
1. **Ledger** — bloco = {index, prevHash, timestamp, tasks[], nonce, miner, reward}; `hash = SHA256(header)`; válido se prefixo `'0'×difficulty`; gênese isenta de PoW; `reward = tasks.length × FTOK_PER_TASK` (proof-of-useful-work conceitual — sem pré-mineração, sem teto).
2. **Scheduler reativo** — cota proporcional a flops, sobras ao nó menos carregado, `estimateEta = costFlops/flops`.
3. **LoRA + Tor** — adapter = {baseModel, rank, alpha, weightsHash(sha256)}; id = SHA256(`base|rank|alpha|hash`)[:24]; circuito onion v3 de 3 saltos determinístico por seed (`^[a-z2-7]{56}\.onion$`).
4. **FullNode** — mempool + cadeia; `mineBatch()`; `planExecution()` entre si e pares; `syncFrom()` adota apenas cadeia mais longa **válida**.

### C5 — Camada de dados
- `data/libraries.json` — 77 bibliotecas exatas, 9 categorias, {id, name, category, license, language, url, focus}; unicidade global de id/name/url; HTTPS obrigatório.
- `data/assets.json` — 8 fontes (5 CC0-first: Poly Haven, AmbientCG, Kenney, Poly Pizza, NASA); regra dura ≥ 3 CC0.

### C6 — Loop perpétuo (GitHub Actions, `.github/workflows/`)
| Workflow | Cadência | Passos |
|---|---|---|
| `agentic-heartbeat` | `*/30 * * * *` + dispatch | validate → 50 testes → grafo E2E → grava `.forge/heartbeat.json` → commit `chore(forge): heartbeat tick N` |
| `agentic-relay` | `15 * * * *` + dispatch | `channel-relay.mjs` → grava `.forge/relay-plan.json` → commit → se plano não vazio, `gh workflow run agentic-heartbeat.yml` |
| `agentic-sdk-e2e` | `5 * * * *` + dispatch | 21 testes SDK → `sdk-e2e-live.mjs` (pipeline E2E + PoW FTOK) → grava `.forge/e2e-live.json` + `.forge/asset.glb` → commit |
| `forgenet-tick` | `*/15 * * * *` + dispatch | `forgenet-tick.mjs`: indexa 77 libs + 8 fontes CC0 no mempool → minera blocos PoW (difficulty 4) → grava `.forge/ledger-state.json` → commit |
| `fabric-rebalance` | `20 * * * *` + dispatch | `fabric-rebalance.mjs`: scheduler ponderado + fatiamento x122 → grava `.forge/fabric.json` → commit |
| `chain-perpetuo` | `45 * * * *` + dispatch | **Orquestrador-meta**: `gh workflow run` dos outros 5 (permissions `actions: write`) — fecha o loop perpétuo e reativa Actions adormecidas |

- `concurrency: cancel-in-progress: false` — ticks se enfileiram; o loop não se cancela.
- Dormência: limiar de **3 anos** aplicável a qualquer workflow do inventário — workflows legados (ci, shader-gate) podem ser reativados por `--revive <nome>` ou pelo plano do heartbeat.
- Tolerante a merges parciais: `agentic-heartbeat.mjs` importa ForgeNet via `import()` dinâmico com fallback para stub.

### C7 — Runtime alvo
- Godot (MIT) como runtime padrão da Forge; Unreal/Unity como alvos de export; assets CC0 entram direto no pipeline (Blender + Poly Haven). Matriz por perfil (indie sem orçamento / indie médio+mobile / AAA) no README.

## 2. Fluxo end-to-end

```
Usuário (prompt) → orx-cortex-input (tokenização) ┐
CEREBRO memória   → orx-limbico                    │ nível 0 (paralelo)
Regras            → orx-reptil (gate)              │
Conexões          → orx-relay (dormência >3 anos)  ┘
        ↓ nível 1
orx-planner (objetivo → grafo de tarefas)
        ↓ nível 2 (paralelo)
orx-builder (artefatos via Skills)   orx-miner (mempool → PoW → FTOK)
        ↓ nível 3                    ↓
orx-reviewer (contratos: licença, perf, polígonos)
        ↓ nível 4
orx-arbiter (quórum 4 votos → prossiga|escalar)
        ↓
Publicação: tarefas de GPU no mempool ForgeNet → fullnodes mineram → FTOK
Delta LoRA publicado via circuito onion v3 de 3 saltos (LoRA+Tor)
GitHub Actions: heartbeat a cada 30 min + relay por hora → loop perpétuo
```

## 3. Modelo de ameaças

| Ameaça | Mitigação | Teste |
|---|---|---|
| Adulteração de payload ForgeNet | quebra `hash` do bloco → `validate()=false` | ✅ forgenet #3 |
| Cadeia inválida propagada por peer | `syncFrom()` rejeita cadeia que não valida | ✅ forgenet #13 |
| Replay de tarefa | id determinístico do payload; janela de replay (R3) | 📋 R3 |
| Enumeração de IPs | circuito onion v3 de 3 saltos (simulação determinística hoje) | ✅ forgenet #10 |
| Sybil mining | reputação por histórico de blocos válidos (R3) | 📋 R3 |
| Dependência silenciosa de vendor externo | `executeGraph` injeta `fetch` que lança; orquestradores `local-native` | ✅ agentic #5, #2 |
| Ciclo no grafo de agentes | nivelamento de Kahn rejeita | ✅ agentic #4 |
| Loop morto (Actions esquecidas) | heartbeat 30 min + relay 1 h + dormência >3 anos + re-dispatch automático | ✅ agentic #15, #16 |
| Aleatoriedade não reproduzível | PRNG mulberry32 + seed FNV-1a determinística | ✅ agentic #9 |

## 4. Matriz de licenças

| Camada | Licença | Nota |
|---|---|---|
| Código Node/Rust do repo | MIT | protótipo educacional, sem promessa financeira |
| Catálogo/assets data | MIT (dados) | licenças dos itens citados permanecem as originais |
| Assets CC0 (Poly Haven etc.) | CC0 | domínio público, sem cadastro/paywall |
| Sketchfab/Fab/OpenGameArt | por item | verificação obrigatória no validate-mcp (R3) |
| DCCs proprietários | EULA do fabricante | citados como referência de pipeline |

## 5. Contratos de teste (50 no total)

**ForgeNet — 13** (`test/forgenet.test.mjs`):
1. PoW difficulty=4 gera hash `0000…` e cadeia valida; 2. mempool limita tarefas por bloco; 3. adulteração de payload invalida cadeia; 4. nonce coberto pelo hash; 5. scheduler distribui 100% sem duplicação ponderado por flops; 6. estratégia desconhecida rejeitada; 7. ETA inversamente proporcional a flops; 8. onion v3 aceita 56 chars/rejeita 55; 9. LoRA id determinístico + validações; 10. circuito 3 saltos distintos; 11. fullnode exige onion + rejeita self-peer; 12. escalonamento entre pares cobre tudo; 13. sync adota cadeia mais longa válida e rejeita adulterada.

**Agentic — 16** (`test/agentic.test.mjs`):
1. ≥ 7 orquestradores únicos `local-native`/`inproc`; 2. zero referência a vendors proibidos (Gemini/Argon/Minimax/Claude/Grok/ChatGPT/Manus/Nano); 3. ordem topológica respeita deps + aresta redundante; 4. ciclo detectado e rejeitado; 5. `executeGraph` sem rede (fetch explode); 6. nós independentes executam em paralelo; 7. grafo orquestrado E2E: 9 nós, 5 níveis, ponte ForgeNet+relay, consenso `prossiga`; 8. sem `ctx.mine` o miner degrada para stub; 9. PRNG determinístico por seed; 10. dormência no limiar exato de 3 anos; 11. reativação com backoff exponencial [2,4,8] + caminho failed + canal ativo intocado; 12. `loopPerpetuo` revive adormecidos no primeiro tick; 13. `shardWorkload` = 122 shards, sem perda/duplicação, desbalanceamento ≤ 1; 14. `computeProfile` satura x122 com `capacityIndex = Σflops×122`; 15. dormência de workflows > 3 anos detectada (ms e ISO); 16. plano de reestabelecimento + heartbeat com invariante do loop perpétuo.

**SDK Agentic — 21** (`test/agentic-sdk.test.mjs`):
1. icosfera com topologia fechada (V−E+F=2) em subdiv 0..3; 2. malha determinística por prompt/seed; 3. arquétipos por palavra inteira (pt/en) sem falso positivo; 4. simetria bilateral humanoide; 5. normais unitárias + índices válidos; 6. decimador reduz vértices e descarta degenerados; 7. primitivas com winding consistente; 8. rig bípede 20 juntas hierarquia/nomes Mixamo; 9. pesos de skin normalizados; 10. clipes procedurais determinísticos com quaternions normalizados; 11. retarget 100% mapeado + câmera orbit/dolly; 12. glTF 2.0 válido com skin/animações/câmera e buffer base64 exato; 13. ciclo nativo completo modelagem→textura→rig→retarget→GLB (magic/v2/comprimento); 14. GLTF exportável + lowpoly/uv/segmentação/completion/import; 15. política de vendor: nativo padrão mesmo com `TRIPO_API_KEY` no ambiente; 16. adaptador tripo: rotas apiv3 + auth Bearer + região cn + erros HTTP; 17. `e2e_live` nativo: ≥ 13 casos PASS dentro do orçamento; 18. grafo E2E live action 12 nós/7 níveis com fetch proibido; 19. pipeline e2e + ForgeNet: PoW/FTOK reais, x122 shards, ledger válida; 20. pipeline sem `ctx.mine` degrada para stub; 21. euler→quat identidade/ortogonalidade.
