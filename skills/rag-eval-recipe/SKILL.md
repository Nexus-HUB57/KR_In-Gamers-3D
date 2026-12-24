---
name: rag-eval-recipe
description: Golden set de recuperação para o corpus de conhecimento da Forge — indexa knowledge/ num store em memória, roda perguntas-canário com fonte esperada e devolve recall@k honesto nos dois sinais (denso vs híbrido BM25+RRF) com falhas expostas (gate de qualidade do RAG).
metadata:
  author: KR Forge (Nexus-HUB57)
  version: "1.1.0"
  tags: Forge3D Studio, RAG, retrieval, golden set, eval, qualidade, híbrido, BM25, RRF
  documentation: docs/estado-da-arte-2026.md
---

# Receita de Avaliação RAG (golden set) — Forge3D Studio

## Overview

Corpus de conhecimento sem gate é narrativa: qualquer .md novo pode destruir
o ranking silenciosamente. Esta skill executa o ciclo recomendado pelo estado
da arte (recall@k sobre perguntas-canário): indexa
`apps/zforge_node/knowledge/` num VectorStore em memória, roda 13
perguntas-canário com fonte esperada e devolve recall@k com auditoria dupla —
o gate roda no modo HÍBRIDO (Fase B: cosseno TF-IDF ⊕ BM25 fundidos por RRF
k=60, com header contextual por chunk) e cada resultado carrega também o
hit no modo denso (`denseHit`), permitindo provar o ganho da fusão sem
trocar de corpus. Recall medido no ciclo 2026-12-24: denso 11/13 no top-1,
híbrido 13/13 — mesmo corpus, sem mudar um parágrafo. Sem tocar em disco;
é o gate de qualidade do RAG nativo antes de evoluir para rerank neural
(bge-reranker-v2-m3 opt-in, cf. `docs/estado-da-arte-2026.md`).

## Quick Start

```bash
# Via MCP (forge-validate-mcp):
#   tools/call studio_run_skill {"name":"rag-eval-recipe","arguments":{"k":3}}

# Via Node:
node -e "import('./src/studio/skills.mjs').then(m => {
  const r = m.runSkill('rag-eval-recipe', { k: 3 });
  console.log(r.hits + '/' + r.queries, 'recall', r.recall);
  for (const f of r.results.filter((x) => !x.hit)) console.log('FALHA', f.query, '→', f.expect);
})"
```

## Parameter Reference

| Parâmetro | Tipo | Default | Descrição |
|---|---|---|---|
| `k` | int `[1,10]` | `3` | Corte de ranking por pergunta (recall@k) |
| `mode` | enum `hybrid\|dense` | `hybrid` | Sinal do gate: híbrido (RRF denso+BM25, default) ou denso puro p/ comparação |

## Usage Recipes

**Gate de PR (corpus alterado):** `{k: 3}` — exigir recall 13/13 no modo
híbrido antes de merge; qualquer falha indica colisão de termos entre doc
novo e canário existente.

**Provar o ganho do híbrido:** `{k: 1, mode: 'dense'}` vs `{k: 1}` — o denso
perde no top-1 (11/13 no ciclo atual), o híbrido não (13/13); os campos
`denseRecall` e `hybridRecall` do resultado guardam os dois números em uma
única execução.

**Diagnóstico fino:** `{k: 1}` — topo-1 puro: separa problema de ranking de
problema de conteúdo no corpus.

**Cobertura do corpus:** com `{k: 3}` verde, conferir que as fontes
esperadas das 13 perguntas cobrem docs distintos — cada doc da base deve
ganhar ao menos uma pergunta-canário.

## Error Handling

| Erro | Causa | Resolução |
|---|---|---|
| `k precisa estar em [1, 10]` | k fora da faixa | use entre 1 e 10 |
| `mode precisa ser 'hybrid' ou 'dense'` | mode inválido | use `hybrid` ou `dense` |
| recall < 13/13 | doc novo roubou o topo-1 de um canário | renomear termos colidentes ou reforçar o parágrafo âncora do doc antigo |
| `chunks = 0` | knowledge/ vazio ou caminho errado | rodar a partir da raiz do repo |
