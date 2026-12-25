# BAIT na Forge — Fase 0 (créditos internos experimentais, flag desligada)

Data: 2026-12-22. Decisão de Lucas: aplicar o BAIT na Forge3D Studio —
"Quer usar o Forge3D Studio ... use o BAIT" — na forma segura aprovada:
protótipo atrás de feature flag desligada, apenas créditos internos
experimentais sem valor monetário. Este documento é o inteiro teor da
frente: o que existe, o que não existe e o que exigiria decisão nova.

## O que existe nesta fase

- Módulo `src/bait/credits.mjs`: ledger local e determinístico de
  créditos internos do Studio.
- Feature flag `FORGE_BAIT_CREDITS`: nasce **desligada**; só o valor
  exato `1` liga o protótipo. Desligada, toda operação lança erro.
- Fluxo de medição de custo de forja:
  1. `quoteForgeCost(receita)` — custo inteiro determinístico a partir
     de família, triângulos, tamanho de textura e níveis de LOD.
     Mede trabalho da Forge, não preço de mercado.
  2. `reserve(conta, receita)` — reserva o custo antes de forjar.
  3. `deliver(reserva, hashDoAsset)` — consome a reserva e emite
     recibo cujo `receiptHash` (SHA-256) amarra receita + custo +
     hash do asset entregue.
  4. `cancel(reserva)` — devolve os créditos internos.
- Unidade declarada em todo saldo e recibo:
  `BAIT_CREDITO_INTERNO_SEM_VALOR`.
- Contas são identificadores internos do Studio (ex.: `studio`),
  nunca pessoas, jogadores ou endereços externos.
- Guarda `test/bait-forge.test.mjs`: flag desligada por padrão,
  custo determinístico, fluxo completo, saldo insuficiente,
  cancelamento, hash inválido e ausência de operações de valor real.

## O que NÃO existe — por construção

Não há, nesta API nem neste módulo:

- custódia de ativo de qualquer pessoa;
- compra, venda, troca, depósito ou saque;
- transferência entre contas;
- staking, lending ou qualquer promessa de rendimento;
- mineração (no cliente do jogo, na Forge ou em qualquer lugar);
- rede, endereço externo, chave, carteira ou movimentação real de
  BAIT ou de qualquer outro ativo;
- lastro, conversibilidade ou valor monetário dos créditos internos.

A guarda de teste falha se uma operação dessas aparecer na API ou se o
módulo passar a falar com a rede.

## Por que gated: compliance (Brasil)

- Lei nº 14.478/2022 e Resoluções BCB nº 519, 520 e 521 (em vigor
  desde 2 de fevereiro de 2026): intermediar compra/venda/troca ou
  custodiar ativos virtuais de terceiros exige autorização do Banco
  Central como prestadora de serviços de ativos virtuais.
- Se um token for caracterizado como valor mobiliário — promessa de
  rendimento, como staking/lending, empurra nessa direção —, oferta
  pública e negociação caem na regulação da CVM.
- Somam-se KYC/AML, tributação, defesa do consumidor, LGPD e o fato
  de o jogo poder ter menores.
- O gate já aprovado por Lucas continua valendo: US$1/KRC/Bankhaaos
  gated até compliance. O BAIT não é porta dos fundos desse gate.

## Estado da evidência sobre o b'AI'tcoin (2026-12-22)

- Lucas declarou a compra por US$ 1.2 e registro de 49% em nome do
  Ben57 AI, com prazo até segunda-feira para depositar se não aprovar.
  Isso é declaração dele, ainda sem comprovante, hash de transação,
  endereço público, termos de uso ou entidade responsável verificados.
- O site do projeto promete mainnet PoW, módulos, faucet, staking e
  marketplace, mas declara contratos de bridge pendentes; os dados ao
  vivo carregaram vazios na leitura de 2026-12-22 e há inconsistência
  entre leituras de supply. Sem evidência verificada de listagem,
  liquidez, auditoria ou autorização regulatória.
- Existem outros tokens com o ticker BAIT sem relação com esse
  projeto: risco real de confusão de ativo.
- Nunca compartilhar chave privada ou seed com ninguém, em nenhuma
  fase. Para avançar além da Fase 0 seriam necessários, no mínimo:
  comprovante da compra, endereço **público**, termos do projeto e
  parecer jurídico.

## Fases seguintes (nenhuma autorizada ainda)

- Fase 1 possível: ligar a flag só no Studio interno, com contas do
  próprio time, medindo custo real das receitas provadas (barril,
  tanque, Hummer) e recibos arquivados junto aos assets.
- Qualquer circulação real de BAIT, cobrança de terceiros ou uso no
  jogo (Forja do Armeiro) exige decisão nova de Lucas, evidência
  acima e parecer jurídico prévio. Sem isso, a flag fica desligada.

## Prova desta frente

- Guarda vermelha antes (módulo inexistente) e verde depois.
- `npm test` completo e `npm run validate` verdes; testes Node e
  validate ligados no CI (`ci.yml`), que antes rodava só o harness
  Rust — gate com 0 testes não é PASS.
- `cargo build` e `cargo test` do núcleo sem regressão.
- Merge é de Lucas; nada disto está ao vivo com a flag ligada.

## Reconciliação Fase 0 × treasury/circulação (2026-12-25, auditoria)

Este documento e o `bait-treasury` pareciam se contradizer; o estado real,
sem afirmar autorização que não existe:

- **Fase 0** (`src/bait/credits.mjs`): créditos internos sem valor, flag
  `FORGE_BAIT_CREDITS` desligada. Continua assim. A Fase 0 **não**
  autorizou payroll mainnet nem circulação na AI Store.
- **Treasury/circulação** (`scripts/bait-treasury.mjs`,
  `scripts/bait-circulation.mjs`, workflow `bait-treasury` 48×/dia):
  camada separada, posterior, que roda por decisão vigente de Lucas de
  deixar o sistema autônomo rodando (2026-12-23). Esta reconciliação não
  relitiga essa decisão; registra o risco e o freio.
- **Risco conhecido**: identidade pública e derivável
  (`pubkey = sha256(agent_id)`, roster no repo público) e claim/compra
  por POST sem assinatura — qualquer um pode agir como qualquer agente
  perante o faucet/loja. A compra automática só dispara se a própria
  loja declarar `settlement_proof` (flag da contraparte, sem aprovação
  humana por compra), teto 3 BAIT/agente/dia na circulação.
- **Kill-switch defensivo** (2026-12-25): `BAIT_KILL_SWITCH=1` — no
  GitHub Actions, variável do repo `vars.BAIT_KILL_SWITCH` repassada
  pelo workflow — para treasury e circulação **antes** de rede,
  claim/compra e escrita de estado, com log nomeado e exit 0 (parada
  intencional). Ausente/`0` mantém o comportamento atual; nada foi
  desligado por esta correção.
- **Estado corrompido não vira vazio**: ledger/circulação ilegíveis
  geram backup `.corrupt-<timestamp>`, erro visível e abortam o tick
  antes de qualquer POST. Fatal sai com exit 1 (run vermelho no
  Actions); antes saía 0 e a falha era invisível.
- **Idempotência provada em teste** (servidor falso, zero rede real):
  2 ticks de payroll no mesmo dia = 1 claim/agente (cooldown +
  reconciliação); 2 ticks de circulação = 1 compra/agente/dia
  (chave de idempotência + registro). O POST de claim em si não leva
  chave de idempotência — o servidor não a documenta; não foi inventada.
