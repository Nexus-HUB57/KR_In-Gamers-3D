# Extensões KHR de Materiais no glTF 2.0

## As extensões oficiais da família KHR_materials

O registro Khronos 2.0 lista as extensões de material oficiais: anisotropy, clearcoat, diffuse, dispersion, emissive, ior, iridescence, retroreflection, sheen, specular, transmission, unlit, variants e volume. São propriedades físicas que o núcleo metallic-roughness não cobre, cada uma com seus fatores próprios declarados dentro do objeto material. Uma extensão só entra no export se a superfície realmente a usa — declarar extensão sem uso é ruído de interoperabilidade e alerta de validador.

## IOR e F0 por material

KHR_materials_ior define o índice de refração com default 1,5 — que dá F0 dielétrico de 0,04 (4%), o número que fundamenta a regra prática do doc PBR. Referência física: ar 1,0; água 1,33; olhos 1,38; vidro comum 1,52; safira 1,76. Para vidro e líquidos, o ior trabalha junto com transmission e volume (atenuação por cor e distância); inventar ior fora da faixa plausível do material é erro que o validador da Forge deve recusar antes do cook.

## ORM é convenção, não extensão

Ponto crítico para o validador da Forge: o empacotamento R=AO, G=Roughness, B=Metallic é convenção de ferramentas (Substance, exporters) — NÃO existe extensão ORM no registro Khronos. O contrato continua sendo próprio do projeto (regras 06/07): textura única Non-Color, metallicFactor e roughnessFactor em 1,0 quando o mapa está presente, porque os fatores escalam a textura canal a canal. Documentar isso como contrato da Forge evita que um consumidor externo espere um padrão que não existe no ecossistema glTF.

## Camadas e superfícies complexas

clearcoat cobre verniz e laca com sua própria clearcoatRoughness; sheen dá o rim suave de tecido e veludo; transmission com volume resolve vidro, gelo e líquidos com absorção real; iridescence cobre bolhas, óleo e quitinas de inseto; dispersion separa cores na refração (prisma); anisotropy desenha metal escovado com destelas direcionais; specular ajusta o F0 de dielétricos fora do padrão; unlit e variants cobrem visualização e permutas de material. Cada uma adiciona fatores escalares ou texturas — nunca canais do ORM.

## Regras de compatibilidade e export

Extensões adicionam propriedades sem quebrar o núcleo: motores que não as conhecem ignoram e degradam com elegância — vidro vira sólido opaco, verniz vira roughness chapada. No export, declarar em extensionsUsed tudo que foi escrito e em extensionsRequired apenas o indispensável para renderizar; para props da Forge, required mínimo é zero. O glTF-Validator oficial do Khronos checa o registro completo — integrá-lo como ferramenta de QA do pipeline em vez de reimplementar a checagem letra por letra.
