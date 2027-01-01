# Gorila das Costas Brancas N1 — versão oficial (base)

Registro oficial em 2027-01-01, no mesmo padrão do Pastor Alemão N1
(PR #403, aprovado oficialmente por Lucas): Lucas orquestrou a geração do
Gorila e da Águia N1 e os dois entram como **base oficial** dos mascotes de
guilda, com validação técnica registrada sem apagar ressalvas.

Veredito de validação: **PASS de silhueta/candidato hero estático; PARCIAL
como asset integrável.** Os itens parciais viram backlog de refino do
pipeline, não veto. Integração ao jogo segue **gated**: só após refino de
orçamento/rig, prova no G100 e novo veredito de Lucas. Nada ligado à sim/UI.

## Arquivo oficial

- `SM_Mascote_GorilaCostasBrancas_N1_Oficial.glb` — cópia byte a byte do
  original entregue por Lucas, `Gorila_Costas_Brancas_N1_32_kjy9.glb`
  (sem re-encode, sem renomear conteúdo).
- SHA-256: `b7b345bfc3cb197283aef296e5714a514e65848d7802fdf443011bcd92decfbd`
- Bytes: 5.506.956 · glTF 2.0 binário válido (magic `glTF`)
- Generator declarado no arquivo: `https://tripo3d.ai` (mesh/node/material
  `tripo_*`, registrado literal)

## Proveniência e gate de licença

Origem declarada por Lucas: orquestração Gemini Google AI Pro (mesmo roteiro
do Pastor N1). O metadado do arquivo declara Tripo3D — divergência registrada
literal, sem inflar nem apagar. **Gate:** confirmar plano/licença da rota
Tripo antes de qualquer uso público/comercial (Tripo gratuito foi auditado
como público/não comercial; não assumir licença comercial). Esse gate **não
bloqueia o refino interno** (normalização, otimização, rig, provas) — bloqueia
publicar/comercializar o asset até a licença estar provada.

## Medição técnica (2027-01-01)

| Item | Medido |
|---|---|
| Triângulos | 4.905 (abaixo do teto LOD0 gorila 15–22k; já dentro do LOD1 ~8k) |
| Vértices | 3.452 |
| Meshes / materiais / draws | 1 / 1 / 1 estimado |
| Texturas embutidas | baseColor 2048² JPEG (1,19 MB), ORM 2048² JPEG (0,69 MB), normal 2048² PNG (3,45 MB) |
| UV | presente |
| Rig / skins / clipes | 0 / 0 / 0 |
| Bounding box | 0,912 × 1,400 × 1,197 m — altura knuckle 1,40 m conforme solicitado |
| Pivô | Ymin = 0 (membros no chão), cabeça em −Z; matriz de nó com rotação/escala 1,4027 a normalizar |
| Topologia soldada | 2.455 vértices, 3 componentes, 2 arestas de fronteira, 8 não-manifold, 0 degenerados — malha quase fechada |
| Silhueta | Gorila das Costas Brancas adulto reconhecível em frente/lado/3-4/costas: knuckle-walking quadrúpede, braços longos nos nós, costas prateadas amplas, crista sagital, peito largo, sem armadura/presas expostas — N1 limpo |

Previews em `prova/` (retrato, paisagem, frente, costas). Render de bancada;
o acabamento final se julga no viewer/G100 após refino.

Ressalvas registradas: prateado mais extenso/claro que a referência (risco de
ler "cinza" sob luz forte); mãos frontais com dedos mais planos que nós
fechados em close; textura borra em close; sem dentes/garras separados para
material swap futuro; barriga/peito frontais escuros.

## Backlog de refino (não é veto — é o próximo trabalho)

1. **Normalização:** aplicar transform do nó (rotação/escala 1,4027), nomes
   `base_gorilla`/`teeth_gorilla`/`attach_*` conforme convenção.
2. **Topologia:** limpeza localizada (2 fronteira/8 não-manifold) antes de
   skinning, sem perder a silhueta.
3. **Orçamento web:** 5,51 MB e 3 mapas 2048² (≈50 MB VRAM sem mips) →
   baseColor 2K + normal 1K + ORM 1K e compressão de textura provada antes
   do BUILD.
4. **Rig quadrúpede knuckle-walking:** skeleton + skinning, sockets por
   articulação; clipes knuckle-walk/taunt/Pancada com foot lock, um por vez.
5. **LOD:** LOD0 já nasce leve (4.905); derivar LOD2 ~3k se necessário.
6. **Prova G100:** frametime Low, retrato/paisagem, veredito de Lucas sobre
   BUILD confirmado — só então PR de jogo atrás de flag.

## O que esta PR não faz

Não integra ao jogo, não substitui placeholder, não promete mascote no ar.
Registra a base oficial com hash, receipt e provas, para o refino partir
dela — end to end, sem retrabalho de identidade.
