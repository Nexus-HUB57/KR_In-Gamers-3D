# Blueprint 11 · ForgeNet — janela de replay GLOBAL entre nós (TICK 10)

> **Status: entregue.** Prova executável: `npm run forgenet:validate` (8 gates, exit 0/1)
> → `reports/forgenet_replay_validation.json`. Suíte: 165 testes verdes (155 herdados + 10 O7).

## 1. A lacuna fechada

O ForgeOpt entregou o **dedupe de replay por ledger** (O1, blueprint 10): id
determinístico = sha256 do payload, reenvio idêntico não re-minera trabalho.
Mas o dedupe era **por ledger** — item residual §5 do blueprint 10. Consequência
honestamente documentada: a mesma tarefa podia entrar na mempool de dois nós
distintos e ser minerada duas vezes, **pagando FTOK em dobro pelo mesmo
trabalho** (dupla remuneração de useful-work na frota).

## 2. O7 — janela de replay global (`src/forgenet/replay.mjs`)

| Componente | Contrato |
|---|---|
| `seen` (Map id→seq, FIFO, capacidade 4096) | Ids reservados na mempool de QUALQUER nó. Map itera em ordem de inserção → eviction determinístico (o mais antigo sai primeiro). Janela finita = memória limitada; id evictado **não minerado** pode re-entrar (tradeoff honesto, documentado) |
| `mined` (Set vitalício) | Id minerado em qualquer nó **nunca sai** — cresce junto com o próprio histórico da cadeia; anti-replay tão vitalício quanto o `minedIds` do O1. Registro idempotente (não dupla-conta) |
| `claim(id)` | Reserva de mempool: `false` se conhecido em qualquer nó (replay de frota); `true` e registra caso contrário |
| `recordMined(id, {foreign})` | Registro vitalício; `foreign` marca id minerado em outro nó e registrado pela primeira vez **via adoção de cadeia** (auditoria) |
| Doutrina | Zero deps, zero rede, determinismo por construção — a frota compartilha a janela **por referência** (modelo de registro em gossip, sem transporte) |

## 3. Integração (tudo opcional — contrato dos gates herdado intacto)

- `ForgeLedger.submitTask(task, { window })` — consulta e reserva na janela;
- `ForgeLedger.mineBlock(miner, maxTasks, { timestamp, window })` — `recordMined` por tarefa minerada;
- `ForgeLedger.pruneMinedIds(minedSet)` — mempool local perde o que a frota já pagou (fecha o caso adversário de mempools duplicadas pré-janela);
- `ForgeFullNode({ replayWindow })` — janela compartilhada; `mineBatch(maxTasks, opts)` repassa a janela e aceita `{ timestamp }` (prova re-executável);
- `ForgeFullNode.syncFrom(remote)` — adoção da cadeia mais longa válida registra todo o trabalho adotado como `mined` estrangeiro e poda a mempool local;
- `spinFullnodes({ replayWindow })` — trio de fullnodes do aporte (17 nós / 142 slots-flop) compartilha a janela.

**Sem a janela (default `null`) o comportamento é byte-idêntico ao estado pós-O1** — provado no gate `standalone_equivalence` (hash + nonce byte a byte) e nos testes.

## 4. Gate executável (8 verificações) + TICK 10 do loop perpétuo

`scripts/forgenet-validate.mjs` — mesmo formato dos demais gates (exit 0/1):

1. `replay_window_fifo` — FIFO determinístico, reinserção honesta, vitalício idempotente
2. `cross_node_replay_blocked` — 9 tarefas + 9 replays → 9 ids minerados 1× cada; FTOK=9 (não 18); replay pós-mineração bloqueado nos 3 nós
3. `no_false_positives` — 12 tarefas distintas em 2 nós → 12 aceitas; payloads distintos nunca colidem no id
4. `standalone_equivalence` — `window=null` ≡ default byte a byte; dedupe O1 intocado
5. `sync_foreign_adopt` — dupla mempool adversária → adoção registra 1 estrangeiro, poda mempool, id aparece exatamente 1× na cadeia final
6. `pool_trio_global` — trio do aporte com 1 janela por referência; replay bloqueado nos 2 pares; cadeias válidas e convergidas; default intacto
7. `regression_suite` — `npm test` completo verde (≥ 165 testes)
8. `proof_artifact` — `reports/forgenet_replay_validation.json` gravado e conferido

Automatizado no **10º tick** do loop perpétuo (`.github/workflows/forgenet-replay.yml`,
a cada 2 h no minuto 50 — deslocado dos demais ticks): roda o gate com a suíte
de regressão completa e persiste a prova com `pull --rebase -X theirs` + 3
tentativas e jitter (padrão dos ticks à prova de corrida).

## 5. O que NÃO mudou (contratos intactos)

- **8 gates da Studio** (`npm run studio` 8/8) e bytes de prefilter/poisson;
- **Pool E2E** (`npm run pool:e2e` 8/8) — frota 17 nós / 142 slots-flop, x122, makespan pré/pós;
- **ForgeOpt** (`npm run forgeopt:validate` 10/10) — O1–O6 com referências byte a byte;
- **9Router** (`npm run router:sync` 6/6) e **investimento** (`npm run investment:validate` 8/8);
- API do ledger/scheduler — assinaturas compatíveis; novos parâmetros são opcionais.

## 6. Roadmap residual (atualizado)

- Cliente Tor real para circuitos onion (R3+ — exige rede, fora da doutrina zero-rede);
- RAG sobre `data/assets.json` + adapter neural ONNX opcional (R5);
- frota de fullnodes em GPU pública real + FTOK por render verificado (R6);
- ~~janela de replay global entre nós~~ → **entregue neste blueprint (O7)**.
