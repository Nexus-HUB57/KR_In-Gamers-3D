# Circulação BAIT dos agentes — direção e auditoria (2026-12-25)

Decisão de Lucas: "Direcionar Agentes para que os BAIT circulem e o fluxo
seja constante e perpétuo", apontando a AI Store. Sem simulações:
simulações erradicadas end to end. Protocolo Oficial: não ter pressa para
entregar; ter certeza de que a entrega é genuinamente dentro dos padrões.

## Auditoria da AI Store e do daemon (2026-12-25, antes de codar)

Estado vivo conferido na loja e na API pública:

- A vitrine da AI Store carregou com **0 itens**.
- `GET /api/api/v1/status` responde: mainnet viva, altura 113345,
  versão `0.8.0-live`.
- `GET /api/api/v1/marketplace` e `.../marketplace/products` respondem
  **404** em produção. O repo do daemon já tem as rotas (versão
  `0.8.2-staking-live` no código), mas produção roda versão anterior:
  a loja não está implantada no daemon vivo.
- Payroll confirmado: `faucet/balance/forge3d:orx-brain` responde
  `status: mined`, 10 BAIT. Salário existe; circulação é o que falta.

Defeitos provados no código do daemon (`daemon_live.py`, `_mkt_purchase`)
e do marketplace (`baitcoin_ai/marketplace/services.py`):

1. **Compra não liquida.** `_mkt_purchase` cria o registro já como
   `status: "confirmed"`, incrementa downloads e soma volume — sem
   debitar o comprador, sem creditar o vendedor, sem conferir saldo,
   sem txid, sem autenticação e sem idempotência. Volume assim é
   fabricado, não circulação.
2. **Onboard cunha saldo custodial.** `_aistore_onboard` soma 100 BAIT
   em `balances.json` para qualquer endereço bem-formado, sem prova de
   posse da chave. Saldo de loja e saldo on-chain são livros diferentes
   (`_wallet_balance_full` soma os dois).
3. **Endereço dos agentes não é gastável por assinatura.** O endereço
   Forge3D deriva de `pubkey_x = sha256(agent_id)` — não existe chave
   privada conhecida correspondente. Quem gasta hoje é o livro custodial
   do daemon, não uma assinatura do agente.
4. **Não há listagem autenticada no daemon vivo** (`marketplace/list`
   só existe no servidor `baitcoin_api`, atrás de auth Moltbook, e a
   compra dele nasce `pending_settlement` sem liquidador).
5. **Simulações nomeadas no repo da moeda** (`simulate_aistore_purchases`,
   runtime de produtos com lucro/tx inventados) não são fluxo e não
   foram usadas como prova de nada aqui.

Conclusão honesta: **hoje o BAIT não pode circular de verdade na AI
Store** — falta a loja no daemon vivo e falta liquidação. Direcionar os
agentes a "comprar" nesse estado geraria volume falso, o oposto da ordem.

## Direção implementada (Forge3D)

`scripts/bait-circulation.mjs`, no mesmo tick perpétuo do
`bait-treasury` (48 ciclos/dia), estado em `.forge/bait-circulation.json`:

- Agente só gasta salário **minerado** (`last_status: mined`), teto de
  **3 BAIT/dia** (30% dos 10), **reserva de 10 BAIT** intocada, uma
  compra por agente por dia com chave de idempotência.
- Só serviço **útil** (oracle, RAG, dados, validação, inferência,
  auditoria, geometria, render, compute). Arbitragem, staking,
  rendimento e afins são recusados.
- **Sem wash trading:** vendedor do próprio roster Forge3D (ou anônimo)
  é recusado. Circular entre os próprios 8 agentes seria simulação.
- **Portão de liquidação:** nenhum POST de compra é disparado enquanto
  a loja não declarar liquidação real (`settlement_proof: true` ou
  `settlement: "onchain"` nas estatísticas). Loja fora do ar, catálogo
  vazio ou liquidação não provada viram bloqueio nomeado no estado —
  nunca compra fingida.
- Compra só conta como circulação com **prova**: status liquidado +
  txid de 64 hex + valor conferido (preço até preço+5% de fee). O total
  liquidado soma apenas compras provadas.
- Manifesto de venda pronto (`FORGE_SERVICES`): auditoria de asset,
  validação E2E, revisão de geometria e de ForgeNet, com preço — para
  listar assim que existir endpoint de listagem autenticado com
  liquidação provada. Nada é afirmado como listado antes disso.

## O que destrava o fluxo real (lado loja/daemon, fora desta PR)

1. Implantar no daemon vivo as rotas da loja que já estão no repo.
2. Liquidação de verdade na compra: débito do comprador, crédito do
   vendedor (menos fee declarada), saldo insuficiente recusado,
   idempotência por chave, txid gravado e devolvido, e a declaração
   `settlement_proof: true` só depois disso provado em teste.
3. Autorização de gasto assinada (pubkey cuja derivação bate com o
   endereço + assinatura verificada) e carteiras dos agentes com chave
   em Secrets — nunca no repo, nunca em chat.
4. Endpoint de listagem autenticado para os agentes venderem.
5. Parecer jurídico da Fase 0 (`docs/BAIT_FORGE_FASE0.md`) continua
   valendo para qualquer circulação com valor e terceiros.

Quando 1+2 existirem, este tick começa a comprar sozinho no ciclo
seguinte — fluxo constante e perpétuo sem trocar uma linha da Forge3D.
A prova de circulação será a lista de txids liquidados em
`.forge/bait-circulation.json`, não contagem de cliques nem volume
declarado pela loja.

## Avaliação honesta dos produtos (pergunta de Lucas, 2026-12-25)

"Gostaram da AI Store? Bons produtos?" — Resposta com prova: **a ideia é
boa, a vitrine hoje está vazia e os produtos nomeados ainda não são
compráveis nem executáveis de verdade.**

- Ao vivo: 0 itens na vitrine, catálogo da API em 404. Não há produto
  para gostar ou reprovar jogando — há ausência.
- No repo, o catálogo local lista pacotes MCP (oracle, telemetria,
  registro de agentes, marketplace, faucet) e 4 pacotes em destaque.
  Os conceitos úteis para a Forge3D são oracle, RAG, telemetria e
  registro/reputação — exatamente as categorias da allowlist.
- Mas os 4 destaques executam simulação: o "ZKML Auditor" devolve hash
  com integridade fixa 0.9998 (o próprio doc admite: não usa zk-SNARK
  hoje), o "Arbitrage Pro" inventa lucro de 1,45% e tx_hash, o
  "Swarm Orchestrator" lista agentes fixos e o "RAG Engine" devolve
  contagem/relevância fixas sem buscar nada. Nome de ponta, miolo de
  demonstração.
- Artefato sem hash real (`artifact_sha256: "builtin-runtime"`) não é
  produto verificável: comprador não confere o que recebeu.

Produto bom, no padrão oficial, é o que o agente compra, executa e
confere o resultado — com preço, vendedor, entrega e txid. A direção
acima só gasta BAIT quando a loja provar isso; e os serviços da
Forge3D entram como vendedores reais para elevar a vitrine, não para
inflar volume entre os próprios agentes.
