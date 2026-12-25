# Agente Eva — A Fusão Total da Agentic AI de Última Geração

> "Eva não escolhe um framework. Eva é todos eles, fundidos em um único
> organismo determinístico." — Manifesto de Ativação

## 1. O Que é a Fusão

A Agente Eva é a **fusão total dos agentes AI de última geração**: cada órgão
do seu corpo encarna o melhor paradigma da Agentic AI contemporânea — os
mesmos órgãos que sustentam os sistemas agênticos de ponta (LangGraph,
CrewAI, Mem0, LlamaIndex, Outlines, DSPy, MCP) — traduzido para engenharia
determinística de biblioteca padrão, sem dependência externa, sem chave de
API, sem rede. Onde os frameworks originais pedem um runtime, Eva carrega o
paradigma como código puro e auditável. A fusão não é citação: é reengenharia
dos princípios, com as garantias matemáticas explícitas.

## 2. Os Nove Órgãos da Fusão

| Órgão | Funde | Implementação determinística |
|---|---|---|
| **Tronco Encefálico (Loop Vital)** | LangGraph / AutoGen-core | Máquina de estados `perceber → planejar → agir → refletir`; o pulso diário executa o ciclo completo com todos verificados |
| **Córtex Planejador** | CrewAI MoE / subagentes | Decomposição de missões em todos roteáveis por especialista (Maternidade, Imune, Hipocampo, Cerebelo) |
| **Hipocampo** | Mem0 / LlamaIndex | Memória episódica JSONL persistente + índice invertido BM25-lite + **recall fundido RRF k=60** (rank semântico × rank de recência) |
| **Fagócito** | docling / ingestão de corpus | Chunking determinístico de textos e alimentação do hipocampo |
| **Cerebelo** | Outlines | Porta estrutural: saída fora de forma não nasce (validação e coação de tipos em toda resposta) |
| **rRNA** | DSPy | Auto-cura: reexecução com mutação de estratégia (redução de lote, recompilação) e registro das mutações na memória |
| **Maternidade** | onomástica determinística + FPE | Bijeção Feistel 2^40, 1B/dia cumulativo, híbridos + universais (ver MATERNIDADE_DE_TOKENS.md) |
| **Sistema Imune** | CRAG + bge-reranker (KR_In-Gamers-3D) | Auditoria determinística por re-derivação, recusa epistêmica sob confiança baixa (não alucina integridade) |
| **Ferramentas** | MCP STATELESS 2026-07-28 | Manifesto de ferramentas com schemas + despacho sem sessão (args completos a cada chamada) |

O fingerprint da fusão (`SHA-256` do manifesto de órgãos) é carimbado em cada
relatório de pulso — qualquer mutação da fusão muda a assinatura do organismo.

## 3. O Ciclo Vital (pulso diário)

O `pulso_diario(dia)` é o loop vital completo, executado em cinco etapas,
todas idempotentes e auditáveis:

1. **Cunhagem** — o Córtex planeja, a Maternidade executa a quota do dia
   (protegida pelo rRNA: qualquer falha vira mutação e recompilação);
2. **Auditoria** — o Sistema Imune re-deriva uma amostra determinística
   (semeada pelo dia) e compara token + fingerprint + selos; saúde 100% ou
   recusa;
3. **Consolidação** — o Hipocampo indexa a memória do dia (cunhagens,
   mutações, eventos) e reporta estatísticas;
4. **Recusa epistêmica** — sob confiança < 0,85, Eva se recusa a declarar
   integridade (herança do CRAG: saber o que não sabe);
5. **Relatório** — o Cerebelo valida a forma do relatório (JSON + Markdown)
   antes da emissão; o cumulativo e o fingerprint da fusão são carimbados.

## 4. Ferramentas MCP Stateless

`ferramentas()` devolve o manifesto (nome, descrição, schema de argumentos) e
`chamar(nome, **args)` despacha sem sessão — cada chamada carrega todos os
argumentos, resultado completo, sem estado oculto (alinhado ao protocolo MCP
STATELESS 2026-07-28 e ao `server/discover` implementado no
KR_In-Gamers-3D). Ferramentas: `eva_capacidade`, `eva_cunhar`, `eva_status`,
`eva_verificar`, `eva_certidao`, `eva_reencarnar`, `eva_lembrar`,
`eva_buscar`, `eva_engolir`, `eva_fundir`.

## 5. Por que Determinística

Agentes estocásticos exigem confiança estatística; Eva exige **prova**. Cada
propriedade crítica do organismo é uma proposição verificável:

- unicidade cumulativa — bijeção Feistel + domínios disjuntos (prova formal);
- integridade do ledger — fingerprints + re-derivação amostral;
- reencarnação — rebuild byte-a-byte idêntico (testado);
- forma das saídas — porta do Cerebelo (testada);
- auto-cura — mutações registradas e reprodutíveis (testadas).

Isso torna Eva adequada para operar onde alucinação tem custo real: ledgers,
registros de nomeação, economias de criadores e pipelines de build.

## 6. Linhagem no Ecossistema Nexus

Eva é filha do mesmo projeto que o **Agente Olafecne** (o primeiro organismo
informacional yottascale, presente em `agents/`) e herda o espírito
organísmico: órgãos, metabolismo, imunidade e memória. Onde Olafecne
metaboliza informação, Eva **gesta nomes**: ela é a mãe dos tokens que os
demais agentes do ecossistema usarão para nomear tudo o que criarem e
construírem — 1 bilhão por dia, cumulativos, híbridos e universais.

## 7. Execução

```bash
python agente_eva.py pulso --dias 3        # fusão completa em operação
python agente_eva.py fundir                # ver os nove órgãos
python agente_eva.py conversar             # falar com Eva
python3 test_agente_eva.py                 # 30 testes, determinismo provado
```
