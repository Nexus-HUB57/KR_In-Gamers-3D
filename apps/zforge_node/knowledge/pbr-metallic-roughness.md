# PBR: Workflow Metallic-Roughness

## O que é PBR

PBR (Physically Based Rendering) é um modelo de sombreamento em que os materiais são descritos por propriedades físicas mensuráveis, não por aparência empírica. O objetivo: um mesmo material parece correto sob qualquer iluminação, de um protótipo em three.js até a iluminação final de um motor como Unreal Engine 5. O workflow metallic-roughness (também chamado metalness/roughness ou ORM) é o padrão do glTF 2.0, do Unity (URP/HDRP), do Godot 4 e do three.js — por isso o ZFORGE 3D o adota como formato canônico.

## Os três canais fundamentais

O canal **metallic** é binário na natureza: 0 = dielétrico (madeira, plástico, pedra, pele), 1 = metal (ferro, ouro, cobre). Metais tingem a reflexão com a própria cor base; dielétricos refletem luz incolor com intensidade F0 ≈ 0,04 (4%). Valores intermediários (0,2–0,8) raramente existem em materiais reais: use apenas para transições suaves, sujeira ou camadas mixadas.

O canal **roughness** controla o micro-detalhe da superfície: 0 = espelho perfeito (blur zero na reflexão), 1 = totalmente difuso. Roughness é o canal mais importante para leitura visual — ele separa polido de gasto, novo de velho. Varie roughness dentro do mapa (sujeira nas cavidades) em vez de usar um valor chapado.

O **baseColor** carrega a cor albedo: para dielétricos, cor pura sem informação de luz; para metais, a cor do reflexo. Nunca inclua sombras ou oclusão pintadas no albedo — isso quebra a consistência PBR e duplica o cálculo de iluminação.

## A convenção ORM do glTF

O glTF 2.0 empacota três mapas em uma única textura ORM: canal **R = oclusão** (ambient occlusion), canal **G = roughness**, canal **B = metallic**. A oclusão e o metallic-roughness compartilham a mesma textura (propriedades occlusionTexture e metallicRoughnessTexture), economizando memória de textura. Quando o mapa ORM está presente, os fatores escalares metallicFactor e roughnessFactor devem ficar em 1,0 porque multiplicam o valor do mapa.

## Erros comuns

Albedo com luz assada, metallic intermediário sem justificativa, roughness chapado, oclusão no canal errado do ORM e valores acima de 1,0 para emissivos sem strength são os erros mais frequentes em assets indie. No ZFORGE, o validador alerta para metallic e roughness fora de [0,1] e o baker gera ORM já na convenção correta — o mesmo PNG carrega AO, roughness e metallic.

## Regra prática do F0

Se está na dúvida entre dielétrico e metal: dielétrico reflete ~4% incolor na incidência rasante; metal reflete 60–100% colorido. Vidro, água e cristais são exceções com transmissão (extensões KHR — roadmap W3 do ZFORGE).
