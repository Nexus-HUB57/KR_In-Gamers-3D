# Checklist da auditoria Forge3D + ForgeNet — 2026-12-25

Fonte: `docs/AUDITORIA_FORGE3D_FORGENET_2026-12-25.md` (main auditada
`d005f4c`; este checklist nasceu na frente P0 loop/protection/órfãs sobre
a main `1ac6c1c`). Regra: item só é **cumprido/provado** com evidência
(teste, PR, commit, número medido); item de outra frente fica
**em execução** até a frente dona publicar a prova — nada aqui inventa
estado alheio. Merge de PR é sempre de Lucas; "cumprido neste PR" só
vigora na main após o merge dele.

## Críticos/altos

| # | Apontamento | Frente responsável | Estado | Evidência |
|---|---|---|---|---|
| C1 | BAIT identidade pública: `agentPubkey = sha256(agent_id)`, claim/compra sem assinatura 48–72×/dia, compra automática por flag da loja até 24 BAIT/dia, ledger corrompido vira vazio, fatal sai exit 0, contradição Fase 0 × treasury | BAIT | em execução — frente BAIT | branch `fix/bait-payroll-reconciliacao-forgenet-20261225` existia em 2026-12-25; prova é da frente |
| C2 | Coordenador ForgeNet zero auth: rotas abertas, bind 0.0.0.0, HTTP puro | ForgeNet/coordenador | em execução — frente ForgeNet | aguardando PR/prova da frente |
| C3 | Identidade de nó impersonável: `registerNode` não amarra nodeId↔chave e sobrescreve nó zerando reputação | ForgeNet/coordenador | em execução — frente ForgeNet | aguardando PR/prova da frente |
| C4 | Poison job: payload inválido mata worker remoto e trava fila; submit não valida | ForgeNet/coordenador | em execução — frente ForgeNet | aguardando PR/prova da frente |
| C5 | `syncFrom` aceita cadeia forjada (só confere prevHash; reward 999999 adotado) | ForgeNet/coordenador | em execução — frente ForgeNet | aguardando PR/prova da frente |
| C6 | Loop amplificado: 281 persist/dia de schedules + 192/dia de re-dispatch do chain = 473/dia; ~50 branches `loop/*`, 49 órfãs, main sem branch protection, merge sem `--match-head-commit`, persist <10% | P0 loop/protection/órfãs (esta frente) | cumprido neste PR (vigora após merge) + protection parcial provada já ativa | ver seção P0 abaixo |
| C7 | Suíte refém do PoW: forgenet-e2e ≈98% dos 160 s, difficulty 4, CI paga PoW 4–5×/ciclo, sem cache cargo | CI/P1 | em execução — frente CI | aguardando PR/prova da frente |
| C8 | Verificação = custo dobrado: coordenador reexecuta 100% | ForgeNet (degrau 2) | pendente — desenho no degrau 2 | auditoria: só ganha com job de forja + verificação barata |

## Médios

| # | Apontamento | Frente responsável | Estado | Evidência |
|---|---|---|---|---|
| M1 | Duas ForgeNets que não se falam; 3 sistemas de identidade; 4 parsers GLB divergentes; `measureGlb` confia nos accessors declarados | ForgeNet | em execução — frente ForgeNet | aguardando PR/prova da frente |
| M2 | Router/lora-tor: onion determinístico público ~4 bits/char, AES-GCM com IV derivado do plaintext + hash em claro, ECDH sem autenticação | Segurança/router | em execução — frente segurança | aguardando PR/prova da frente |
| M3 | Studio: XSS via innerHTML sem escape/CSP; aba ForgeNet lê feed inexistente na main; painel sem data nem selo "local · 0 nós externos"; budget soma LODs × teto LOD0; sem ação operável; acessibilidade parcial | Studio | em execução — frente Studio | aguardando PR/prova da frente |
| M4 | MCP: `resolveAssetPath` permite caminho fora do repo; SDK download com path traversal/SSRF potencial | MCP/segurança | em execução — frente MCP | aguardando PR/prova da frente |
| M5 | Capacidade autodeclarada e decorativa (claim FIFO); recibo sem timestamp/nonce/contexto e assinatura descartada no feed; sem persistência; lease não conferido na conclusão | ForgeNet | em execução — frente ForgeNet | aguardando PR/prova da frente |
| M6 | Workflows sem `timeout-minutes`, `fetch-depth: 0`, Actions por tag mutável, Node 20 nos ticks × 22 no CI | CI/P1 (+ esta frente nos workflows tocados) | parcial cumprido neste PR; resto em execução — frente CI | `chain-perpetuo` timeout 10 min + fetch-depth 1; `ci` (gates) timeout 20 min; demais workflows são da frente CI |

