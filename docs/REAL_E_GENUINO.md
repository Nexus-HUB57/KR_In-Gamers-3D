# Forge3D — Real e Genuíno: correção do inflado e medição do não medido

Missão de Lucas, 2026-12-24: *"Corrija na Forge3D o que está inflado e
medir o que não for medido... não quero palavras bonitas ou simulações...
quero real e genuíno... desenvolva, corrigir, Codar e validar end to
end... Nível Devs Ph D... Nunca menos."*

Base: main `657de0f`. Método: harness reproduzível
[`scripts/measure-real.mjs`](../scripts/measure-real.mjs) (`npm run
measure`) gravando [`panel/measured-status.json`](../panel/measured-status.json)
datado. Nenhum número deste documento é estimativa: ou foi medido pelo
harness, ou saiu de teste executado, ou está na seção **Não medido**.

## O que estava inflado (e foi corrigido na vitrine)

A descrição do `package.json` e a abertura do README afirmavam como
produção, sem medição: GPU coletiva descentralizada, multiplicador
x122, "investimento 1 BTC autorizado", engenharia reversa de
ferramentas comerciais, loop perpétuo, 77 bibliotecas e 11
orquestradores. Ocorrências medidas antes da correção: README com
x122 ×16, loop perpétuo ×14, engenharia reversa ×5, 1 BTC autorizado
×4, GPU descentralizada ×3, força computacional ×3 — e todos presentes
na description do pacote.

Correção: description reescrita classificando protótipo/simulação como
tal; README abre com **Estado real medido** e tabela de classificação;
guarda `test/real-genuino.test.mjs` (vermelha antes, verde depois)
reprova no `npm test` se a vitrine voltar a inflar. O corpo histórico do
README foi preservado como visão/protótipo sob a tabela — apagar a
ambição não é honestidade; nomeá-la é.

## Medido de verdade (2026-12-24)

### Assets GLB — parse real do container, SHA-256, determinismo

| Asset | Vértices | Triângulos | Bytes | Materiais/Imagens | Parse (mediana) |
|---|---:|---:|---:|---|---:|
| `SM_Barril_CIGKV.glb` | 1.757 | 3.333 | 233.656 | 1/1 | 0,039 ms |
| `SM_Hummer_CIGKV.glb` | 2.427 | 1.629 | 260.656 | 1/1 | 0,022 ms |
| `SM_Tanque_CIGKV.glb` | 4.401 | 2.806 | 337.924 | 1/1 | 0,034 ms |

Leitura honesta: são **props low-poly com textura** — prova de prop
(receita → GLB → jogo → aprovação de Lucas no G100 para tanque/Hummer),
**não** prova de asset hero, fauna ou cena. Hash estável entre leituras
(determinístico) nos três.

### Código e automação versionados

- Rust: 5.092 linhas em 16 arquivos (`crates/`).
- Node `src/`: 5.624 linhas em 31 arquivos.
- Testes Node: 13 arquivos; suíte completa executada nesta missão:
  **163 testes, 163 verdes** (antes da guarda nova) + `npm run validate`
  verde.
- Workflows: 11 no total, **10 agendados** — o sistema autônomo existe
  e commita; isso é fato medido, e também o risco de governança nomeado
  na auditoria (main muda sem olho humano entre vereditos).
- Catálogo de bibliotecas: **77 entradas de registro** em
  `data/libraries.json` — catálogo de referências validado por schema,
  **não** 77 bibliotecas instaladas ou dependências do build. A
  distinção é exatamente o tipo de inflação que esta missão corrige.

## Não medido — declarado, nunca estimado

- **GPU coletiva / ForgeNet com nós externos**: nenhum nó externo
  medido; o que existe é código local determinístico testado =
  protótipo.
- **Multiplicador x122**: nenhum benchmark comparativo reproduzível =
  simulação.
- **Reserva/investimento BTC**: nenhum saldo ou custódia provados neste
  checkout = plano em código.
- **BAIT**: esta frente não tocou no sistema autônomo nem em claims; a
  decisão vigente de Lucas ("deixa rodar o sistema é autônomo") fica
  intacta. Compra/propriedade e parecer jurídico seguem sem comprovante
  verificado — rodar não é estar regularizado.
