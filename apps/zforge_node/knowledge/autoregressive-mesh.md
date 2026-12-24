# Malhas Autorregressivas: Faces como Tokens

## A ideia central

MeshGPT (TUM) provou que um transformer pode gerar malhas como sequência de triângulos: um vocabulário quantizado (VQ) de embeddings geométricos (GCN) comprime a topologia, e um decoder gera os tokens imitando a compactação de malhas feitas por artista. O resultado tem topologia limpa e contagem de polígonos previsível — exatamente o perfil que um prop de jogo precisa, ao contrário de nuvens de triângulos soltos que saem de marching cubes sem cuidado.

## MeshAnything 1 e 2

MeshAnything v1 (ICLR) gera Artist-Created Mesh condicionado por nuvem de pontos, com teto de ~800 faces. O v2 introduz a tokenização AMT (Adjacent Mesh Tokenizer), que reutiliza 1 vértice entre faces adjacentes e dobra a eficiência de tokens: orçamento confirmado de 1600 faces, ~8 GB de VRAM e ~45 s por malha em A6000. Os autores recomendam alimentar o modelo com shapes de reconstrução, scan ou serviços de qualidade — nunca com geometria quebrada, que o modelo reproduz fielmente no pior sentido.

## EdgeRunner e a fronteira 2026

EdgeRunner (Luma AI, ICLR 2025) usa um autorregressive auto-encoder (ArAE) com espaço latente fixo e alcança 4000 faces em resolução 512³ — o teto prático atual da família. Em 2026 a frente avança em duas direções: SATO tokeniza strips de triângulos com segmentação de UV nativa (a UV nasce junto com a malha), e Q-MAGIC/QuadLink geram quads diretamente via tokenização circular ciente de singularidades. UV e quads nativos são o futuro imediato do AR-mesh para assets de jogo.

## Quando usar (e quando NÃO usar)

AR-mesh é retopologizador de shapes já resolvidos, não gerador de volume: condiciona geometria existente, não inventa forma. Falha em nuvens ruidosas e estoura o orçamento de faces em shapes complexos. Para a Forge: reservar para heros e props de primeiro plano que merecem topologia de artista; props de fundo seguem no caminho procedural nativo (primitivas + modificadores + decimate), que já atende o teto G100 de 2000 tris em LOD0 com cadeia de LOD monotônica.

## O caminho híbrido para quads

Pipeline recomendado em 2026: volume por marching cubes/octree → remeshing quad topológico (QuadWild-BiMDF, que dispensa solver comercial e publica builds prontas para Linux/Windows/macOS; ou Instant Meshes, field-aligned e interativo) → export preservando quads em OBJ/FBX — a API de remesh do Meshy aceita topology quad com target_polycount alvo. Monitorar Q-MAGIC e QuadLink: quando o AR-quad nativo amadurecer, o passo de remesh externo encolhe para um único comando na cadeia.