## Roadmap P0 — parar a sangria (esta frente)

| Item | Estado | Evidência (números medidos em 2026-12-25) |
|---|---|---|
| Desligar re-dispatch em lote do chain-perpetuo sem matar o loop nem mudar cadências | cumprido neste PR (vigora após merge) | Antes: schedules 281 persist/dia (heartbeat 48 + relay 24 + sdk 24 + bait 48 + brain 1 + fabric 24 + forgenet-e2e 4 + forgenet-tick 96 + lora-tor 12) + chain 24×8=192 duplicados = 473/dia. Depois: chain é watchdog, 0 dispatch em operação normal, só re-dispacha workflow com último run >3× a cadência declarada → 281/dia (−40,6%). Lógica provada local com stub de `gh` nos 3 casos (vivo não dispacha; adormecido dispacha; sem run dispacha) |
| Gates duplicado por tick (amplificação de CI) | cumprido neste PR (vigora após merge) | Medido: PR de tick tinha 2 runs `gates` no mesmo head (workflow_dispatch do persist + pull_request) e um 3º no push da main após o merge; na PR #43 um falhou e o outro passou no mesmo head `3435fba`. `ci.yml` ganha `paths-ignore: ['.forge/**', 'data/brain/state.json']` em push/pull_request → 1 gates por tick (o do dispatch, que o persist aguarda) |
| Merge com `--match-head-commit` no `loop-pr-persist.sh` | cumprido neste PR (vigora após merge) | Head capturado no commit do tick; merge recusa head trocado após o gates verde (falha visível, PR aberta p/ Lucas); PR já mergeada conta como sucesso. `bash -n` OK |
| Timeouts nos workflows tocados | cumprido neste PR | chain 10 min; gates 20 min (runs medidos 207–339 s em 2026-12-25) |
| Branch protection na main | parcial provado e já ativo; required check pendente pós-merge | Ativo via API em 2026-12-25 e provado por GET: PR obrigatório (approvals 0), force push bloqueado, deleção da main bloqueada, `enforce_admins=false` (bypass de admin mantido). Required status check `gates` NÃO ativado ainda: com o gates duplicado atual (PR #43: um `gates` falhou e outro passou no mesmo head), exigir o check antes do dedup deste PR mergear arrisca travar o loop. Desenho seguro: após o merge deste PR (1 gates/tick), ativar `required_status_checks: {strict: false, contexts: ["gates"]}` — `strict` precisa ser false, senão tick criado de main antiga trava esperando update-branch |
| delete-branch-on-merge | pendente pós-merge | Hoje `false` (medido via API). Ativar junto com o required check, após o merge: o persist novo já trata PR já-mergeada como sucesso, então o auto-delete não quebra o tick; ativar antes arriscaria o `gh pr merge --delete-branch` atual falhar após merge bem-sucedido |
| Apagar branches ancestrais já contidas na main | provado (ver números) | Antes: 83 branches (main + 49 `loop/*` + 33 não-loop). Compare `main...branch` via API nas 82: as 33 não-loop tinham ahead=0 (ancestrais já contidas na main, PRs mergeadas sem delete-branch-on-merge) e foram apagadas em 2026-12-25 (33/33, HTTP 204). Depois: 50 branches (main protegida + 49 `loop/*`) |
| Reaper de órfãs >2h | pendente — desenho seguro registrado, não implementado | Não apagar `loop/*` com commits não mergeados sem prova de superação (ledger BAIT vive nessas branches). Desenho: workflow agendado que só apaga branch `loop/*` sem PR aberto E (ahead=0 na main OU estado do tick comprovadamente superado por tick posterior mergeado do mesmo slug), com relatório no log; nunca apagar ahead>0 de slug `bait-treasury` sem reconciliação com a mainnet. Implementação é frente própria, com aprovação de Lucas por ser automação destrutiva |
| Órfãs ahead>0 restantes | pendente — decisão de Lucas/coordenação | Restam 49 `loop/*`, todas ahead=1 (1 commit de estado de tick não mergeado), de 2026-12-24T13:02Z a 2026-12-25T04:05Z: bait-treasury 6, fabric 6, forgenet-tick 6, heartbeat 6, relay 6, sdk-e2e 6, forgenet-e2e 5, brain 4, lora-tor 4. Não apagadas: sem prova de superação tick a tick, e 6 são do ledger BAIT — apagar destruiria estado não reconciliado. Saem pelo reaper desenhado acima ou por decisão de Lucas |

## Degrau 0 — verdade e trava

| Item | Frente | Estado | Evidência |
|---|---|---|---|
| Amarrar nodeId↔chave + prova de posse, recusar sobrescrita | ForgeNet | em execução — frente ForgeNet | aguardando PR/prova |
| Auth token + bind 127.0.0.1 padrão no coordenador | ForgeNet | em execução — frente ForgeNet | aguardando PR/prova |
| Validar payload no submit | ForgeNet | em execução — frente ForgeNet | aguardando PR/prova |
| Escapar Studio, exibir data/selo local/ressalva LOD0 | Studio | em execução — frente Studio | aguardando PR/prova |
| Gerar feed no CI ou remover aba ForgeNet do Studio | Studio/CI | em execução — frente Studio | aguardando PR/prova |
| Persistir fila/recibos e exportar assinatura | ForgeNet | em execução — frente ForgeNet | aguardando PR/prova |
| Frase correta hoje ("coordenador central, workers distribuíveis, nenhum nó externo medido") em toda superfície | Docs/estado-real | em execução — frente docs | branch `docs/readme-estado-real-20261225` existia em 2026-12-25 |

## P1 — CI proporcional

| Item | Frente | Estado | Evidência |
|---|---|---|---|
| Memoizar E2E + difficulty 2 em teste + cache tasksRoot (160 s → <10 s) | CI/P1 | em execução — frente CI | aguardando PR/prova |
| Cache cargo | CI/P1 | em execução — frente CI | aguardando PR/prova |
| Incluir bait-circulation e gate 10 no CI | CI/P1 | em execução — frente CI | aguardando PR/prova |
| Timeouts em todos os workflows | CI/P1 | parcial nesta frente (chain + gates); resto em execução — frente CI | ver M6 |
| fetch-depth 1 | CI/P1 | parcial nesta frente (chain); resto em execução — frente CI | ver M6 |

## BAIT (decisão vigente de Lucas de deixar rodar não relitigada)

| Item | Frente | Estado | Evidência |
|---|---|---|---|
| Kill-switch + aprovação humana na 1ª compra | BAIT | em execução — frente BAIT | aguardando PR/prova |
| Allowlist de contrapartes | BAIT | em execução — frente BAIT | aguardando PR/prova |
| Idempotência verificada | BAIT | em execução — frente BAIT | aguardando PR/prova |
| Fatal ≠ exit 0 | BAIT | em execução — frente BAIT | aguardando PR/prova |
| Rotação do ledger | BAIT | em execução — frente BAIT | aguardando PR/prova |
| Reconciliar contradição documental Fase 0 × treasury | BAIT/docs | em execução — frente BAIT | aguardando PR/prova |

## Degraus seguintes

| Item | Estado | Evidência/condição |
|---|---|---|
| Degrau 1 — nó externo medido (TLS/token, rate limit) | bloqueado — autorização de Lucas | auditoria exige autorização; frase permitida só após medição |
| Degrau 2 — job de forja receita→GLB, payload por hash/cache, verificação mais barata que execução | pendente | porta de saída medida; sem isso, tirar "rede" do roadmap |
| Degrau 3 — paralelismo real (processos/máquinas, speedup medido) | pendente | depende do degrau 2 |
| Degrau 4 — federação de dois coordenadores | pendente | depende dos degraus 1–3 |
| Degrau 5 — abertura/incentivos só com compliance, desacoplado de KRC/BAIT | bloqueado — compliance | decisão de Lucas + compliance |
