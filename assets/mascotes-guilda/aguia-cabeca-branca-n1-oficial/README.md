# Águia de Cabeça Branca N1 — versão oficial (base)

Registro oficial em 2027-01-01, no mesmo padrão do Pastor Alemão N1
(PR #403, aprovado oficialmente por Lucas): Lucas orquestrou a geração da
Águia e do Gorila N1 e os dois entram como **base oficial** dos mascotes de
guilda, com validação técnica registrada sem apagar ressalvas. Nome oficial
da espécie confirmado por Lucas em 2027-01-01: **Águia de Cabeça Branca**.

Veredito de validação: **PASS de silhueta/candidato hero estático; PARCIAL
como asset integrável.** Os itens parciais viram backlog de refino do
pipeline, não veto. Integração ao jogo segue **gated**: só após refino de
orçamento/rig, prova no G100 e novo veredito de Lucas. Nada ligado à sim/UI.

## Arquivo oficial

- `SM_Mascote_AguiaCabecaBranca_N1_Oficial.glb` — cópia byte a byte do
  original entregue por Lucas, `Aguia_Cabeca_Branca_Nivel1_33_729k.glb`
  (sem re-encode, sem renomear conteúdo).
- SHA-256: `06482aecfb34e53757dae238bacaf5194ebff04e22e0f9047164a0654f72aa46`
- Bytes: 5.271.860 · glTF 2.0 binário válido (magic `glTF`)
- Generator declarado no arquivo:
  `Manus GLB normalize (2m wingspan, origin at talons)`; material
  `tripo_material_10828d66-5f97-4316-8472-8b80d7466790` (registrado literal)

## Proveniência e gate de licença

Malha de origem Tripo, normalizada (envergadura 2 m, origem nas garras) por
ferramenta Manus — registrado literal, sem inflar nem apagar; não prova
Gemini nativo, mesmo padrão do Pastor/Gorila. **Gate:** confirmar
origem/plano/licença da rota Tripo/Manus antes de qualquer uso
público/comercial (Tripo gratuito foi auditado como público/não comercial;
não assumir licença comercial). Esse gate **não bloqueia o refino interno**
(separação de peças, otimização, rig, provas) — bloqueia
publicar/comercializar o asset até a licença estar provada.

## Medição técnica (2027-01-01)

| Item | Medido |
|---|---|
| Triângulos | 5.096 (abaixo do teto LOD0 águia 10–16k; dentro do LOD1 ~8k) |
| Vértices | 3.894 |
| Meshes / materiais / draws | 1 / 1 / 1 estimado |
| Texturas embutidas | baseColor + ORM + normal, 3× 2048² (normal PNG 3,57 MB) |
| UV | presente (0–1), normais presentes |
| Rig / skins / clipes | 0 / 0 / 0 |
| Bounding box | 2,000 × 1,037 × 0,779 m — envergadura exatamente 2,0 m, altura 1,04 m |
| Pivô | Ymin = 0 (origem no chão, nas garras), cabeça em −Z (forward glTF) |
| Topologia soldada | 1 componente (2.538 vértices únicos), 17 arestas de fronteira, 12 não-manifold, 0 degenerados — quase limpa |
| Silhueta | Águia de Cabeça Branca adulta reconhecível em frente/lado/3-4/costas: cabeça e cauda brancas, corpo/asas marrom-escuros com primárias separadas, bico amarelo curvo, duas patas amarelas com garras separadas/apoiadas, pose pousada de asas abertas fiel à referência N1. **Sem braços, mãos ou membros humanoides.** Sem armadura/acessórios — N1 correto |

Previews em `prova/` (retrato, paisagem, frente, costas). Render de bancada;
o acabamento final se julga no viewer/G100 após refino.

Ressalvas registradas: cabeça um pouco pequena/estreita de frente vs
referência; bico curto em close; primárias em geometria sólida (sem alpha
feathers — bom p/ orçamento); bico/garras fundidos na mesh única (material
swap N9 prata/N10 ouro exige separar peças); textura borra em close; olho
pouco legível de frente.

## Backlog de refino (não é veto — é o próximo trabalho)

1. **Peças/nomes:** separar `base_eagle`/`beak_eagle`/`claws_eagle` e sockets
   `attach_*` (garra), para material swap por nível.
2. **Topologia:** limpeza leve (17 fronteira/12 não-manifold) antes de
   skinning, sem perder a silhueta.
3. **Orçamento web:** 5,27 MB e 3 mapas 2048² (≈50 MB VRAM sem mips) →
   baseColor 2K + normal 1K + ORM 1K e compressão de textura provada antes
   do BUILD.
4. **Rig de asa:** ombro/cotovelo/pulso/primárias por segmento; clipes
   voo/rasante, um por vez.
5. **LOD:** LOD0 já nasce leve (5.096); derivar LOD2 ~3k se necessário.
6. **Prova G100:** frametime Low, retrato/paisagem, veredito de Lucas sobre
   BUILD confirmado — só então PR de jogo atrás de flag.

## O que esta PR não faz

Não integra ao jogo, não substitui placeholder, não promete mascote no ar.
Registra a base oficial com hash, receipt e provas, para o refino partir
dela — end to end, sem retrabalho de identidade.