- **F2 por prompt e vídeo nativo**: visão futura, não capacidade. Cada
  família nova de asset ainda exige receita própria.
- **Veredito F1 no moto g(100)**: pendente — girar barril/tanque/Hummer
  no preview; olho e dedo de Lucas decidem.
- **`cargo test` local**: toolchain Rust ausente no ambiente desta
  missão; a prova Rust é o CI (gates 1–9 do harness, gates 10/11
  declarados não viáveis no runner). `panel/status.json` segue sendo o
  artefato do harness no CI — defasado no repo desde 17/12 porque o CI
  publica como artifact, não commita de volta.

## Próximos passos (decisão de Lucas)

1. Merge desta PR (merge é dele) → guarda anti-inflação passa a valer
   no CI de toda mudança futura.
2. Veredito F1 no G100 — o passo mais barato e que mais vale.
3. F2 sobre família já provada: variação de barril/veículo por receita
   parametrizada, um asset por vez julgado no aparelho.
4. Quando quiser: evidência de propriedade do BAIT + parecer jurídico,
   e decisão consciente sobre repo público MIT e proteção da main
   contra commits diretos do loop sem CI no head.

## Atualização 2026-12-25 — Agente Eva (maternidade de nomes)

A pasta `agents/Agente_Eva/` tinha só documentos prometendo código e
números não executados nesta Forge (comandos inexistentes, "114.520
cunhagens/s", "96,3% híbridos", "30 testes", eras inconsistentes com o
marcador). Implementada de verdade sob governança do Ben57 AI
(`agents/Agente_Eva/GOVERNANCA_BEN57.md`), classificada sem inflar:

- **Provado (executado)**: maternidade determinística Python + espelho JS
  com paridade byte-a-byte por vetores dourados; genes de comprimento
  fixo e 8 formas distinguíveis (unicidade como prova, não promessa);
  35 testes Python + 7 testes JS verdes, incluindo injetividade amostral
  de 200 mil nomes sem colisão nos dois lados; berçário SQLite com quota
  imutável, auditoria por re-derivação, reencarnação idêntica e alocação
  oficial idempotente single-writer (`nomear`); job ForgeNet `eva.name`
  verificado por re-execução; campo `eva` de sugestão no Studio feed
  (script executado 8/8 jobs; JSON versionado não regenerado para não
  poluir o diff com timestamps/assinaturas).
- **Medido nesta máquina (2026-12-25, `agente_eva.py medir --n 1000000`)**:
  cunhagem pura Python 65.546/s, com SQLite 37.239/s, pura JS 134.409/s;
  híbridos 95,833% em 1M; correções de parto 0 em 1M; berçário
  ≈218 bytes/linha.
- **Protótipo**: órgãos determinísticos mínimos (BM25+RRF lexical,
  planejamento por regras, chunking, validação de forma, retry com
  mutação, recusa sob baixa confiança) — reais, mas não são LLM nem
  equivalentes aos frameworks que os inspiraram.
- **Visão / não autorizado**: API de rede, sharding bilionário, busca
  semântica. "1B/dia" é capacidade matemática (2^40/era, 256 eras) com
  throughput medido acima do ritmo exigido — registrar 1B de linhas/dia
  custaria ≈218 GB/dia e não é rotina operacional. "Token" = nome/
  identificador; nenhuma relação com BAIT/KRC/cripto.

- **Correção + primeiro uso real (2026-12-25, PR sem merge)**: a #53 foi
  mergeada depois da #54 e sobrescreveu `agente_eva.py`/`test_agente_eva.py`
  governados com a versão original — com docstring não fechada
  (`SyntaxError`, gates vermelhos na main e nas PRs de loop #55–#60) e
  sem `nomear`. A PR do primeiro uso restaura os arquivos governados da
  #54 byte a byte e executa os próximos passos 1–2 da governança:
  `scripts/eva-primeiro-uso.mjs` alocou 16 nomes oficiais (4 assets +
  12 jobs, únicos, idempotentes) em berçário fora do git, exportados em
  `panel/eva-registro.json`; o Studio feed passou a executar job
  `eva.name` por asset (12/12) e a aba ForgeNet exibe os nomes oficiais.
