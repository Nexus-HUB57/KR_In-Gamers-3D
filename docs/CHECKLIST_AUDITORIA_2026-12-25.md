# Checklist da auditoria Forge3D + ForgeNet — 2026-12-25

Fonte: `docs/AUDITORIA_FORGE3D_FORGENET_2026-12-25.md` (main auditada
`d005f4c`; este checklist nasceu na frente P0 loop/protection/órfãs sobre
a main `1ac6c1c`, na PR #46). Regra: item só é **cumprido/provado** com
evidência (teste, PR, commit, número medido); nada aqui inventa estado
alheio. Merge de PR é sempre de Lucas.

**Consolidação de 2026-12-25 (pós-merge das frentes):** as PRs #46, #47,
#48 e #49 foram mergeadas por Lucas em 2026-12-25 às 07:37–07:38 UTC
(04:37–04:38 BRT). Portanto os itens abaixo marcados "cumprido — mergeado"
já **vigoram na main**; não são mais "cumprido em PR aguardando merge".
Esta consolidação é só documental (PR docs separada, porque a branch da
#46 já foi mergeada e atualizá-la não entraria em PR nenhuma) e também só
vigora na main após o merge de Lucas. Item não cumprido continua nomeado
como pendente/bloqueado — consolidação não apaga pendência.

| Frente | PR | Head final | Gates no head | Merge na main |
|---|---|---|---|---|
| P0 loop/protection/órfãs | #46 | `45d4dca` | success | `e46f679` |
| Degrau 0 (ForgeNet/Studio) | #47 | `fbb4de6` | success | `0d77421` |
| P1 CI proporcional | #48 | `dc382de` (merge da main na branch; head de conteúdo relatado pela frente: `120072c`) | success | `ee5360e` |
| BAIT defensivo | #49 | `74d8137` | success | `4a805e4` |

Nota honesta de contagem: as frentes rodaram em paralelo sobre a mesma
main, então os totais relatados não se somam de cabeça — #47 relatou
`npm test` 207/207 (190 + 17 novos do Degrau 0) e #48 relatou 200/200 em
5,4 s (190 + 9 bait-circulation + 1 difficulty-4). O total combinado na
main pós-merge é o que o gates desta PR docs executar, não uma soma
inventada aqui.

## Críticos/altos

| # | Apontamento | Frente responsável | Estado | Evidência |
|---|---|---|---|---|
| C1 | BAIT identidade pública: `agentPubkey = sha256(agent_id)`, claim/compra sem assinatura 48–72×/dia, compra automática por flag da loja até 24 BAIT/dia, ledger corrompido vira vazio, fatal sai exit 0, contradição Fase 0 × treasury | BAIT | **parcial cumprido — mergeado (#49); núcleo pendente por decisão vigente** | Cumprido: kill-switch `vars.BAIT_KILL_SWITCH=1` (padrão desligado/ausente = comportamento atual, sistema segue rodando), ledger corrompido gera backup `.corrupt-<timestamp>` + aborta antes de qualquer POST, fatal sai exit 1, idempotência provada, contradição documental Fase 0 × treasury reconciliada. **Não corrigido, por decisão vigente de Lucas de deixar rodar (não relitigada): identidade pública sem assinatura e compra armada por `settlement_proof` sem aprovação humana** — o kill-switch é o freio, não a correção da identidade |
| C2 | Coordenador ForgeNet zero auth: rotas abertas, bind 0.0.0.0, HTTP puro | ForgeNet/coordenador | **cumprido — mergeado (#47), com ressalva TLS** | Bind padrão `127.0.0.1` por construção; fora do loopback exige `FORGENET_TOKEN` (Bearer timing-safe), rate limit por IP (429), teto de corpo 24 MB, `/health` público mínimo. Ressalva nomeada: HTTP puro — token em rede aberta exige TLS/reverse proxy na frente; não expor direto à internet (ver Degrau 1, bloqueado) |
| C3 | Identidade de nó impersonável: `registerNode` não amarra nodeId↔chave e sobrescreve nó zerando reputação | ForgeNet/coordenador | **cumprido — mergeado (#47)** | `nodeId` derivado da chave pública Ed25519 (id divergente recusado); registro exige prova de posse (desafio assinado, nonce de uso único, janela de 5 min); re-registro legítimo preserva contadores; claim/fail exigem prova assinada; recibo com timestamp+nonce e replay recusado; lease conferido na conclusão |
| C4 | Poison job: payload inválido mata worker remoto e trava fila; submit não valida | ForgeNet/coordenador | **cumprido — mergeado (#47)** | Submit valida schema fechado, base64 canônico, teto 16 MB, `budgetTriangles` e GLB parseável antes de enfileirar; job inválido pós-submit vira falha assinada/contabilizada com teto de 3 tentativas → `failed`; worker local e remoto não morrem e a fila anda |
| C5 | `syncFrom` aceita cadeia forjada (só confere prevHash; reward 999999 adotado) | ForgeNet/coordenador | **cumprido — mergeado (#47)** | Adoção exige cadeia inteira válida na dificuldade local (`validateChain`: gênese idêntica, índice, encadeamento, hash recalculado, PoW local, reward = tarefas×FTOK, teto de tarefas); cadeia forjada (sem PoW, com PoW minerado e com difficulty rebaixada) recusada; cadeia honesta mais longa adotada. Cadeia clássica documentada como simulação local sem assinatura de minerador |
| C6 | Loop amplificado: 281 persist/dia de schedules + 192/dia de re-dispatch do chain = 473/dia; ~50 branches `loop/*`, 49 órfãs, main sem branch protection, merge sem `--match-head-commit`, persist <10% | P0 loop/protection/órfãs | **cumprido — mergeado (#46) + protection parcial ativa; required check pendente pós-merge** | Chain virou watchdog: 473 → 281 persist/dia (−40,6%); gates dedup (1 gates/tick); merge com `--match-head-commit`; branch protection ativa sem required check (deferido pós-merge com desenho — ver seção P0); 33 branches ancestrais apagadas; 49 órfãs `loop/*` ahead=1 **não apagadas** (ledger BAIT nelas) |
| C7 | Suíte refém do PoW: forgenet-e2e ≈98% dos 160 s, difficulty 4, CI paga PoW 4–5×/ciclo, sem cache cargo | CI/P1 | **cumprido — mergeado (#48)** | Suíte 200/200 em 5,4 s (antes 160 s): PoW memoizado + cache `tasksRoot`, 1 execução difficulty 4 provando produção; cache cargo no CI; bait-circulation e gate 10 zforge_node no CI; timeouts/fetch-depth onde seguro (ver M6) |
| C8 | Verificação = custo dobrado: coordenador reexecuta 100% | ForgeNet (degrau 2) | pendente — desenho no degrau 2 | auditoria: só ganha com job de forja + verificação barata |

## Médios

| # | Apontamento | Frente responsável | Estado | Evidência |
|---|---|---|---|---|
| M1 | Duas ForgeNets que não se falam; 3 sistemas de identidade; 4 parsers GLB divergentes; `measureGlb` confia nos accessors declarados | ForgeNet | **parcial — não cumprido no núcleo (#47 documentou, não unificou)** | Duas ForgeNets seguem sem se falar (documentado honestamente em `docs/FORGENET_GENUINA.md`); parsers GLB restantes seguem divergentes — só jobs e auditor do Studio passaram a compartilhar `parseGlb`; `measureGlb` confia nos `count` declarados dos accessors (sanidade validada, não conferidos contra o buffer binário) |
| M2 | Router/lora-tor: onion determinístico público ~4 bits/char, AES-GCM com IV derivado do plaintext + hash em claro, ECDH sem autenticação | Segurança/router | **pendente — fora do escopo das frentes fechadas** | Router cripto não foi tocado pela #47 nem pelas demais; segue como frente própria |
| M3 | Studio: XSS via innerHTML sem escape/CSP; aba ForgeNet lê feed inexistente na main; painel sem data nem selo "local · 0 nós externos"; budget soma LODs × teto LOD0; sem ação operável; acessibilidade parcial | Studio | **cumprido nos itens listados — mergeado (#47); acessibilidade sem prova** | Escape de todo dado de JSON (`esc()`) + CSP meta (studio e preview); feed real versionado gerado por script + estado vazio honesto sem feed; selo `local · 0 nós externos medidos` + data do status/feed; budget compara LOD0 (soma dos LODs reportada à parte); feed exporta assinatura + recibo completo + chave pública verificável offline. Acessibilidade parcial não consta como endereçada no relato da #47 — segue sem prova nesta consolidação |
| M4 | MCP: `resolveAssetPath` permite caminho fora do repo; SDK download com path traversal/SSRF potencial | MCP/segurança | **parcial cumprido — mergeado (#47)** | MCP path cumprido: `resolveAssetPath` só lê dentro do repo (realpath fecha symlink; `/etc/hostname` e `../../` recusados em teste). **SDK download/SSRF fora do escopo — pendente** |
| M5 | Capacidade autodeclarada e decorativa (claim FIFO); recibo sem timestamp/nonce/contexto e assinatura descartada no feed; sem persistência; lease não conferido na conclusão | ForgeNet | **parcial cumprido — mergeado (#47)** | Cumprido: recibo com timestamp+nonce e replay recusado, assinatura exportada no feed, lease conferido na conclusão, persistência opt-in (`coordinator --state` restaura fila/recibos/contadores; `worker --identity` persiste identidade 0600; sem flags segue efêmero, dito no doc). **Não cumprido: capacidade → claim** — capacidade exibida segue decorativa e não decide o claim FIFO (documentado, degrau posterior) |
| M6 | Workflows sem `timeout-minutes`, `fetch-depth: 0`, Actions por tag mutável, Node 20 nos ticks × 22 no CI | CI/P1 (+ P0 nos workflows tocados) | **parcial cumprido — mergeado (#46 + #48 + #49)** | Timeouts: chain 10 min e gates 20 min (#46), 60 min nos 8 workflows de loop (#48) e no `bait-treasury` (#49). fetch-depth 1 no `ci.yml` e no chain; workflows de loop mantêm `fetch-depth: 0` de propósito (persist empurra branch nova do checkout; shallow push é risco). **Pendentes nomeados: Actions por tag mutável e Node 20 nos ticks × 22 no CI** — não constam como endereçados nos relatos das frentes |

## Roadmap P0 — parar a sangria (PR #46, mergeada)

| Item | Estado | Evidência (números medidos em 2026-12-25) |
|---|---|---|
| Desligar re-dispatch em lote do chain-perpetuo sem matar o loop nem mudar cadências | cumprido — vigente na main (merge #46) | Antes: schedules 281 persist/dia (heartbeat 48 + relay 24 + sdk 24 + bait 48 + brain 1 + fabric 24 + forgenet-e2e 4 + forgenet-tick 96 + lora-tor 12) + chain 24×8=192 duplicados = 473/dia. Depois: chain é watchdog, 0 dispatch em operação normal, só re-dispacha workflow com último run >3× a cadência declarada → 281/dia (−40,6%). Lógica provada local com stub de `gh` nos 3 casos (vivo não dispacha; adormecido dispacha; sem run dispacha) |
| Gates duplicado por tick (amplificação de CI) | cumprido — vigente na main (merge #46) | Medido: PR de tick tinha 2 runs `gates` no mesmo head (workflow_dispatch do persist + pull_request) e um 3º no push da main após o merge; na PR #43 um falhou e o outro passou no mesmo head `3435fba`. `ci.yml` ganhou `paths-ignore: ['.forge/**', 'data/brain/state.json']` em push/pull_request → 1 gates por tick (o do dispatch, que o persist aguarda) |
| Merge com `--match-head-commit` no `loop-pr-persist.sh` | cumprido — vigente na main (merge #46) | Head capturado no commit do tick; merge recusa head trocado após o gates verde (falha visível, PR aberta p/ Lucas); PR já mergeada conta como sucesso. `bash -n` OK |
| Timeouts nos workflows tocados | cumprido — vigente na main (merge #46) | chain 10 min; gates 20 min (runs medidos 207–339 s em 2026-12-25) |
| Branch protection na main | parcial provado e já ativo; **required check pendente pós-merge (agora acionável)** | Ativo via API em 2026-12-25 e provado por GET: PR obrigatório (approvals 0), force push bloqueado, deleção da main bloqueada, `enforce_admins=false` (bypass de admin mantido). Required status check `gates` ainda NÃO ativado: foi deferido para depois do merge da #46 (1 gates/tick). Como a #46 já mergeou, o desenho seguro está liberado para execução: `required_status_checks: {strict: false, contexts: ["gates"]}` — `strict` precisa ser false, senão tick criado de main antiga trava esperando update-branch. Ativação não foi feita nesta consolidação documental |
| delete-branch-on-merge | pendente pós-merge (acionável junto com o required check) | Medido `false` via API na frente #46. Ativar junto com o required check: o persist novo já trata PR já-mergeada como sucesso, então o auto-delete não quebra o tick |
| Apagar branches ancestrais já contidas na main | provado e executado | Antes: 83 branches (main + 49 `loop/*` + 33 não-loop). Compare `main...branch` via API nas 82: as 33 não-loop tinham ahead=0 (ancestrais já contidas na main, PRs mergeadas sem delete-branch-on-merge) e foram apagadas em 2026-12-25 (33/33, HTTP 204). Depois: 50 branches (main protegida + 49 `loop/*`) |
| Reaper de órfãs >2h | pendente — desenho seguro registrado, não implementado | Não apagar `loop/*` com commits não mergeados sem prova de superação (ledger BAIT vive nessas branches). Desenho: workflow agendado que só apaga branch `loop/*` sem PR aberto E (ahead=0 na main OU estado do tick comprovadamente superado por tick posterior mergeado do mesmo slug), com relatório no log; nunca apagar ahead>0 de slug `bait-treasury` sem reconciliação com a mainnet. Implementação é frente própria, com aprovação de Lucas por ser automação destrutiva |
| Órfãs ahead>0 restantes | pendente — decisão de Lucas/coordenação | Na medição da #46 restavam 49 `loop/*`, todas ahead=1 (1 commit de estado de tick não mergeado), de 2026-12-24T13:02Z a 2026-12-25T04:05Z: bait-treasury 6, fabric 6, forgenet-tick 6, heartbeat 6, relay 6, sdk-e2e 6, forgenet-e2e 5, brain 4, lora-tor 4. Não apagadas: sem prova de superação tick a tick, e 6 são do ledger BAIT — apagar destruiria estado não reconciliado. Saem pelo reaper desenhado acima ou por decisão de Lucas. Contagem não remedida nesta consolidação documental (ticks novos seguem nascendo) |

## Degrau 0 — verdade e trava (PR #47, mergeada)

| Item | Frente | Estado | Evidência |
|---|---|---|---|
| Amarrar nodeId↔chave + prova de posse, recusar sobrescrita | ForgeNet | cumprido — mergeado (#47) | nodeId derivado da chave Ed25519, desafio assinado com nonce de uso único, re-registro preserva contadores; `npm test` 207/207 na frente |
| Auth token + bind 127.0.0.1 padrão no coordenador | ForgeNet | cumprido — mergeado (#47) | Bearer timing-safe fora do loopback, rate limit por IP, teto de corpo; ressalva TLS em C2/Degrau 1 |
| Validar payload no submit | ForgeNet | cumprido — mergeado (#47) | Schema fechado, base64 canônico, tetos e GLB parseável; poison vira falha contabilizada, worker não morre |
| Escapar Studio, exibir data/selo local/ressalva LOD0 | Studio | cumprido — mergeado (#47) | `esc()` + CSP, selo `local · 0 nós externos medidos` + data, budget por LOD0 |
| Gerar feed no CI ou remover aba ForgeNet do Studio | Studio/CI | cumprido — mergeado (#47) | Feed real versionado gerado por script (`panel/forgenet-studio-feed.json`) + estado vazio honesto sem feed; assinatura exportada no feed |
| Persistir fila/recibos e exportar assinatura | ForgeNet | cumprido opt-in — mergeado (#47) | `--state`/`--identity` (0600); sem flags segue efêmero por desenho, dito no doc |
| Frase correta hoje ("coordenador central, workers distribuíveis, nenhum nó externo medido") em toda superfície | Docs/estado-real | parcial | Selo no Studio e `docs/FORGENET_GENUINA.md` cumprem a frase nessas superfícies (#47); varredura de "toda superfície" não tem prova nesta consolidação — pendente verificar |

## P1 — CI proporcional (PR #48, mergeada)

| Item | Frente | Estado | Evidência |
|---|---|---|---|
| Memoizar E2E + difficulty 2 em teste + cache tasksRoot (160 s → <10 s) | CI/P1 | cumprido — mergeado (#48) | Suíte 200/200 em 5,4 s (antes 160 s); forgenet-e2e 13/13 em 2,2 s; 1 execução difficulty 4 completa provando produção e igualdade estrutural |
| Cache cargo | CI/P1 | cumprido — mergeado (#48) | `actions/cache` (registry/git/target, chave `Cargo.lock`) no `ci.yml` |
| Incluir bait-circulation e gate 10 no CI | CI/P1 | cumprido — mergeado (#48) | bait-circulation (9 testes) dentro do `npm test`; gate 10 zforge_node de volta ao CI (123/123 em 3,6 s local) |
| Timeouts em todos os workflows | CI/P1 | parcial cumprido — mergeado (#46 + #48 + #49) | Ver M6 |
| fetch-depth 1 | CI/P1 | parcial cumprido — mergeado (#46 + #48) | `ci.yml` e chain em 1; loop mantém 0 de propósito — ver M6 |

## BAIT (PR #49 mergeada; decisão vigente de Lucas de deixar rodar não relitigada)

| Item | Frente | Estado | Evidência |
|---|---|---|---|
| Kill-switch + aprovação humana na 1ª compra | BAIT | **kill-switch cumprido — mergeado (#49); aprovação humana não implementada por decisão vigente** | `vars.BAIT_KILL_SWITCH=1` para treasury e circulação antes de rede/claim/compra/escrita, com log `blocked: "kill_switch"`; padrão desligado/ausente = sistema segue rodando. Aprovação humana de 1ª compra mudaria o comportamento autônomo vigente — não feita |
| Allowlist de contrapartes | BAIT | **não implementada — decisão vigente** | Idem: mudaria o comportamento autônomo; pendente nomeada |
| Idempotência verificada | BAIT | cumprido — mergeado (#49) | Servidor falso, zero rede real: payroll 2 ticks no mesmo dia = 8 claims no 1º, 0 no 2º, saldo não duplica; circulação 2 ticks = 1 compra/agente/dia. Honesto: o POST de claim não leva chave de idempotência (servidor não documenta; não foi inventada) |
| Fatal ≠ exit 0 | BAIT | cumprido — mergeado (#49) | Fatal sai exit 1; ledger corrompido gera backup `.corrupt-<timestamp>`, erro visível e aborta antes de qualquer POST |
| Rotação do ledger | BAIT | **pendente — sem prova** | Backup+abort de ledger corrompido foi entregue (#49); rotação do ledger não consta no relato da frente |
| Reconciliar contradição documental Fase 0 × treasury | BAIT/docs | cumprido — mergeado (#49) | `docs/BAIT_FORGE_FASE0.md` ganhou seção de reconciliação (Fase 0 gated não autorizou a camada mainnet; ela roda pela decisão vigente de deixar rodar; risco da identidade pública registrado; como acionar o kill-switch); cabeçalho do workflow e README ajustados na mesma linha, sem autorização inventada |

## Não cumpridos / pendentes nomeados (consolidado)

Nada abaixo foi apagado pela consolidação; cada item segue dono de uma
frente futura ou de decisão de Lucas/compliance:

- **Duas ForgeNets unificar** (M1) e 3 sistemas de identidade.
- **Parsers GLB restantes** divergentes (M1) e `measureGlb` confiando nos
  accessors declarados sem conferir o buffer binário.
- **Capacidade → claim** (M5): capacidade segue decorativa, claim FIFO.
- **Router/lora-tor cripto** (M2): onion determinístico, IV derivado do
  plaintext, ECDH sem autenticação.
- **SDK download SSRF/path traversal** (M4) — MCP path foi cumprido, SDK não.
- **TLS na exposição do coordenador** (C2/Degrau 1): HTTP puro; token em
  rede aberta exige TLS/reverse proxy; exposição é Degrau 1 bloqueado.
- **BAIT identidade pública sem assinatura + compra `settlement_proof` sem
  aprovação humana/allowlist** (C1): não corrigidos por decisão vigente de
  deixar rodar; kill-switch é o freio disponível.
- **Rotação do ledger BAIT** e chave de idempotência no POST de claim
  (servidor não documenta).
- **Required check `gates` + delete-branch-on-merge** (C6/P0): deferidos
  pós-merge da #46 com desenho pronto (`strict: false`); agora acionáveis,
  não ativados nesta consolidação documental.
- **Reaper de órfãs + 49 branches `loop/*` ahead=1** da medição da #46
  (inclui 6 do ledger BAIT): desenho registrado, implementação é frente
  própria com aprovação de Lucas.
- **Verificação = custo dobrado** (C8, Degrau 2).
- **Actions por tag mutável e Node 20 × 22** (M6).
- **Acessibilidade do Studio** e frase de estado-real em toda superfície:
  sem prova nesta consolidação.

## Degraus seguintes

| Item | Estado | Evidência/condição |
|---|---|---|
| Degrau 1 — nó externo medido (TLS/token, rate limit) | bloqueado — autorização de Lucas | auditoria exige autorização; frase permitida só após medição; TLS de exposição entra aqui (C2) |
| Degrau 2 — job de forja receita→GLB, payload por hash/cache, verificação mais barata que execução | pendente | porta de saída medida; sem isso, tirar "rede" do roadmap |
| Degrau 3 — paralelismo real (processos/máquinas, speedup medido) | pendente | depende do degrau 2 |
| Degrau 4 — federação de dois coordenadores | pendente | depende dos degraus 1–3 |
| Degrau 5 — abertura/incentivos só com compliance, desacoplado de KRC/BAIT | bloqueado — compliance | decisão de Lucas + compliance |
