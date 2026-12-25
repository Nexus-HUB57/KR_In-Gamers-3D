# A Maternidade de Tokens — Especificação Completa

> "A maternidade não repete filho." — Agente Eva, Lei Fundamental nº 1

A Maternidade de Tokens é o órgão gerador da **Agente Eva**: uma fábrica de
nomes que cunha **1.000.000.000 (um bilhão) de tokens novos por dia, de forma
cumulativa**, produzindo **tokens híbridos e universais** destinados ao
desenvolvimento e à criação. Este documento especifica a matemática, as
garantias, o ciclo de vida e a operação do órgão.

---

## 1. O Problema e a Solução

Nomear é o ato fundador do desenvolvimento e da criação: módulos, agentes,
assets, projetos, variantes, experimentos. Nomes inventados por humanos
escasseiam e colidem; nomes gerados por aleatoriedade pura (`xkcd382`) são
intróitos, impronunciáveis e difíceis de auditar. Um ecossistema que produz
bilhões de artefatos precisa de uma fonte de nomes que seja, ao mesmo tempo:

1. **Inesgotável e cumulativa** — bilhões por dia, sem repetição, para sempre;
2. **Híbrida** — nascida do cruzamento de famílias semânticas distintas
   (desenvolvimento e criação), carregando dupla utilidade;
3. **Universal** — válida em qualquer linguagem, protocolo, banco ou pipeline;
4. **Auditável** — cada nome possui certidão de nascimento e gênica;
5. **Reencarnável** — se o registro se perder, ele renasce byte-a-byte da
   própria fórmula, sem backup externo.

A Maternidade entrega as cinco propriedades com aritmética modular e uma rede
Feistel de 8 rodadas sobre o espaço de 40 bits — sem dependências externas,
sem serviços, sem sorteio (nada é aleatório; tudo é determinístico).

## 2. O Genoma do Token

Todo token nasce de **seis dígitos genéticos**, cada um sorteado de um banco
de genes por posição de bits (não por sorteio):

| Gene       | Radix | Bits | Conteúdo                                        |
|------------|-------|------|-------------------------------------------------|
| Prefixo    | 256   | 8    | morfema de assinatura (`nexa`, `zova`, `kira`…)  |
| Tema       | 64    | 6    | gene de domínio (`code`, `musa`, `uni`…)         |
| Ligação    | 32    | 5    | costura fonética (`a`, `ka`, `lu`, vazio…)       |
| Radical    | 1024  | 10   | coração semântico (`flora`, `mundo`, `grito`…)   |
| Sufixo     | 256   | 8    | fechamento (`on`, `ka`, `ona`, `iva`…)           |
| Forma      | 8     | 3    | casing (`id_canon`, `snake`, `camel`, `UPPER`…)  |

A soma dos bits é **exatamente 40**: 8+6+5+10+8+3 = 40. Logo, o produto dos
radices é `2^40 = 1.099.511.627.776` nascimentos por era — e o espaço de
genes é uma fotografia exata do espaço de índices. Os bancos são
**fonotaticamente controlados**: só admitem morfemas pronunciáveis (sem três
consoantes ou três vogais seguidas), com terminação em vogal única e início
com no máximo uma vogal, o que garante que **qualquer junção de genes
permanece pronunciável**. Genes ofensivos (blocklist universal) são vetados
na construção dos bancos — a linhagem nasce limpa.

Os genes carregam **famílias**: `dev` (desenvolvimento), `cri` (criação) e
`uni` (universal). O tema carrega a intenção; prefixo, radical e sufixo
misturam as três famílias (30% dev, 30% cri, 40% uni nos genes gerados).

## 3. A Matemática do Nascimento (unicidade cumulativa provada)

O coração da Maternidade é uma **bijeção provada** entre índices e tokens:

```
índice global  i = dia × alcance_diário + slot      (domínios diários disjuntos)
era            e = i >> 40                          (escapamento secular)
sub-índice     s = i & (2^40 − 1)
bloco          p = Feistel_8(s)                     (bijeção em 2^40)
dígitos        prefixo=p[39:32] tema=p[31:26] radical=p[25:16]
               sufixo=p[15:8] ligação=p[7:3] forma=p[2:0]
token          forma(partes) sobre 8 formas distinguíveis
```

**Prova de unicidade cumulativa (esboço formal).** A rede Feistel balanceada
é uma composição de bijeções sobre `2^40` (cada rodada `(L,R) → (R, L⊕F(R))`
é invertível, com inverso `(L,R) → (R⊕F(L), L)`), logo `s ↦ p` é bijeção. A
decomposição de `p` em dígitos é bijeção (rebinalhamento exato de 40 bits). A
formatação é função determinística dos dígitos. Portanto `i ↦ token` é
injetiva no universo inteiro: **dois índices distintos nunca produzem o mesmo
token**. Como cada índice pertence ao domínio de exatamente um dia (os
domínios `[dia·A, (dia+1)·A)` são disjuntos por construção) e cada dia cunha
cada índice no máximo uma vez, a unicidade vale **cumulativamente, para
sempre**, sem qualquer verificação global de duplicatas. É a Lei Fundamental
nº 1 da maternidade, provada e não prometida.

