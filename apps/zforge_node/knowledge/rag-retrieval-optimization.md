# RAG de Nível Produção para Conhecimento Técnico

## Onde o RAG perde retrieval

O experimento de contextual retrieval (Anthropic, 2024-2025) quantificou perdas e ganhos: prefixar cada chunk com contexto gerado por LLM reduz falhas de recall@20 em 35%; somar busca lexical (BM25) chega a 49%; adicionar rerank acumula 67% de redução (5,7% → 1,9%). A lição central: embeddings sozinhos são o elo fraco da cadeia — híbrido lexical + denso com rerank é o conjunto mínimo de produção, e a ordem de adoção importa (contexto primeiro, lexical depois, rerank por último).

## Chunking para documentação técnica

Tamanho de referência: 512 tokens (faixa útil 256–1024) com overlap de 10–20%, cortando sempre em fronteiras de seção e nunca no meio de bloco de código. Header contextual em cada chunk (doc > seção > subseção) devolve o contexto que o corte destruiu — versão barata com template determinístico, versão premium com LLM e prompt cacheado. A qualidade e a relevância dos documentos pesam mais que o tamanho exato do chunk: corpus curto e bom vence corpus grande e ruidoso em qualquer benchmark.

## Híbrido denso + lexical com RRF

Fundir ranking vetorial e BM25 com Reciprocal Rank Fusion (k=60) é o padrão validado; BGE-M3 entrega os dois sinais num único modelo multilíngue com contexto de 8192 tokens. Para embeddings, usar dimensões truncáveis (Matryoshka/MRL): 3072 → 1024/256 mantém qualidade com fração da memória; quantização int8/binary corta o custo do store com perda desprezível. Prefixo de tarefa assimétrico (query ≠ passage) é obrigatório nos modelos que o suportam (jina-embeddings, família BGE).

## Rerank: o ganho mais barato

Recuperar amplo (top-50) e rerankear para top-10/20 é o maior ganho por milissegundo gasto: Cohere Rerank 3.5+ destaca domínios difíceis como código e tecnologia; bge-reranker-v2-m3 roda self-hosted a custo zero via TEI. Query expansion leve (RAG-Fusion com 3 variações fundidas por RRF) e HyDE ficam para perguntas vagas em linguagem natural; um classificador de "precisa recuperar?" no estilo Self-RAG/CRAG economiza latência nas perguntas diretas de vocabulário da spec.

## Store e avaliação na escala da Forge

Com centenas a poucos milhares de vetores, a varredura exata de cosseno é rápida e tem recall de 100% — ANN (HNSW com m=16, ef_construct=100, ef_search 64–128) só compensa acima de ~50–100 mil vetores; sqlite-vec (C puro, int8, roda embutido) é o caminho de crescimento on-device. Avaliação contínua: golden set de perguntas-canário sobre o pipeline medindo recall@20 e faithfulness (RAGAS). GraphRAG completo apenas se surgirem perguntas globais de corpus — um grafo de links entre docs já dá o efeito de local search a custo mínimo.
