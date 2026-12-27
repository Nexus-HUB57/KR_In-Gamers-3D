# Blueprint 10 · ForgeOpt — Otimização Forge3D + ForgeNet end to end (R8)

> **Status: entregue.** Prova executável: `npm run forgeopt:validate` (10 gates, exit 0/1)
> → `reports/forgeopt_validation.json`. Suíte: 155 testes verdes (137 herdados + 18 ForgeOpt).

## 1. Escopo e doutrina

Otimizar ForgeNet e Forge3D Studio **sem mudar a semântica observável** onde ela é
contrato (hash de bloco, bytes do prefilter, resultado do escalonamento por
contagem, valores de referência da Studio) e **documentar honestamente** onde a
semântica muda por design (dedupe de replay, timestamp congelado no PoW,
novas estratégias opt-in). Doutrina do repo preservada: zero deps, zero rede,
determinismo por construção, gates exit 0/1 com artefato de prova versionado.

## 2. As seis otimizações

| # | Otimização | Arquivo | Contrato de equivalência |
|---|---|---|---|
| O1 | **Dedupe de replay no mempool** | `src/forgenet/ledger.mjs` | id determinístico = sha256 do payload (slice 16). Reenvio idêntico: contabilizado em `stats.duplicates`, **não re-entra** na mempool; reenvio **pós-mineração** também rejeitado (`minedIds`) — trabalho já pago em FTOK não pode ser re-minerado. Tarefas distintas: zero falso positivo (testado). Item 📋 R3 → ✅ |
| O2 | **Caminho quente do PoW** | `src/forgenet/ledger.mjs` | Header JSON montado 1× por bloco (`prefixo + nonce + sufixo`); por tentativa só concatena o nonce e computa o sha256. **Prova byte a byte**: mesmo snapshot (tasks/prev/miner/timestamp fixos) → legacy (1 stringify por nonce) e otimizado produzem **mesmo hash e mesmo nonce**. Timestamp congelado durante a busca (header estável, como no Bitcoin); parâmetro `timestamp` opcional viabiliza busca de nonce **re-executável** |
| O3 | **`weighted-lpt` no escalonador** | `src/forgenet/scheduler.mjs` | Nova estratégia **opt-in** (default `weighted` intacto — gates do pool seguem verdes). Ordena tarefas por custo desc (empate: ordem original → determinístico) e atribui cada uma ao nó de **menor tempo acumulado** (Graham 1969, 2-aprox). Frota do pool com carga quase uniforme: makespan igual (honesto); carga heterogênea: **−19,6% de makespan** |
| O4 | **Reputação anti-Sybil** | `src/forgenet/reputation.mjs` (novo) + `node.mjs` | Score determinístico por história **verificável**: newcomer entra com teto `newcomerCap=10`; primeiro **bloco válido** promove a `peer` (+2/bloco, +0.25/tarefa); **slash −15** por ofensa verificável (cadeia inválida oferecida na sync); clamp [0,100]; ranking determinístico (score desc, empate por id). Integrado ao `ForgeFullNode`: `mineBatch` credita, `syncFrom` aplica slash/credita blocos do par adotado. Item 📋 R3 → ✅ |
| O5 | **`minDistance` com grade espacial** | `src/studio/poisson.mjs` | Grade adaptativa exata e determinística (célula inicial diag/16; refinamento `c = √melhor ≥ d*` → passo seguinte compara o par verdadeiro; parada com prova). **Bit a bit idêntica** ao oráculo O(n²) (`minDistanceNaive`, mantido no módulo como oracle) em 7 conjuntos: poisson real (seeds 57/1/999 — valores de referência pinados) + duplicatas, colineares, par 1e-12, caixa 1e7, pseudo-grid 300. Típico O(n·k) em vez de O(n²) |
| O6 | **Prefilter envmap otimizado** | `src/studio/envmap.mjs` | Kernel gaussiano em **cache** por `(radius|sigma)` (6 faces do mesmo σ → 5 hits) + passe 1D com **interior sem módulo** (taps contíguos `base + k·step`; bordas mantêm wrap original). Ordem de acumulação k ascendente preservada → **saída byte a byte idêntica**: resumos sha256 capturados ANTES da otimização (kernel, prefilter r0.5, mip chain) pinados no gate e nos testes |

## 3. Gate executável (10 verificações) + TICK 9 do loop perpétuo

`scripts/forgeopt-validate.mjs` — mesmo formato dos demais gates (exit 0/1):

1. `mempool_replay_dedupe` — 3 envios idênticos → 1 tarefa; replay pós-mineração rejeitado
2. `pow_hotpath` — otimizado ≡ legacy (hash + nonce byte a byte, tries idênticos); cadeia válida
3. `pow_stringify_saved` — 1 stringify/bloco vs `tries` do legacy (estrutural, determinístico)
4. `lpt_makespan` — invariante 77/77 nas 17 lanes + ganho determinístico em carga adversária
5. `sybil_reputation` — teto de entrada, promoção por bloco, slash, clamp [0,100]
6. `fullnode_rep` — crédito de bloco próprio, slash em par inválido, crédito na adoção válida
7. `studio_mindistance` — grade ≡ oráculo bit a bit (7 conjuntos + referência pinada)
8. `studio_envmap_bytes` — kernel + prefilter ≡ resumos pré-ForgeOpt; cache hits ≥ 6
9. `regression_suite` — `npm test` completo verde (≥ 155 testes, 0 falhas)
10. `proof_artifact` — `reports/forgeopt_validation.json` gravado e conferido

Automatizado no **9º tick** do loop perpétuo (`.github/workflows/forgeopt-validate.yml`,
a cada 2 h no minuto 30 — deslocado do lora-tor-sync): roda o gate com a suíte
de regressão completa e persiste a prova com `pull --rebase -X theirs` + 3
tentativas e jitter (padrão dos ticks à prova de corrida).

## 4. O que NÃO mudou (contratos intactos)

- **8 gates da Studio** (`npm run studio` 8/8) — bytes do prefilter e distância
  mínima do poisson preservados; auditor G100 e skills intactos.
- **Pool E2E** (`npm run pool:e2e` 8/8) — frota 17 nós / 142 slots-flop,
  alturas `[3,1,1]→[3,3,3]`, makespan pré/pós e invariante x122 inalterados.
- **9Router** (`npm run router:sync` 6/6) — cripto AI↔AI e sync de deltas LoRA intocados.
- **Investimento** (`npm run investment:validate` 8/8) — plano 1 BTC byte-idêntico.
- **API do ledger/scheduler** — assinaturas compatíveis: `mineBlock(miner, maxTasks)`
  e `schedule(tasks, nodes)` continuam válidos; novos parâmetros são opcionais.

## 5. Roadmap residual (herdado, fora do escopo ForgeOpt)

- Cliente Tor real para circuitos onion (R3+ — exige rede, fora da doutrina zero-rede);
- janela de replay global entre nós (hoje o dedupe é por ledger);
- RAG sobre `data/assets.json` + adapter neural ONNX opcional (R5);
- frota de fullnodes em GPU pública real + FTOK por render verificado (R6).
