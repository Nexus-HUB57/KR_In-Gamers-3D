# Ruído Procedural e FBM

## Ruído de valor

O ruído de valor é a primitiva mais barata do proceduralismo: em cada ponto do lattice inteiro atribuímos um pseudo-aleatório determinístico via hash de coordenadas (x, y, z, seed), e interpolamos suavemente entre os cantos. A interpolação de Hermite (smoothstep, t²(3−2t)) garante derivada contínua nas bordas da célula, evitando facetas visíveis. O ZFORGE usa hash inteiro de 32 bits (multiplicações XOR-shift) — o mesmo input devolve sempre o mesmo output, em qualquer máquina, sem dependência de bibliotecas.

## FBM: fractal brownian motion

Um único passe de ruído tem frequência fixa e parece plástico. O FBM soma N oitavas: a primeira define a forma grossa (macroatrito), as seguintes adicionam detalhe progressivamente. Parâmetros: **lacunaridade** (crescimento de frequência por oitava, tipicamente 2,0), **ganho** (decaimento de amplitude, tipicamente 0,5) e **semente**. A normalização pela soma das amplitudes mantém o resultado em [0,1]. Para rochas e cascas, 4–5 oitavas bastam; para terreno com detalhe fino, 6–8.

## Deslocamento de superfície (displace)

Aplicar FBM ao longo da normal do vértice (modo "normal") gera relevos que respeitam a forma base: pedras com fraturas, troncos com casca, monólitos com erosão. O modo "xyz" desloca cada eixo com campos independentes — útil para deformação orgânica e nuvens de pontos. A sequência importa: subdivida a malha ANTES do displace (midpoints duplicam a densidade por nível), senão o ruído de alta frequência não tem vértices suficientes para ser representado.

## Texturas tileáveis

Para texturas, o ruído precisa repetir sem costura: o lattice faz wrap no período (x mod p). Cada oitava do FBM escala o período junto com a frequência, preservando o tiling em todas as camadas. Texturas de 256 px com período 4 e 4 oitavas cobrem a maioria dos props de jogo; a variação por instância (offset aleatório de UV) disfarça repetição em campo aberto.

## Normais a partir de altura (Sobel)

Um heightfield FBM vira normal map pelo gradiente: convolução de Sobel nas direções x e y, empacotada em RGB (0,5 + gradiente·strength/2, canal B = superfície). Normais fortes demais causam aliasing em ângulos rasantes; strength 1,5–3,0 é o intervalo útil para pedra e metal escovado. O baker do ZFORGE calcula o par albedo/normal a partir do MESMO campo de altura — coerência de microdetalhe entre os canais, o segredo dos materiais que parecem reais.
