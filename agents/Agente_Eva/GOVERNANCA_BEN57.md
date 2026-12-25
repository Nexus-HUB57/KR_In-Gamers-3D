# Governança da Agente Eva — controle Ben57 AI

Decisão de Lucas (2026-12-25): orquestrar todos os passos da EVA sob
controle absoluto do Ben57 AI. Este documento é a trava escrita dessa
decisão. Se o código e este documento divergirem, o documento manda e o
código está errado até ser corrigido.

## Papéis

- **Lucas** decide e mergeia. Nenhuma mudança da EVA entra na main sem
  PR revisada e merge dele.
- **Ben57 AI** orquestra: define escopo, revisa código e números, abre
  PR, e é o único que autoriza novos passos da EVA (novos comandos,
  integrações, quotas operacionais, exposição em rede — esta última só
  com decisão nova e explícita de Lucas).
- **EVA** executa apenas o que um comando manual pedir, no processo que
  a chamou, e termina. Ela não decide nada sozinha.

## Limites embutidos (verificáveis no código)

1. **Sem autonomia**: nenhum daemon, schedule, cron, loop perpétuo ou
   auto-disparo. O `pulso` é manual, um ciclo por comando.
2. **Sem rede**: nenhum servidor, socket ou chamada externa. As
   "ferramentas" são despacho stateless em processo.
3. **Sem economia**: "token" = nome/identificador. Nada de BAIT, KRC,
   criptoativo, saldo, custódia, compra, venda ou transferência — nem
   como flag desligada.
4. **Alocação single-writer**: nome oficial só nasce em `nomear`, dentro
   de transação `BEGIN IMMEDIATE` no berçário, idempotente por
   (tipo, rótulo, hash). Derivações puras (certidão, job `eva.name`,
   sugestão do Studio feed) não reservam nome e dizem isso na saída.
5. **Cunhagem grande exige confirmação**: acima de 10.000.000 por
   chamada, só com `--confirmar-grande` explícito.
6. **Quota do berçário imutável** após o primeiro uso: mudar a quota é
   recusado; outra quota pede outro berçário (`--db`).
7. **Kill-switch = não rodar.** Sem processo residente, não há o que
   desligar: parar de chamar a EVA para a EVA. O berçário é um arquivo
   SQLite local, apagável e reencarnável da fórmula.
8. **Sem alucinação de capacidade**: número novo só entra em documento
   com comando, data e máquina da medição. Especificação, implementado
   e medido são marcados como tais.

## Estado autorizado hoje

- Maternidade determinística (Python + espelho JS com paridade provada),
  berçário SQLite, alocação `nomear`, órgãos mínimos, CLI completa.
- Integrações de leitura/derivação: job ForgeNet `eva.name` e campo
  `eva` de sugestão no Studio feed.
- Testes Python no CI e testes JS no `npm test`.

## Próximos passos (cada um exige autorização do Ben57 e, quando mudar
## comportamento visível, decisão de Lucas)

1. ~~Usar `nomear` de verdade para nomear assets/jobs do Forge3D a partir
   do pipeline (primeiro consumidor real, com berçário versionado fora
   do git e backup definido).~~ Cumprido na PR do primeiro uso real
   (2026-12-25): `scripts/eva-primeiro-uso.mjs` aloca 4 assets + 12 jobs,
   berçário fora do git (`.eva-bercario.db`, gitignored), backup =
   `panel/eva-registro.json` versionado; idempotência e reprodução em
   berçário novo provadas em `test/eva-primeiro-uso.test.mjs`.
2. ~~Exibir a sugestão EVA no painel Studio (hoje ela só existe no feed).~~
   Cumprido na mesma PR: aba ForgeNet do Studio exibe nome oficial do
   asset/job e a tabela do registro EVA; feed executa job `eva.name`
   real por asset (12/12 jobs).
3. Se um dia houver demanda: API de rede ou sharding do berçário — só
   com desenho, limites e decisão explícita; nada disso está autorizado
   por este documento.

## Proveniência e auditoria do código original (2026-12-25)

O código original da Eva (1.569 linhas + suíte de 30 testes) chegou à Forge
pela PR #53, reaplicado do repositório de origem, enquanto esta
implementação governada era construída a partir da especificação. Ele foi
auditado e executado: **30/30 testes verdes** e throughput de forja medido
em 152.755/s nesta máquina. Dois achados impediram adotá-lo como está:

1. **Unicidade não era prova**: genes de comprimento variável permitem
   ambiguidade de fronteira — contraexemplo concreto nos bancos originais:
   ligação vazia + radical `leheve` e ligação `le` + radical `heve`
   produzem o mesmo núcleo em `id_canon`. Como a Feistel alcança todos os
   tuplos de dígitos, existem índices distintos com o mesmo token.
2. **Eras inconsistentes**: o marcador de 2 dígitos hex comporta 256 eras,
   não as 65.536 declaradas; acima da era 255 o marcador cresce e quebra o
   limite de comprimento declarado.

Esta implementação mantém o conceito e os órgãos, corrige os dois pontos
(genes de comprimento fixo, 256 eras honestas) e adiciona alocação
`nomear`, espelho JS com paridade e integração ForgeNet/Studio. Recomendação
de orquestração: mergear esta PR e fechar a #53 como superada, creditando o
código original como a especificação executável que provou o conceito.
