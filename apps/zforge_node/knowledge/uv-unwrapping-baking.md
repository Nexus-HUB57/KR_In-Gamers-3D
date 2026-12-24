# UV, Atlas e Baking para Malhas Geradas

## UV é o gargalo das malhas geradas

Marching cubes, octree e remesh automático produzem geometria sem UVs utilizáveis: ilhas esticadas, costuras arbitrárias e atlas fragmentado. Três respostas consolidadas em 2025-2026: reunwrap determinístico, mapeamento tri-planar e pintura por visão com inpainting em UV. A escolha precisa vir ANTES da texturização — trocar de estratégia no meio do pipeline é retrabalho garantido em todo asset que volta da tapeçaria.

## Reunwrap determinístico

xatlas segue como padrão de ferramenta: parametrização e empacotamento de atlas em C puro, integrável via FFI a partir do Rust. A frente 2025-2026 é o Semantic UV do Hunyuan3D Studio: unwrap guiado por partes semânticas do modelo, com ilhas que respeitam fronteiras de material — coerente com a regra da Forge de um material por prop. Densidade de texel uniforme (pixels por metro) e atlas 512² por prop mantêm o teto do aparelho-alvo sem estourar o orçamento de memória.

## Tri-planar como plano B

Para superfícies sem UV relevante — terreno, rocha, paredes modulares — o mapeamento projetado nos três eixos com blend pela normal elimina o problema pela raiz. É nativo no StandardMaterial3D do Godot 4 e barato de escrever em WGSL no shader pbr_orm da Forge. Custo: três leituras de textura extras no fragment shader; usar apenas onde a leitura visual pede (microdetalhe dominante em superfícies volumétricas, sem padrão dependente de UV) e documentar no blueprint da cena.

## Baking coerente

O baker da Forge gera ORM e normais a partir do MESMO campo de altura — coerência de microdetalhe entre canais, detalhada no doc de ruído procedural. Normais por Sobel com strength 1,5–3,0 para pedra e metal escovado; ilhas com padding e bleeding de 4–8 px para não vazar cor na costura; dilatação de bordas antes do cook. Atlas de luz NUNCA na UV0 (regra 04) — segunda UV dedicada ou bake por instância, nunca misturado ao mapa de material.

## Mipmaps e streaming

Tiles de 256/512 com cadeia de mipmap completa são o que o streaming de textura do Godot 4.8 (mip-level streaming com orçamento de VRAM) e o pipeline de materiais do Nanite esperam: mipmaps gerados no export, não em runtime, com alpha coverage preservado por nível para folhagem com recorte. Atlas mal compactado quebra a cadeia e vaza bleeding nos níveis distantes — checar visualmente os dois últimos mips antes de aprovar o asset no auditor.
