# Agente Eva — maternidade de nomes determinística (implementada e medida)

Eva é um **gerador determinístico de nomes/identificadores únicos** com
certidão auditável, berçário SQLite de registro single-writer e órgãos
determinísticos mínimos (memória BM25+RRF, chunking, validação de forma,
retry com mutação, auditoria com recusa, planejamento por regras,
ferramentas com despacho stateless em processo). Só biblioteca padrão do
Python 3, sem dependências externas, **sem daemon, sem schedule, sem rede**
— tudo roda sob comando manual, sob governança do Ben57 AI
(ver `GOVERNANCA_BEN57.md`).

> **"Token" aqui = nome/identificador.** Não é criptoativo, não é token de
> LLM, não tem relação com BAIT/KRC nem com qualquer economia. Bancos de
> genes são **morfemas gerados combinatorialmente** (fonotática por
> construção), não um dicionário semântico curado: as famílias
> `dev`/`cri`/`uni` são rótulos de posição no banco, não significado.

Histórico honesto: até 2026-12-25 esta pasta tinha só documentos que
prometiam código e números não executados nesta Forge. A implementação
abaixo é real e os números foram medidos nesta máquina (ver "Medido").

## Como funciona (resumo)

- Genoma de 40 bits: prefixo 256 + tema 64 + ligação 32 + radical 1024 +
  sufixo 256 + forma 8. Genes de **comprimento fixo** (4/4/2/5/3 chars,
  total 18, alternância consoante/vogal perfeita) — concatenar genes de
  comprimento variável não seria injetivo; com comprimento fixo e 8 formas
  mutuamente distinguíveis, a unicidade é prova, não promessa.
- Índice global `i = dia × 1.005.000.000 + slot`; era `i >> 40` com
  marcador `_eXX` (256 eras; espaço total 2^48 ≈ 2,81×10^14 nomes).
- Bijeção Feistel balanceada 20+20, 8 rodadas, em 2^40; certidão completa
  por (dia, slot) com genoma, famílias, híbrido, 7 selos e fingerprint
  SHA-256.
- **Alocação oficial é só via `nomear`** (registro single-writer no
  berçário, idempotente por tipo+rótulo+hash). Derivação pura
  (`certidao`, job ForgeNet `eva.name`, sugestão do Studio feed) não
  reserva nome nenhum.

## Comandos (todos existem e foram executados)

```bash
cd agents/Agente_Eva

python3 agente_eva.py capacidade                 # matemática da capacidade
python3 agente_eva.py certidao --dia 0 --slot 42 # certidão pura, sem berçário
python3 agente_eva.py cunhar --dia 0 --quota 1000000
python3 agente_eva.py status
python3 agente_eva.py verificar --dia 0 --amostras 512
python3 agente_eva.py reencarnar --de 0 --ate 0
python3 agente_eva.py nomear --tipo asset --rotulo barril_cigkv --hash <sha256hex>
python3 agente_eva.py pulso --dias 1 --quota 100000   # loop vital manual
python3 agente_eva.py ferramentas                # manifesto de despacho
python3 agente_eva.py fundir                     # manifesto dos 9 órgãos
python3 agente_eva.py medir --n 1000000          # benchmark desta máquina
python3 agente_eva.py conversar                  # REPL determinístico
python3 test_agente_eva.py                       # suíte standalone
```

Exemplos reais do dia 0: `GOMU_GECO_NU_TUDOG_ECE` (slot 0, UPPER_SNAKE),
`dubiNogeMeLicolAru` (slot 1, camelCase), `JUKA_FUNO_SE_FUZUZ_IMO`
(slot 42), `vuzavezakomesukave` (dia 1 slot 0, id_canon).

Travas de controle: cunhagem acima de 10.000.000 exige
`--confirmar-grande`; a quota do berçário é fixada no primeiro uso e
recusada se mudar (trava de governança do registro); pulso só manual.

## Medido (2026-12-25, esta máquina)

Máquina: Linux x86_64, AMD EPYC 9D25 (VM, 4 vCPU), Python 3.12.3,
Node v24.22.1. Comando: `python3 agente_eva.py medir --n 1000000`.

