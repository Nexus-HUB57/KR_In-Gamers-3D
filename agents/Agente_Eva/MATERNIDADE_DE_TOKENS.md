# A Maternidade de Tokens — Especificação Completa

> "A maternidade não repete filho." — Agente Eva, Lei Fundamental nº 1

A Maternidade de Tokens é o órgão gerador da **Agente Eva**: uma fábrica de
nomes que cunha **1.000.000.000 (um bilhão) de tokens novos por dia, de forma
cumulativa**, produzindo **tokens híbridos e universais** destinados ao
desenvolvimento e à criação. Este documento especifica a matemática, as
garantias, o ciclo de vida e a operação do órgão.

> **Estado (2026-12-25): implementado e medido.** "Token" aqui = nome/
> identificador — não é criptoativo nem token de LLM. Onde este documento
> dizia números sem execução nesta Forge, eles foram substituídos pelos
> medidos (comando, data e máquina no `README.md`) ou marcados como
> especificação/visão. Bancos de genes são morfemas gerados
> combinatorialmente, não dicionário semântico curado; famílias
> `dev`/`cri`/`uni` são rótulos de posição no banco, não significado.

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

| Gene       | Radix | Bits | Padrão fixo | Exemplos reais do banco |
|------------|-------|------|-------------|-------------------------|
| Prefixo    | 256   | 8    | CVCV (4)    | `gomu`, `dubi`, `juka`  |
| Tema       | 64    | 6    | CVCV (4)    | `geco`, `noge`, `funo`  |
| Ligação    | 32    | 5    | CV (2)      | `nu`, `me`, `se`        |
| Radical    | 1024  | 10   | CVCVC (5)   | `tudog`, `licol`, `fuzuz` |
| Sufixo     | 256   | 8    | VCV (3)     | `ece`, `aru`, `imo`     |
| Forma      | 8     | 3    | —           | ver seção 3             |

A soma dos bits é **exatamente 40**: 8+6+5+10+8+3 = 40. Logo, o produto dos
radices é `2^40 = 1.099.511.627.776` nascimentos por era — e o espaço de
genes é uma fotografia exata do espaço de índices.

**Correção de engenharia (implementada):** a especificação original admitia
genes de comprimento variável (ligação vazia, radicais de tamanhos
distintos). Concatenar genes de comprimento variável **não é injetivo**
(ambiguidade de fronteira: `ab+c` = `a+bc`) e formas poderiam colidir
entre si. Por isso os genes têm **comprimento fixo por posição**
(4/4/2/5/3 = 18 chars) em alternância consoante/vogal perfeita: qualquer
junção permanece pronunciável e as fronteiras são recuperáveis sem
separador. Os bancos são gerados combinatorialmente de forma
determinística (enumeração explícita, filtro anti-blocklist, stride
coprimo; sem `random`, sem hash randomization) — mesma saída em Python e
no espelho JS, provada por vetores dourados.

Os genes carregam **famílias** `dev`/`cri`/`uni` por posição no banco
(~30/30/40 em prefixo, tema, radical e sufixo; ligação é costura
universal). São rótulos de cruzamento, não significado semântico.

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

As 8 formas implementadas, mutuamente distinguíveis por
comprimento/separador/caixa (é o que as torna injetivas entre si):
0 `id_canon` (minúsculo concatenado), 1 `snake_case`, 2 `kebab-case`,
3 `UPPER_SNAKE`, 4 `camelCase`, 5 `PascalCase`, 6 `UPPER` concatenado,
7 `dot.case`.

