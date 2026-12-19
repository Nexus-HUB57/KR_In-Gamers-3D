# Articulação e Rigging: pivôs, hinges e easing

## Pivô antes de geometria

Articulação é 80% posicionamento de pivô, 20% keyframe. A regra: o pivô é a dobradiça física (o eixo do hinge), não o centro da peça. Um maxilar pivota atrás, na articulação com o crânio; uma folha pivota na base do caule. No ZFORGE, cada part tem transform local e parent — o pivô é uma part com shape "pivot" e os filhos herdam a rotação. Esta é exatamente a arquitetura do snaptrap do Khaaos_Run: hingeA e hingeB são grupos pivô, e as mandíbulas são filhas.

## Hinge de 1 eixo vs ball de 3 eixos

Hinge (1 DOF): rotação em um eixo, ângulo com limites (rest ± amp). É o caso de 90% das plantas, portas, mandíbulas e alavancas de jogo. Ball (3 DOF) só quando a física pede (correntes, painéis flutuantes). O AssetSpec v1 anima eixos individuais com euler por canal — para hinge multi-eixo, use dois canais no mesmo alvo com eixos diferentes.

## Easing: por que k³ soa orgânico

Movimento linear parece robótico. A captura da planta carnívora do T08 usa: k = 0.5 + sin(t·ω + φ)·0.5; e = k³; ângulo = rest·(1−e). O cubo concentra a aceleração no meio do movimento: fechamento lento, MORDIDA rápida, reabertura lenta — biologicamente plausível e dramático. O ZART reproduz este easing no modo "pulse" (rest − amp·(0.5 + 0.5·sin(2π·freqHz·t + phase))³). freqHz 0,3024 Hz equivale ao sin(t·1.9) do animator original. Vida em freqHz, não em radianos/s.

## Rotação contínua (loop)

Ventiladores, cataventos e hologramas: modo "loop" — ângulo = rest + amp·(t/duração)·2π. Para o primeiro e o último keyframe coincidirem (loop perfeito), durN segundos com amp = número inteiro de voltas.

## Amostragem de keyframes

48 amostras por clip cobrem freqHz até ~4 Hz sem "stepping" visível; acima disso, suba a amostragem. Interpolação LINEAR em quaternion precisa normalizar por keyframe — o compilador ZFORGE normaliza cada quat na geração e o runtime do glTF assume unitários.

## Skinning (roadmap W3)

Deformação suave de malha (personagens) exige skinning: bones com matrizes inversas de bind e pesos por vértice (auto-pesos por proximidade). O AssetSpec v2 do ZFORGE trará joints hierárquicos com peso por distância; por enquanto, articulação rígida por pivô cobre props, plantas, armadilhas e mecanismos — o grosso do dressing de mundo.
