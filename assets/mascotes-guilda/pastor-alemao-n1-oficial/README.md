# Pastor Alemão N1 — versão oficial e aprovada (base)

Decisão de Lucas em 2027-01-01 19:49 BRT: **"Essa é a versão oficial e aprovada"**
sobre o arquivo entregue por ele, `Pastor_Alemao_N1__1__31_ln8p.glb`, gerado via
serviço que ele já tem e confia (Gemini, plano Google AI Pro, orquestrado por ele).

Esta decisão é registrada sem apagar a validação técnica: o asset é **oficial e
aprovado como base** do Pastor Alemão N1. Os defeitos medidos abaixo viram
**backlog de refino do pipeline**, não veto à decisão. Integração ao jogo segue
**gated**: só após refino de orçamento/rig e novo veredito no G100.

## Arquivo oficial

- `SM_Mascote_PastorAlemao_N1_Oficial.glb` — cópia byte a byte do original de Lucas
  (sem re-encode, sem renomear conteúdo).
- SHA-256: `3162bdaa4bcc869d175fd9eff2f5b28cd167988ef3a1d8e8e0289fdf2fcfc64c`
- Bytes: 5.507.256 · glTF 2.0 binário válido (magic `glTF`)
- Generator declarado no arquivo: `https://tripo3d.ai` (registrado literal;
  proveniência declarada por Lucas: Gemini Google AI Pro orquestrado por ele)

## Medição técnica (2027-01-01)

| Item | Medido |
|---|---|
| Triângulos | 4.955 (dentro do teto LOD0 G100 ≤22k) |
| Vértices | 3.858 |
| Meshes / materiais / draws | 1 / 1 / 1 |
| Texturas embutidas | basecolor 2048² JPEG, ORM 2048² JPEG, normal 2048² PNG |
| UV | presente (`TEXCOORD_0`) |
| Rig / skins / clipes | 0 / 0 / 0 |
| Bounding box | x 0,998 m · y 0,752 m · z 0,287 m |
| Pivô | centrado (y_min = −0,376 m) — não está no chão |
| Topologia | 2.341 arestas de fronteira (malha aberta), 0 arestas não-manifold |
| Silhueta | Pastor Alemão adulto reconhecível ao lado da referência N1 oficial: orelhas eretas, focinho longo, manto dorsal preto, cauda peluda baixa, 4 patas separadas, sem armadura/presas |

Previews em `prova/` (lado, 3/4, frente ao lado da referência oficial,
retrato e paisagem). Render de bancada com amostragem de textura por triângulo —
o acabamento final se julga no viewer/G100 após refino, não neste preview.

Comparação com a 1ª tentativa (`pastor-alemao-n1_30_x3b3.glb`, reprovada como
hero): 43.352 → 4.955 tris, textura chapada 1024² → PBR completo 2048²
(basecolor+ORM+normal), silhueta inflada → proporção fiel à referência.

## Backlog de refino (não é veto — é o próximo trabalho)

1. **Pivô/escala:** origem no chão entre as patas, Y-up, altura na cernelha
   calibrada (bbox atual 0,752 m de altura total inclui orelhas).
2. **Topologia:** fechar malha (2.341 arestas de fronteira), retopo limpo para
   deformação, sem perder a silhueta aprovada.
3. **Orçamento web:** normal 2048² PNG (3,5 MB) e ORM 2048² estouram o padrão
   web (basecolor 2K, normal 1K, ORM 1K); arquivo de 5,5 MB precisa de
   otimização (resize/compressão/KTX2 se provado) antes do BUILD.
4. **Rig quadrupede:** skeleton + skinning, sockets `attach_*` por articulação,
   nomeação `base_shepherd` / `teeth_shepherd` conforme convenção.
5. **Clipes:** idle, trote com foot lock (sem patinar), depois derrubada/uivo
   por nível — um clipe por vez, evento de contato.
6. **LOD:** LOD1 ~8k/LOD2 ~3k a partir desta base (LOD0 já nasce leve: 4.955).
7. **Prova G100:** frametime Low sem regressão >5%, retrato/paisagem, veredito
   de Lucas sobre BUILD confirmado — só então PR de jogo atrás de flag.

## O que esta PR não faz

Não integra ao jogo, não substitui placeholder, não promete mascote no ar.
Registra a base oficial aprovada por Lucas com hash, receipt e previews,
para o refino partir dela — end to end, sem retrabalho de identidade.
