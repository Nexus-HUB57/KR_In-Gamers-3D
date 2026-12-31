# Adan/Eva — ponte de avatar e locomoção `v1`

## Escopo

Este documento define a fronteira entre `KR_In-Gamers-3D` e `Khaaos_Run` para os avatares canônicos **Adan** e **Eva**. O repositório 3D fornece contrato, procedência, otimização e preparação de assets; o runtime UE5.8 fornece importação, retarget, Animation Blueprint, locomoção e aceite visual.

A primeira sincronização é deliberadamente **contract-only**. A auditoria da `main` não encontrou meshes, rigs ou clipes Adan/Eva versionados. Portanto, `source_asset` e `source_sha256` permanecem `null`, e `release_ready` permanece `false`. Isso evita confundir o agente catalogador Eva com um avatar visual.

## Identidade e colisão de nomes

- `KR_AVATAR_ADAN` é um slot de avatar jogável humano.
- `KR_AVATAR_EVA` é um slot de avatar jogável humano, ainda sem fonte visual entregue.
- `Agente Eva` é uma entidade de catalogação/nomeação determinística. Ela pode registrar procedência e fingerprint, mas não prova a existência de uma mesh, um rig ou uma animação.
- Nenhum hash, licença ou screenshot é inventado para fechar um gate.

## Contrato de importação

A fonte futura deve fornecer uma mesh esquelética compatível com:

- Unreal Engine 5.8;
- unidades em centímetros;
- eixo frontal `+X` e chão em `Z`;
- `SK_Manny` como esqueleto canônico ou pacote de retarget explícito;
- pose de bind única em T-pose;
- escala uniforme aplicada na malha;
- origem no centro dos pés;
- pesos de skin limitados a 8 influências;
- cadeias `root`, `pelvis`, `spine`, `head`, braços, pernas e dedos quando disponíveis;
- sockets de arma estáveis.

O payload deve ser acompanhado por `source_path`, `source_sha256`, licença e decisão de identidade. Sem esses campos o intake deve permanecer bloqueado.

## Movimento humanizado

Adan e Eva não ganham uma política paralela em Blueprint. Ambos consomem `KhaaosLocomotionCore`, que já contém o núcleo matemático determinístico para:

- suavização de velocidade e direção;
- inclinação por aceleração e frenagem;
- fase de passada e eventos de pisada;
- recuperação elástica de aterrissagem;
- turn-in-place com histerese;
- respiração e ruído orgânico determinístico;
- head look limitado e suavizado;
- foot IK com mola;
- distance matching de parada;
- pose aérea;
- smoothing de proxies de rede.

O conjunto mínimo de clipes é `idle`, `walk`, `run`, `sprint`, `crouch`, `slide`, `jump`, `land`, `turn_in_place`, `ads`, `reload` e `hit_react`. Os testes de rejeição devem bloquear foot sliding acima de 2 cm, drift de root, escala não uniforme, cadeia ausente e desalinhamento de socket de arma acima de 0,5 cm.

## Orçamento visual e runtime

O perfil de gameplay usa LODs de 20.000 / 11.000 / 6.000 / 2.500 triângulos, no máximo quatro slots de material no LOD0, streaming de textura e compressão KTX2/meshopt. O perfil hero de realismo continua separado: ele só pode ser aceito com as métricas UE5.8 licenciadas de GPU, VRAM, draw calls, shader hitches, LOD pop e deformação.

A ponte não declara que um avatar é “nível Free Fire” apenas por existir um JSON. A aprovação visual requer screenshots e métricas reais em runner UE5.8.

## Gates de promoção

1. **Fonte**: mesh/rig/clipes presentes no caminho declarado.
2. **Proveniência**: SHA-256 refeito e licença revisada.
3. **Estrutura**: GLB/FBX legível, atributos, UV, materiais, skinning e escala válidos.
4. **Retarget**: `SK_Manny`/IK chains, mãos, pés e sockets sem drift ou clipping.
5. **Compilação**: UHT/UBT e importação UE5.8 sem erros.
6. **Locomoção**: Automation Tests do núcleo e captura dos estados mínimos.
7. **Visual**: aceite de silhueta, pele, olhos, cabelo, boca, materiais e LOD.
8. **Performance**: 60 FPS alvo no perfil Medium e todos os limites do manifesto.
9. **Release**: somente quando todos os gates anteriores estiverem verdadeiros.

Até lá, o estado canônico é `contract_only_source_pending`.
