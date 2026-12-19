# Topologia e Retopologia para Games

## Por que topologia importa

A topologia decide onde a malha deforma bem, onde a silhueta quebra e quanto pesa no GPU. Em jogos, a malha é triângulos (o driver triangula de qualquer forma) — a arte está em organizar os QUADS de forma que a triangulação imposta seja previsível. Regra de ouro: quad flow segue a direção da deformação; densidade proporcional à curvatura.

## Densidade e LOD

Props de ambiente: 500–5.000 tris em LOD0; personagens hero: 20.000–80.000; para mobile, divida por 4. O pipeline ZFORGE produz low-poly procedural: primitivas com densidade paramétrica (widthSeg, heightSeg, radial) e o modificador subdivide para densificar apenas onde o displace precisa. A retopologia automática (quad remesh, como o do Blender) está no roadmap W3 — o CSG BSP também.

## Polos e T-junctions

Polos (vértice com ≠4 arestas em malha quad) concentram deformação: posicione-os em áreas planas ou escondidas (axilas, virilhas, sola do pé). T-junctions (vértice no meio de aresta alheia) geram cracks no render e na impressão 3D: solda (weld) com epsilon 1e-4 corrige. O ZFORGE suporta weld e dropDegenerate como modificadores do spec.

## Silhueta primeiro

A silhueta lê a forma contra o fundo; o detalhe fino não compensa silhueta fraca. Ao modelar proceduralmente: (1) bloqueie proporções com primitivas de poucos segmentos; (2) verifique a silhueta em 8 ângulos; (3) só então densifique com subdivide + displace; (4) normais suavizadas por área (recalcNormals ponderado) — sem ângulos facetados indesejados.

## UVs sem distorção

Cada ilha UV deve manter área proporcional à área 3D; distorção inflama texels e quebra textura. Cilindros: u ao redor (com costura duplicada), v ao longo da altura; esferas UV: distorção nos polos — aceitável para props, evitável com reposicionamento de polos. Checkerboards testam distorção antes do bake. O ZFORGE gera UVs padronizadas por primitiva, prontas para os PNGs tileáveis do baker.

## Checklist de revisão

Vértices soldados? Winding consistente (volume assinado positivo)? Triângulos degenerados removidos? UVs em [0,1]? Normais normalizadas? LOD1/LOD2 gerados por decimação? Se um item falhar, o validador do ZFORGE aponta o ponto exato do spec que causou o problema — falha rápida, correção localizada.