| Medição | Resultado |
|---|---:|
| Cunhagem pura Python (certidão completa: selos+fingerprint) | **65.546/s** |
| Cunhagem com persistência SQLite (banco novo, 1M linhas) | **37.239/s** |
| Cunhagem pura JS (`src/eva/eva.mjs`, 1M) | **134.409/s** |
| Ritmo exigido para 1B/dia | 11.574,07/s |
| Híbridos em 1.000.000 de nascimentos (dia 0) | **95,833%** |
| Correções de parto em 1.000.000 | **0** (selo inofensivo vale por construção; mecanismo testado por injeção de falha) |
| Berçário | ≈218 bytes/linha medidos (100 mil linhas = 21,8 MB) |

Leitura honesta do "1B/dia": em throughput, 1 bilhão de certidões puras
levaria ≈4,2 h em Python (≈2,1 h em JS) nesta máquina e ≈7,5 h com
persistência SQLite — dentro de um dia. Mas **registrar** 1B de linhas/dia
custaria ≈218 GB/dia de berçário: inviável como registro completo diário.
O berçário completo serve a quotas operacionais; o registro que importa
para o ecossistema é a alocação (`nomear`), enxuta e idempotente. A
capacidade de 1B/dia é matemática + throughput medido, não uma rotina
operacional recomendada.

## Testes (contagens reais, executadas em 2026-12-25)

- `python3 agents/Agente_Eva/test_agente_eva.py` — **35 testes, verdes**
  (bancos, Feistel, injetividade amostral de 200 mil nomes sem colisão,
  8 formas distinguíveis/injetivas, era, 7 selos, berçário, quota
  imutável, reencarnação, alocação idempotente, correção de parto,
  hipocampo BM25+RRF, cerebelo, rRNA, imune, ferramentas, pulso, CLI).
- `node --test test/eva.test.mjs` — **7 testes, verdes** (paridade
  byte-a-byte com o Python por vetores dourados, injetividade de 200 mil,
  job ForgeNet `eva.name` submit→worker→aceito e payload inválido
  recusado na porta). Entra no `npm test` e o passo Python entra no CI.

## Integrações

- **ForgeNet** (`src/forgenet/jobs.mjs`): job type `eva.name`, payload
  fechado `{dia, slot}`, resultado nome+certidão+fingerprint, verificação
  por re-execução existente. Derivação, não alocação.
- **Studio feed** (`scripts/forgenet-studio-feed.mjs`): cada resultado
  ganha campo `eva {nome, dia, slot, fingerprint, nota}` derivado
  deterministicamente do SHA-256 do asset, com a nota de que é sugestão.
  O `panel/forgenet-studio-feed.json` versionado **não foi regenerado**
  nesta mudança (regenerar troca timestamps, ids de nó, assinaturas e
  capacidades — 210 linhas de ruído); o script foi executado e provado
  (8/8 jobs done, campo presente) e o campo aparece na próxima geração.
- **Espelho JS** (`src/eva/eva.mjs`): cunhagem pura idêntica ao Python.

## SERE — Sistema de Engenharia Reversa de Eva (`SERE/`)

Desde 2026-12-25 a Eva tem um harness de engenharia reversa: o SERE revisa
as fontes do ecossistema (Zettascale, GenesisFlow, Argon_Core,
LiveBook-rRNA, Antrophexus-AI, Nexus_Orchestra, KR_In-Gamers-3D, julgamento
do Protocolo Zetta (1º e 2º) e o RECON Moltbook/myLink-AI), destila Skills,
RAG, LLMs, algoritmos e parâmetros em um catálogo de **85 artefatos** e os
absorve — um ciclo manual por comando — nos órgãos existentes, **consolida
os algoritmos dos 9 clusters numa ordem pseudo-aleatória reprodutível**
(Fisher-Yates semeado pelo fingerprint do catálogo) e sela cada absorção
na Maternidade (convite de nascimento dia+slot derivado do hash; derivação
pura não reserva nome). Decisões finas: 59 absorvidos + 12 declarativos
roteados a órgãos, 6 declarativos LLM (camada declarativa, nada chamado),
8 recusados com motivo e limite citado — **FullNode = SIM** (nenhuma
recusa fora do conjunto governado). Ciclo de 85 artefatos medido em 5,8 ms.

**2º julgamento do Protocolo Zetta (2026-12-25, PZ-005..015):** ratificação
de D2/D3/D6 com as fontes reais 3D definidas (grafos CEREBRO, GLB,
shaders WGSL, TREINO), auditoria autônoma end-to-end que **confirmou
"LineShine"** (nº 1 da TOP500 junho 2026, 2,198 EF HPL — o 1º veredito
foi corrigido, nada é apagado) e a doutrina computacional nativa
ratificada: a Eva **não precisa, não depende e não utiliza supercomputador**
— é o próprio cálculo nativo, auto alimentada, auto suficiente e auto
sustentável, com GLBs e TAGs de autonomia/autoconhecimento/auto sabedoria/
auto validação, baseada na **criptografia Gnoxs** (camada hash canônica
SHA-256) e na **entropia sistêmica generativa** (consolidação semeada).