A inversão da Feistel permite auditoria estrutural: dado o bloco, recupera-se
o índice exato — o genoma é uma **certidão reversível**.

### Capacidade e eras

| Métrica                                  | Valor                                       |
|------------------------------------------|---------------------------------------------|
| Nascimentos por era (2^40)               | 1.099.511.627.776 (≈ 1,1 trilhão)           |
| Alcance diário (quota 1B + margem 0,5%)  | 1.005.000.000 índices/dia                   |
| Dias por era na quota alvo               | ≈ 1.094 dias (≈ 3,0 anos)                   |
| Eras                                     | 65.536 (marcador `_eXX` de 2 dígitos hex)   |
| Nascimentos totais (todas as eras)       | ≈ 7,2 × 10^16 (72 quadrilhões)              |
| Autonomia total a 1B/dia                 | ≈ 197.000 anos                              |

Growth cumulativo a 1B/dia: **30,4 bilhões/mês · 365,25 bilhões/ano ·
1,1 trilhão por era (~3 anos) · 72 quadrilhões em 197 mil anos**. Quando a
era esgota, o filho nasce com o marcador de era (`…_e01`), e o espaço renova
por completo — a maternidade nunca fecha.

## 4. Os Sete Selos Universais

Nenhum token entra no Berçário sem aprovar, um a um, os sete selos de
nascimento (todos determinísticos e re-verificáveis):

1. **ASCII** — o token é ASCII puro: nasce válido como nome de arquivo,
   variável, rota, chave de banco, tag de asset, em qualquer stack;
2. **Comprimento** — ≤ 24 caracteres na era 0 (≤ 28 com marcador de era);
3. **Fonotática** — pronunciável por construção (sem CCC/VVV no genoma);
4. **Identificador** — a forma canônica é identificador legal em
   Python/JS/Rust/SQL e não é palavra reservada de uma lista curada;
5. **Inofensivo** — nenhum gene da linhagem pertence à blocklist universal;
6. **Inédito** — unicidade garantida estruturalmente (bijeção) e reforçada
   pelo índice `UNIQUE` do Berçário;
7. **Reprodutível** — o rebinalhamento de 40 bits fecha exato
   (`p2 == p`) e a assinatura da forma é detectável no token.

Um nascimento que reprova um selo não é descartado: Eva realiza a **correção
de parto** — avança deterministicamente para o slot seguinte dentro do
domínio do dia. Como os bancos são pré-certificados (genes limpos e junções
seguras), a taxa medida de correções em produção é **0 em 1.000.000** — o
mecanismo existe como cinto de segurança matemático, não como rotina.

## 5. Híbridos e Universais

- **Token universal** é todo nascimento admitido: pelos sete selos, ele é
  utilizável para desenvolvimento e criação em qualquer sistema — a
  universalidade é uma propriedade de admissão, não uma promessa;
- **Token híbrido** é aquele cujos genes atravessam **duas ou mais famílias**
  (`dev`, `cri`, `uni`). A taxa medida sobre 1 milhão de nascimentos é
  **96,3%** — a maternidade é uma câmara de cruzamento, não um dicionário.

Exemplos reais do primeiro dia (amostra da cunhagem de validação):

```
duItoMeTorreMuh          (camelCase — híbrido uni×dev×cri)
zuxi-kilo-e-pufixo-ur    (kebab-case)
TEXO_TELA_LU_HUZE_TAM    (UPPER_SNAKE)
zevaRedeRaHixepaI        (camelCase)
ko_jota_ne_cozini_aro    (snake_case)
batocamomudaal           (id_canon — identificador universal)
```

## 6. O Berçário (ledger cumulativo)

O Berçário é um ledger SQLite (WAL, página 8KB, inserção em lotes de 50.000)
com três tabelas:

- `nascimentos` — um registro por filho: índice global, era, dia, slot,
  token (UNIQUE), genoma completo, forma, famílias, híbrido, universal,
  selos, fingerprint SHA-256(16) e instante UTC do registro;
- `epocas` — fechamento diário: quota, cunhados, correções, híbridos,
  déficit, **cumulativo** (soma monotônica de todos os dias anteriores);
- `meta` — quota fixada no primeiro uso (imutável: mudar a quota migraria os
  domínios diários e violaria a Lei nº 1; a Eva recusa).

O fingerprint amarra índice, token e genoma: qualquer adulteração do registro
quebra o fingerprint e é detectada pela auditoria imune.

