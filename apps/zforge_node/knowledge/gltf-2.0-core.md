# glTF 2.0: o núcleo que importa

## Por que glTF e não FBX

glTF 2.0 (GL Transmission Format, Khronos) é o "JPEG da 3D": formato aberto, binário (GLB) ou JSON+buffers, com especificação enxuta e validadores oficiais. Unity 2022+, Unreal Engine 5 (importer oficial), Godot 4 (editor nativo), three.js (GLTFLoader), Sketchfab, Windows 3D Viewer e dezenas de ferramentas leem glTF sem plugins. FBX é proprietário e ambíguo; OBJ não carrega materiais PBR nem animação; USD é pesado para assets simples. glTF é o único formato que cruza todos os motores citados — por isso o ZFORGE o adota como único formato de saída principal.

## Anatomia de um GLB

Cabeçalho de 12 bytes: magic 0x46546C67 ("glTF"), versão 2, comprimento total. Seguem chunks alinhados em 4 bytes: JSON (type 0x4E4F534A) e BIN (type 0x004E4942, padding com zeros). O JSON declara buffers, bufferViews (fatias do BIN com target ARRAY_BUFFER=34962 ou ELEMENT_ARRAY_BUFFER=34963), accessors (interpretação tipada), meshes/primitives, materials, nodes (TRS), scenes e animations.

## Regras que quebram validação

- Accessors de POSITION exigem min e max (obrigatório).
- COMPONENT_TYPES: 5121 (ubyte), 5123 (ushort), 5125 (uint), 5126 (float). Índices usam o menor tipo que contém o maior índice.
- Winding CCW é face frontal (convenção destro).
- Rotações de nó e de animação são quaternions unitários [x, y, z, w] — euler não existe em glTF.
- Imagens embutidas: bufferView sem target, mimeType image/png, e o canal G do metallicRoughnessTexture é ROUGHNESS (não invertido: B = metallic).

## Animação

Uma animação tem samplers (input = accessores de tempo SCALAR, output = accessores VEC4 de rotação) e channels (target = node + path 'rotation'). Interpolação LINEAR em quaternions exige normalização no runtime. Animações cíclicas: garanta que o primeiro e o último keyframe tenham valores iguais para loop perfeito — ou use o modo "pulse" do ZART, que é periódico por construção (k³ fecha o ciclo em freqHz exato).

## Boas práticas de exportação

Uma malha por primitive, material por primitive, nós pivô sem mesh para articulações, hierarquia com pais antes de filhos, e seeds determinísticas no pipeline de geração — o mesmo spec compilado deve produzir bytes idênticos, o que permite diff de assets em CI e cache por hash.
