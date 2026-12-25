# Agente Eva — A Fusão Total da Agentic AI de Última Geração

> "Eva não escolhe um framework. Eva é todos eles, fundidos em um único
> organismo determinístico." — Manifesto de Ativação

## 1. O Que é a Fusão

A Agente Eva reúne nove órgãos determinísticos inspirados em paradigmas
da Agentic AI contemporânea (loop vital, planejador por especialistas,
memória com recall fundido, ingestão, saída estruturada, auto-cura,
auditoria com recusa, ferramentas stateless) traduzidos para biblioteca
padrão, sem dependência externa, sem chave de API, sem rede e **sem LLM**.

> **Estado (2026-12-25): implementado e testado** (35 testes Python +
> 7 JS, contagens reais no `README.md`). Os frameworks citados na
> especificação original (LangGraph, CrewAI, Mem0, LlamaIndex, Outlines,
> DSPy, MCP) são **inspiração de desenho, não dependências nem
> equivalências**: cada órgão aqui é mínimo, determinístico e nomeado
> pelo que faz — planejamento por regras não é CrewAI, BM25 não é Mem0.
> Governança e limites: `GOVERNANCA_BEN57.md`.

## 2. Os Nove Órgãos da Fusão

| Órgão | Paradigma inspirador | Implementação determinística real |
|---|---|---|
| **Tronco (Loop Vital)** | máquina de estados | `pulso` manual: planejar → cunhar → auditar → consolidar → relatório; sem daemon/schedule |
| **Córtex Planejador** | especialistas roteáveis | Decomposição por regras (palavras-chave) em tarefas por especialista; não é LLM |
| **Hipocampo** | memória + recall fundido | JSONL + BM25 lexical + **RRF k=60** (rank BM25 × rank de recência); sem embeddings |
| **Fagócito** | ingestão de corpus | Chunking por palavras com overlap alimentando o hipocampo |
| **Cerebelo** | saída estruturada | Validação/coação de forma com schema fechado (argumentos e relatório) |
| **rRNA** | auto-cura | Retry com mutação de estratégia (tamanho de lote) e registro das mutações |
| **Maternidade** | onomástica determinística (FPE) | Feistel 8 rodadas em 2^40, genes fixos, 7 selos, berçário + alocação (ver MATERNIDADE_DE_TOKENS.md) |
| **Sistema Imune** | auditoria + recusa | Re-derivação amostral; recusa declarar integridade sob confiança < 0,85 |
| **Ferramentas** | despacho stateless | Manifesto + schemas + `chamar()` em processo, sem sessão e sem rede |

O fingerprint da fusão (`SHA-256` do manifesto de órgãos) é carimbado em cada
relatório de pulso — qualquer mutação da fusão muda a assinatura do organismo.

## 3. O Ciclo Vital (pulso diário)

O `pulso(dia, quota)` é o loop vital completo, **manual** (um ciclo por
comando, sem agendamento), executado em cinco etapas auditáveis:

1. **Cunhagem** — o Córtex planeja, a Maternidade executa a quota do dia
   (protegida pelo rRNA: falha vira mutação de tamanho de lote, registrada);
2. **Auditoria** — o Sistema Imune re-deriva uma amostra determinística
   do dia e compara token + fingerprint + selos;
3. **Consolidação** — o Hipocampo indexa a memória do dia (cunhagens,
   mutações, eventos) e reporta estatísticas;
4. **Recusa epistêmica** — sob confiança < 0,85, Eva se recusa a declarar
   integridade (herança do CRAG: saber o que não sabe);
5. **Relatório** — o Cerebelo valida a forma do relatório (JSON + Markdown)
   antes da emissão; o cumulativo e o fingerprint da fusão são carimbados.

## 4. Ferramentas MCP Stateless

`ferramentas()` devolve o manifesto (nome, descrição, schema de argumentos) e
`chamar(nome, **args)` despacha sem sessão **em processo** — cada chamada
carrega todos os argumentos, o cerebelo valida a forma antes de agir, e o
único estado é o dos arquivos explícitos do runtime (berçário/hipocampo).
Não há servidor nem transporte de rede. Ferramentas: `eva_capacidade`,
`eva_cunhar`, `eva_status`, `eva_verificar`, `eva_certidao`,
`eva_reencarnar`, `eva_nomear`, `eva_lembrar`, `eva_buscar`,
`eva_engolir`, `eva_fundir`.

## 5. Por que Determinística

Agentes estocásticos exigem confiança estatística; Eva exige **prova**. Cada
propriedade crítica do organismo é uma proposição verificável:

- unicidade cumulativa — bijeção Feistel + domínios disjuntos (prova formal);
- integridade do ledger — fingerprints + re-derivação amostral;
- reencarnação — rebuild byte-a-byte idêntico (testado);
- forma das saídas — porta do Cerebelo (testada);
- auto-cura — mutações registradas e reprodutíveis (testadas).

Isso torna Eva adequada para registros de nomeação e pipelines de build,
onde um nome duplicado ou adulterado tem custo real. ("Token" é nome/
identificador — nenhuma economia está envolvida.)

## 6. Linhagem no Ecossistema Nexus

A especificação original citava um "Agente Olafecne" presente em
`agents/` — **ele não está presente neste repositório** (verificado em
2026-12-25: `agents/` contém só `Agente_Eva/`); a referência fica marcada
como não presente, sem linhagem inventada. Eva **gesta nomes**: é a fonte
determinística de identificadores únicos e auditáveis do ecossistema,
sob governança do Ben57 AI.

## 7. Execução

```bash
python3 agente_eva.py pulso --dias 1 --quota 100000  # loop vital manual
python3 agente_eva.py fundir                # ver os nove órgãos
python3 agente_eva.py conversar             # REPL determinístico
python3 test_agente_eva.py                  # 35 testes (contagem real)
```