**Prova de unicidade cumulativa (esboço formal).** A rede Feistel balanceada
é uma composição de bijeções sobre `2^40` (cada rodada `(L,R) → (R, L⊕F(R))`
é invertível, com inverso `(L,R) → (R⊕F(L), L)`), logo `s ↦ p` é bijeção. A
decomposição de `p` em dígitos é bijeção (rebinalhamento exato de 40 bits).
Os genes de comprimento fixo recuperam os dígitos a partir das partes, e as
8 formas são conjuntos de strings disjuntos (distinguíveis por padrão),
logo a formatação também é injetiva. Portanto `i ↦ token` é injetiva no
universo inteiro (incluindo o marcador de era): **dois índices distintos
nunca produzem o mesmo token**. Como cada índice pertence ao domínio de exatamente um dia (os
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
| Dias por era no alcance diário           | ≈ 1.094 dias (≈ 3,0 anos)                   |
| Eras                                     | 256 (marcador `_eXX` de 2 dígitos hex)      |
| Nascimentos totais (todas as eras)       | 2^48 = 281.474.976.710.656 (≈ 2,81×10^14)  |
| Autonomia total a 1B/dia                 | ≈ 771 anos                                  |

Correção registrada: a especificação original dizia "65.536 eras" com
marcador de 2 dígitos hex — inconsistente (2 hex = 256 eras; 65.536
exigiria 4 dígitos). A conta acima é a do marcador `_eXX` implementado;
além da era 255 o nascimento é recusado com erro explícito, nunca
silenciosamente reusado. Quando a era esgota, o filho nasce com o marcador
de era (`…_e01`) e o espaço renova por completo dentro das 256 eras.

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
de parto** — a varredura avança deterministicamente dentro do domínio do
dia (a quota é contagem; a margem de 0,5% do alcance absorve correções sem
reusar índice nem quebrar a bijeção).

O selo **inofensivo** vale por construção, inclusive cruzando fronteiras:
os bancos vetam qualquer gene que contenha um fragmento de 2 caracteres de
uma palavra ofensiva fonotaticamente possível (o sufixo, último gene, veta
os completamentos `w[1:]` das palavras de 4 letras). Numa ocorrência da
palavra no nome, cada par de caracteres vizinhos ou está dentro de um gene
(vetado) ou cruza uma fronteira — e as fronteiras (posições 4, 8, 10, 15)
não são consecutivas, logo nenhum posicionamento escapa. Taxa medida:
**0 correções em 1.000.000** de nascimentos (2026-12-25); o mecanismo é
cinto de segurança e é testado por injeção de falha. Os demais selos
também valem por construção; a blocklist é curada e mínima, não exaustiva.

## 5. Híbridos e Universais

- **Token universal** é todo nascimento admitido: pelos sete selos, ele é
  utilizável para desenvolvimento e criação em qualquer sistema — a
  universalidade é uma propriedade de admissão, não uma promessa;
- **Token híbrido** é aquele cujos genes de assinatura (prefixo, tema,
  radical, sufixo) atravessam **duas ou mais famílias** (`dev`, `cri`,
  `uni`). A taxa medida sobre 1 milhão de nascimentos do dia 0 é
  **95,833%** (2026-12-25, `agente_eva.py medir --n 1000000`).

Exemplos reais do dia 0 (certidões reproduzíveis por `certidao`):

```
GOMU_GECO_NU_TUDOG_ECE   (slot 0, UPPER_SNAKE)
dubiNogeMeLicolAru       (slot 1, camelCase)
JUKA_FUNO_SE_FUZUZ_IMO   (slot 42, UPPER_SNAKE)
RIPODUVENOLORUNAPI       (slot 999999, UPPER)
vuzavezakomesukave       (dia 1 slot 0, id_canon)
```

(Os exemplos da especificação original eram ilustrativos e não
correspondiam a nenhum nascimento executado; foram substituídos.)

## 6. O Berçário (ledger cumulativo)

O Berçário é um ledger SQLite (WAL, inserção em lotes de 50.000) com
quatro tabelas:

- `nascimentos` — um registro por filho: índice global, era, dia, slot,
  token (UNIQUE), genoma completo, forma, famílias (código compacto),
  híbrido, universal, selos (bitmask), fingerprint SHA-256 completo e
  instante UTC do registro;
- `epocas` — fechamento diário: quota, cunhados, correções, híbridos,
  déficit, **cumulativo**;
- `meta` — quota fixada no primeiro uso e imutável depois (trava de
  governança do registro: o domínio é o alcance fixo, mudar a quota não
  migraria índices, mas tornaria as épocas incomparáveis; a Eva recusa);
- `alocacoes` — registro oficial de nomes (`nomear`): tipo, rótulo, hash,
  índice/token UNIQUE, idempotente por (tipo, rótulo, hash), single-writer.

O fingerprint amarra índice, token e genoma: qualquer adulteração do registro
quebra a comparação na auditoria por re-derivação (testado).

**Medido nesta máquina (2026-12-25, `medir --n 1000000`)**: cunhagem pura
Python **65.546/s**, com persistência SQLite **37.239/s**, pura JS
**134.409/s** — acima do ritmo exigido de 11.574,07/s para 1B/dia em
throughput. Mas o berçário custa ≈218 bytes/linha medidos: registrar
1B/dia custaria ≈218 GB/dia, inviável como registro completo diário
(sharding não resolve volume). Registro completo é para quotas
operacionais; o registro enxuto que importa é a alocação. O número
"114.520/s" da especificação original não tinha execução nesta Forge e
foi substituído pelos medidos.

## 7. Reencarnação (o berçário é imortal)

Porque o nascimento é função pura do índice, o Berçário inteiro pode ser
**reencarnado**: `reencarnar(de, ate)` limpa os dias e os recunha a partir
da fórmula com a quota de cada época, comparando token+fingerprint por
índice (testado: idêntico). Ressalva honesta: se alocações posteriores
ocuparam índices dentro do domínio de um dia já cunhado, a recunhagem pula
esses índices e o conjunto pode divergir — a divergência é reportada, não
escondida. Perder o banco não perde a fórmula: qualquer certidão renasce
de (dia, slot); o que se perde sem backup é o registro de alocações.

## 8. Uso para Desenvolvimento e Criação

Os filhos da maternidade servem diretamente ao ecossistema Nexus:

- **Desenvolvimento**: nomes de módulos, crates, pacotes, branches, features,
  agentes, MCP servers, chaves de cache, filas, tenants e variantes de
  experimento;
- **Criação**: nomes de personagens, mundos, assets 3D, faixas, paletas,
  campanhas, coleções e projetos artísticos;
- **Alocação oficial**: `nomear --tipo asset|job|agente|variante` consome
  o próximo índice livre do registro single-writer, idempotente por
  (tipo, rótulo, hash). Derivações puras (certidão, job ForgeNet
  `eva.name`, sugestão do Studio feed) não reservam nome;
- **Interoperabilidade**: a forma `id_canon` é identificador universal; as
  8 formas permitem adaptar o mesmo filho ao contexto (SQL aceita
  `UPPER_SNAKE`, rotas aceitam `kebab`, APIs aceitam `camel`);
- **Rastreabilidade**: a certidão (`dia`, `slot`) recupera genoma, famílias,
  selos e fingerprint — "quem é esse nome e de que cruzamento nasceu" é uma
  consulta, não uma pesquisa.

## 9. Interface de Operação (CLI e ferramentas MCP)

```bash
python3 agente_eva.py capacidade                 # matemática da capacidade
python3 agente_eva.py cunhar --dia 0 --quota 1000000
python3 agente_eva.py status                     # estado cumulativo do berçário
python3 agente_eva.py verificar --dia 0 --amostras 512
python3 agente_eva.py certidao --dia 0 --slot 42
python3 agente_eva.py reencarnar --de 0 --ate 2  # rebuild determinístico
python3 agente_eva.py nomear --tipo asset --rotulo barril --hash <sha256hex>
python3 agente_eva.py pulso --dias 1 --quota 100000  # loop vital manual
python3 agente_eva.py ferramentas                # manifesto de despacho
python3 agente_eva.py fundir                     # manifesto dos órgãos
python3 agente_eva.py medir --n 1000000          # benchmark desta máquina
python3 agente_eva.py conversar                  # REPL determinístico
```

Cunhagem acima de 10.000.000 exige `--confirmar-grande`. A Eva também
expõe as ferramentas `eva_capacidade`, `eva_cunhar`, `eva_status`,
`eva_verificar`, `eva_certidao`, `eva_reencarnar`, `eva_nomear`,
`eva_lembrar`, `eva_buscar`, `eva_engolir` e `eva_fundir` por despacho
stateless **em processo** (sem servidor, sem rede; estado só nos arquivos
do runtime).

## 10. Testes (a garantia é executada, não declarada)

A suíte `test_agente_eva.py` tem **35 testes** (contagem real executada em
2026-12-25, todos verdes; roda standalone e no CI) cobrindo: bancos
(tamanho, unicidade, fonotática, famílias, limpeza anti-blocklist),
Feistel roundtrip, injetividade amostral de 200.000 nomes sem colisão,
determinismo, 8 formas distinguíveis e injetivas entre si, híbrido
recomputável, era e limite do espaço, sete selos em 8.000 amostras,
certidão/fingerprint, domínios diários disjuntos, berçário
(cunhar/status/idempotência/quota imutável/confirmação de cunhagem
grande), auditoria com adulteração detectada, reencarnação idêntica,
alocação idempotente sem reuso e sem colisão com a cunhagem, correção de
parto por injeção de falha, hipocampo BM25+RRF, fagócito, cerebelo, rRNA,
imune com recusa, córtex, ferramentas/despacho, pulso com relatórios e
CLI. O espelho JS tem 7 testes em `test/eva.test.mjs` (paridade por
vetores dourados, injetividade de 200 mil, job ForgeNet `eva.name`).

## 11. Roadmap da Maternidade (visão — nada disto está implementado
## nem autorizado; ver GOVERNANCA_BEN57.md)

1. **Consumidor real de `nomear`** — pipeline do Forge3D alocando nomes
   de assets/jobs no registro, com backup do berçário definido;
2. **Sugestão EVA no painel Studio** — hoje ela existe só no feed;
3. **API de rede / sharding** — só com desenho, limites e decisão
   explícita de Lucas; o volume do berçário completo torna o registro
   bilionário diário inviável de qualquer forma;
4. **Exportação de vocabulário / linhagem por tema / busca semântica** —
   ideias da especificação original, sem código nem medição.