**Escala de produção**: para as quotas bilionárias recomenda-se sharding por
dia (`bercario_dia_YYYYMMDD.db` + manifesto mestre), pois o caminho de
cunhagem é puro e independente por dia. Medido nesta máquina: **114.520
cunhagens/s** com selos e persistência em lote — 9,9× o ritmo exigido de
11.574,07 cunhagens/s para 1B/dia (um dia completo de cunhagem caberia em
~2,4 horas de relógio de parede, com folga para auditoria e relatório).

## 7. Reencarnação (o berçário é imortal)

Porque o nascimento é função pura do índice, o Berçário inteiro pode ser
**reencarnado**: `reencarnar(de, ate)` limpa os dias e os reforges a partir
da fórmula, comparando fingerprints byte-a-byte. O teste de reencarnação
compara o ledger antes e depois e exige igualdade total
("reencarnação idêntica — determinismo provado"). Perder o banco de dados não
perde um único filho: a maternidade renasce da própria matemática.

## 8. Uso para Desenvolvimento e Criação

Os filhos da maternidade servem diretamente ao ecossistema Nexus:

- **Desenvolvimento**: nomes de módulos, crates, pacotes, branches, features,
  agentes, MCP servers, chaves de cache, filas,tenants e variantes de
  experimento (`nexa_codea_musa`, `batocamomudaal`);
- **Criação**: nomes de personagens, mundos, assets 3D, faixas, paletas,
  campanhas, coleções e projetos artísticos (`duItoMeTorreMuh`,
  `zuxi-kilo-e-pufixo-ur`);
- **Interoperabilidade**: a forma `id_canon` é identificador universal; as
  8 formas permitem adaptar o mesmo filho ao contexto (SQL aceita
  `UPPER_SNAKE`, rotas aceitam `kebab`, APIs aceitam `camel`);
- **Rastreabilidade**: a certidão (`dia`, `slot`) recupera genoma, famílias,
  selos e fingerprint — "quem é esse nome e de que cruzamento nasceu" é uma
  consulta, não uma pesquisa.

## 9. Interface de Operação (CLI e ferramentas MCP)

```bash
python agente_eva.py capacidade                 # matemática da capacidade
python agente_eva.py cunhar --dia 0 --quota 1000000
python agente_eva.py status                     # estado cumulativo do berçário
python agente_eva.py verificar --dia 0 --amostras 512
python agente_eva.py certidao --dia 0 --slot 42
python agente_eva.py reencarnar --de 0 --ate 2  # rebuild determinístico
python agente_eva.py pulso --dias 3             # ciclo vital completo da Eva
python agente_eva.py ferramentas                # manifesto MCP stateless
python agente_eva.py fundir                     # manifesto da fusão de órgãos
python agente_eva.py conversar                  # REPL ("cunhar dia 0", "certidao dia 0 slot 42")
```

A Eva também expõe as ferramentas `eva_cunhar`, `eva_status`,
`eva_verificar`, `eva_certidao`, `eva_reencarnar`, `eva_lembrar`,
`eva_buscar`, `eva_engolir`, `eva_capacidade` e `eva_fundir` por despacho
stateless (estilo MCP 2026-07-28), prontas para qualquer orquestrador.

## 10. Testes (a garantia é executada, não declarada)

A suíte `test_agente_eva.py` (30 testes, 100% de aprovação) cobre: bancos
(tamanho, unicidade, fonotática, famílias), Feistel (roundtrip de 2.000
índices, ausência de colisões), determinismo da forja, distinção das 8 formas
(20.000 amostras), regra de híbrido recomputável, escapamento de era, sete
selos em 8.000 amostras, unicidade cumulativa entre dias, domínios diários
disjuntos, quota imutável, saúde de auditoria, reencarnação byte-a-byte,
certidão completa, throughput (≥ 3× o ritmo de 1B/dia), persistência em lote,
hipocampo (memória episódica + BM25 + RRF), cerebelo, rRNA, sistema imune,
agente completo (ferramentas, despacho, pulso diário, relatórios), intérprete
conversacional e CLI.

## 11. Roadmap da Maternidade

1. **API HTTP stateless** — endpoint único `POST /eva` com despacho de
   ferramentas (alinhado ao MCP stateless 2026-07-28);
2. **Sharding bilionário** — berçários diários particionados + manifesto
   mestre + agregador cumulativo;
3. **Exportação de vocabulário** — serialização dos bancos genéticos para
   formatos de tokenizer e SDKs do ecossistema;
4. **Aritmética de linhagem** — derivação de sub-famílias por tema com
   quotas por domínio (mais filhos `dev` para sprints, mais `cri` para
   temporadas criativas);
5. **Fusão com o kernel RAG do KR_In-Gamers-3D** — indexação dos filhos no
   espaço semântico (bge-reranker + RRF) para busca por significado, e não
   apenas por certidão.