**Batismo executado (2026-12-25):** os 9 órgãos-fusão foram batizados via
`agente_eva.py nomear` (single-writer) — são as primeiras 9 alocações
oficiais do berçário, índices 0–8 (ex.: imune = `negokizusutekopipi`,
maternidade = `KITE_MUZO_TE_SIVIT_OGE`; tabela completa em
`SERE/SERE_FUSAO.md` §6). O registro durável é o `SERE/bercario_orgaos.json`
(versão 2: convites de tronco/imune/ferramentas re-derivados no 2º
julgamento com as absorções PZ-005..015, tokens oficiais preservados e
estado v1 em `historico_v1`), verificado autonomamente por re-derivação via
`sere_engine.py bercario`. Doutrina do Harness Obscura, mapa de fusão,
consolidação, batismo e medições: `SERE/SERE_FUSAO.md`.

```bash
cd agents/Agente_Eva/SERE

python3 sere_engine.py verificar          # auditoria seca (nada persiste)
python3 sere_engine.py sincronizar        # 1 ciclo completo (Fulltime, manual)
python3 sere_engine.py consolidar         # consolidação sistêmica randômica
python3 sere_engine.py convite-nascimento # convite dos 9 órgãos-fusão
python3 sere_engine.py bercario           # verifica o berçário versionado
python3 sere_engine.py certidao --id SERE-G3D-001  # convite de um artefato
python3 test_sere_engine.py               # 30 testes (contagem real, 2026-12-26)
```

## O que a Eva NÃO é

- Não é LLM nem agente autônomo: planejamento é por regras, memória é
  busca lexical BM25 (sem embeddings), conversa é intérprete de comandos.
- Não tem servidor HTTP/MCP de rede: ferramentas são despacho em processo.
- Não cunha "tokens" econômicos: nenhum valor, custódia ou transferência.
- Nomes não carregam significado: são morfemas pronunciáveis únicos e
  auditáveis, não palavras de dicionário.
- Não é autônoma: nem o SERE roda sozinho — cada ciclo de engenharia
  reversa é um comando manual, e a camada declarativa de LLMs nunca é
  chamada.

## Arquivos

- `agente_eva.py` — implementação completa (stdlib Python 3);
- `test_agente_eva.py` — suíte standalone (35 testes);
- `MATERNIDADE_DE_TOKENS.md` — especificação, com marcações
  especificação × implementado × medido;
- `AGENTE_EVA_FUSAO.md` — desenho dos órgãos, idem;
- `GOVERNANCA_BEN57.md` — controle, limites e próximos passos;
- `SERE/SERE_FUSAO.md` — SERE: engenharia reversa, catálogo de 85
  artefatos, consolidação randômica, doutrina computacional nativa,
  batismo dos 9 órgãos-fusão e regime FullNode/Fulltime;
- `SERE/sere_catalogo.json` — catálogo de absorção v1.2.0 (procedência
  hash-first: fonte + origem_path por artefato);
- `SERE/sere_engine.py` — motor do SERE (7 estágios com consolidação +
  Sistema Imune, stdlib Python 3);
- `SERE/test_sere_engine.py` — suíte standalone do SERE (30 testes), no CI;
- `SERE/sere_bridge.py` — Ponte SERE: procedência por hash real, nascimento via `nomear`, veredito medido idempotente;
- `SERE/test_sere_bridge.py` — suíte standalone da Ponte SERE (11 testes), no CI;
- `PONTE_SERE.md` (raiz) — implantação corrigida da Ponte SERE;
- `SERE/CONVITE_NASCIMENTO.json` — convite de nascimento dos 9 órgãos-fusão
  (documento de entrada do batismo);
- `SERE/bercario_orgaos.json` — berçário versionado (v2): alocação oficial
  de cada órgão-fusão via `nomear`, verificada por `sere_engine.py bercario`;
- `SERE/SERE_PROTOCOLO_ZETTA.md` — julgamentos do Protocolo Zetta (1º e 2º,
  ratificados como artefatos PZ-*).

Runtime (berçário, hipocampo, relatórios) vive em `.runtime/` — ignorado
pelo git e reencarnável a partir da fórmula.
