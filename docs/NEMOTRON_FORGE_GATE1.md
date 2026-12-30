# Nemotron × Forge3D — Gate 1 (comunidade, experimental)

Autorização: Lucas Thomaz, 2026-12-30 15:10 BRT — sincronia Nemotron ×
Forge3D autorizada se agregar. **Lucas participa da comunidade Nemotron.
Isto não é integração oficial NVIDIA**: não há acordo, credencial,
endosso ou suporte da NVIDIA neste código. Quem disser o contrário está
inflando — a guarda `docs/REAL_E_GENUINO.md` vale aqui também.

## O que o Gate 1 entrega de verdade

`src/nemotron/adapter.mjs`: crítica de receita de asset **antes de
forjar**, com recibo de proveniência.

- **Endpoint opcional do operador**: qualquer serviço OpenAI-compatível
  servindo um modelo Nemotron (ex.: NIM/vLLM auto-hospedado, ou API com
  chave própria do operador), configurado só por ambiente:
  `NEMOTRON_BASE_URL`, `NEMOTRON_MODEL`, `NEMOTRON_API_KEY` (opcional).
  Nenhuma credencial vem no código, nenhuma é inventada, a chave nunca
  aparece em recibo, log ou erro. Endpoint remoto exige HTTPS.
- **Fallback determinístico**: sem endpoint, sem rede, com timeout, erro
  HTTP ou resposta fora do schema, a crítica cai para regras de
  orçamento da Forge (tris, materiais, textura, pivô, família) — mesma
  entrada, mesma crítica, byte a byte. É o caminho que o CI prova.
- **Recibo honesto**: `source` é `nemotron-endpoint` **só** quando o
  modelo respondeu e a resposta validou no schema
  `{verdict, risks[], suggestions[]}`; no fallback, `model: null` e
  `fallbackReason` nomeado. Latência é medida na chamada, não estimada.
  Hashes SHA-256 de entrada/saída em JSON canônico; adulteração quebra
  `verifyCritiqueReceipt`.
- **EVA**: o recibo carrega sugestão determinística de nome derivada do
  hash de saída (`sugestaoParaHash`). Sugestão **não** é alocação
  oficial — alocação continua single-writer pelo registro EVA.

Crítica é conselho medido: não forja, não mergeia, não substitui o
auditor G100 nem o veredito de Lucas no aparelho.

## O que NÃO está provado (declarado, nunca estimado)

- **Nenhum modelo Nemotron rodou neste gate.** No CI e nesta entrega só
  o fallback e um endpoint mock em teste foram executados. Latência,
  custo e qualidade de um modelo real só existem quando o operador
  apontar um endpoint real e os recibos forem publicados.
- Nenhuma decisão de job ForgeNet por modelo (candidato ao Gate 2).
- Nenhum agente de jogo/fauna por modelo (candidato ao Gate 3, medido
  no aparelho).

## Gates seguintes (um por vez, com prova)

1. **Gate 1 (este)**: adaptador + fallback + recibo, CI verde.
2. **Gate 2**: endpoint real do operador, recibos publicados com
   latência/qualidade medidos em receitas reais; só então "o modelo
   criticou" vira frase permitida.
3. **Gate 3**: decisão de job ForgeNet ou agente de jogo com o mesmo
   recibo, medido no G100 antes de qualquer afirmação de escala.
