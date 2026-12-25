# Auditoria profunda Dev PhD — Forge3D Studio + ForgeNet (2026-12-25)

Repo `Nexus-HUB57/KR_In-Gamers-3D`, main auditada `d005f4c`, público MIT, 0 PRs abertos no início (loop abriu #44 durante a coleta). Método: clone no SHA exato, API GitHub, execução local de suíte/bench e provas empíricas de falhas (sem editar o repo).

## Veredito em uma frase
A camada nova de jobs ForgeNet é a parte mais honesta e bem desenhada do repo — jobs reais, recibo Ed25519, verificação por re-execução, docs que negam o que ainda não são — mas o sistema ao redor está em **autossabotagem operacional**: loop amplificado gerando órfãs, CI pesado demais para o ritmo, coordenador HTTP sem autenticação, e BAIT mainnet com identidade pública sem assinatura. **Não é descentralizado hoje** e os docs dizem isso; o risco é qualquer superfície resumir "ForgeNet" sem o qualificador.

## O que é real e provado
- Jobs `asset.measure/hash/budget` com parse real de GLB (Apache 6.350 tris soma LODs, 4.940 vértices, SHA `518c5821…`).
- Identidade Ed25519 local, claim com lease, recibo assinado, re-execução rejeita worker mentiroso (testado), transporte HTTP worker remoto (loopback).
- Bench: 305–414 jobs/s local, 71–95 jobs/s HTTP loopback, p50 1,2–5,7 ms — processo único, workers round-robin síncronos, não paralelismo.
- Testes: npm 190/190 (160 s), bait-circulation 10 fora do CI, zforge_node 123/123 fora do CI (gate 10 pulado com justificativa vencida), Rust 38 testes declarados com limiar de gate em 26.
- Loop governança via PR operacional pela primeira vez (ticks #38/#39 mergeados com gates verde), mas taxa de sucesso do persist <10% na janela.

## Achados críticos/altos
1. **BAIT identidade pública**: `agentPubkey = sha256(agent_id)` roster público; claim/compra POST sem assinatura, 48–72×/dia. Qualquer um age como qualquer agente. Compra automática armada por flag da própria loja (`settlement_proof`), até 24 BAIT/dia, sem aprovação humana. Ledger corrompido vira ledger vazio; fatal sai exit 0; contradição documental Fase 0 × treasury no repo público.
2. **Coordenador ForgeNet zero auth**: rotas abertas, bind 0.0.0.0, HTTP puro; qualquer um submete jobs, faz claim e recebe payload GLB alheio. Não expor à internet assim.
3. **Identidade de nó impersonável**: `registerNode` não amarra nodeId↔chave e sobrescreve nó existente zerando reputação (provado). Claim só pede string.
4. **Poison job**: payload inválido mata worker remoto e trava fila (provado); submit não valida.
5. **`syncFrom` aceita cadeia forjada**: só confere prevHash; bloco com reward 999999 adotado (provado). Hoje in-process; é o código que iria à rede.
6. **Loop amplificado**: schedules 281 persist/dia + chain-perpetuo +192 = **473/dia**, teto ~1.443 runs/dia. 50 branches loop/*, 49 órfãs, 18 conflitantes, 33 ancestrais nunca apagadas, main sem branch protection, merge sem `--match-head-commit`.
7. **Suíte refém do PoW**: forgenet-e2e = ~98% dos 160 s; 12 execuções completas, difficulty 4, tasksRoot recalculado por nonce. Tempo não-determinístico por desenho; CI paga o PoW 4–5× por ciclo, sem cache cargo.
8. **Verificação = custo dobrado**: coordenador reexecuta 100%; distribuir hoje adiciona custo. Só ganha com job de forja + verificação barata (hash+measure+amostragem).

## Médios
- Duas ForgeNets que não se falam (clássica simulação PoW/FTOK/onion falso × jobs real); 3 sistemas de identidade; 4 parsers GLB divergentes; measureGlb confia nos accessors declarados.
- Router/lora-tor: onion determinístico público ~4 bits/char, AES-GCM IV derivado do plaintext + hash em claro, ECDH sem autenticação.
- Studio: XSS via innerHTML sem escape/CSP; aba ForgeNet lê feed que **não existe na main** (nasce quebrada); painel não exibe data nem selo "local · 0 nós externos"; budget compara soma LODs com teto LOD0 (Apache "fora" injusto); sem ação operável, é relatório; acessibilidade parcial. Responsivo G100 retrato/paisagem é genuíno.
- MCP: resolveAssetPath permite qualquer caminho existente fora do repo; SDK download path traversal/SSRF potencial (Tripo opt-in mitiga).
- Capacidade autodeclarada e decorativa (claim FIFO); recibo sem timestamp/nonce/contexto e assinatura descartada no feed; sem persistência (coordenador e identidade efêmeros); lease não conferido na conclusão.
- Workflows: sem timeout-minutes, fetch-depth 0, Actions por tag mutável, Node 20 ticks × 22 CI.

## Descentralização real vs claim
Sistema distribuível coordinator/worker, coordenador central, nenhum nó externo medido, sem P2P/descoberta/GPU coletiva/x122 (corretamente negado). Frase correta hoje: *coordenador central, workers distribuíveis, nenhum nó externo medido ainda*. "Descentralizado" só após federação de coordenadores (degrau 4).

## Roadmap priorizado
- **P0 parar a sangria**: desligar re-dispatch do chain-perpetuo; branch protection + delete-branch-on-merge; reaper de órfãs >2h; apagar ancestrais.
- **Degrau 0 verdade e trava**: amarrar nodeId↔chave + prova de posse, recusar sobrescrita; auth token + bind 127.0.0.1 padrão; validar payload no submit; escapar Studio, exibir data/selo local/ressalva LOD0; gerar feed no CI ou remover aba; persistir fila/recibos e exportar assinatura.
- **P1 CI proporcional**: memoizar E2E + difficulty 2 em teste + cache tasksRoot (160 s → <10 s); cache cargo; incluir bait-circulation e gate 10; timeouts; fetch-depth 1.
- **BAIT**: kill-switch + aprovação humana 1ª compra, allowlist contrapartes, idempotência verificada, fatal ≠ exit 0, rotação ledger, reconciliar contradição documental. (Decisão vigente de Lucas de deixar rodar não relitigada; risco é superfície+documentação.)
- **Degrau 1 nó externo medido** (autorização Lucas, TLS/token, rate limit) → frase permitida vira "distribuído entre N máquinas medidas".
- **Degrau 2 job de forja** receita→GLB, payload por hash/cache, verificação mais barata que execução — porta de saída medida; se não mostrar, assumir infraestrutura interna e tirar "rede" do roadmap.
- **Degrau 3 paralelismo real** processos/máquinas, speedup medido. **Degrau 4 federação** dois coordenadores. **Degrau 5 abertura/incentivos** só com compliance, desacoplado de KRC/BAIT.

## Síntese
Protocolo honesto em busca da primeira máquina externa. Consertos baratos que mais protegem: travar identidade no registro, selo/data no painel, assinatura no feed, desligar amplificação do loop. Salto de valor = job de forja com verificação barata; salto de verdade = nó externo medido. O sistema não está quebrado por falta de código — está sufocado pelo próprio loop.
