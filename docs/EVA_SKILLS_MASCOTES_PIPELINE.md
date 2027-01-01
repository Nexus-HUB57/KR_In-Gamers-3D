# EVA — Skills de Pipeline de Assets: Mascotes de Guilda

> Origem: Lucas, 2027-01-01 19:04 BRT — "são estes parâmetros e Skills
> que EVA precisa ter ... apresentar", sobre a arquitetura técnica de
> substituição dos placeholders procedurais (`?mascots=1`, Fatia 1
> reprovada visual por Lucas: "muito longe do esperado ... muito
> Roblox", PR #777 do jogo fechada sem merge) por assets 3D reais.
>
> Este documento é **currículo e contrato de skills**, não prova de
> capacidade. EVA só "tem" uma skill depois de apresentá-la em artefato
> checável, um por vez, com receipt e veredito (ver
> `docs/EVA_TREINAMENTO.md`). Título sem artefato é proibido.
>
> Filosofia (Lucas, 2027-01-01): engenharia reversa de processo
> liberada e incentivada, implementação sempre nossa, sem Ctrl+C /
> Ctrl+V, otimizar e melhorar. Referência oficial é régua, não textura
> copiada.

---

## 1. Skill-mãe: separação arte × código

O erro da Fatia 1 foi misturar geometria procedural no código de
renderização. A skill fundamental que EVA precisa apresentar:

- **Camada de arte (assets externos):** malha esculpida/gerada e
  refinada, exportada em `.glb` (glTF 2.0) com compressão
  Draco/Meshopt para a web. FBX só quando e se a gate UE5 abrir
  (UE5.8 só após identidade web provada no G100 — decisão de Lucas,
  #762/#763 fechadas sem merge em 2027-01-01; nenhum FBX é entrega
  atual).
- **Camada de engine/loader:** o código do jogo **não constrói
  vértices**. Carrega o `.glb`, lê a tabela de evolução SSOT
  (`Docs/Guildas_Mascotes.md` no repo do jogo — tabelas exatas de
  dano/identificação/defesa governam gameplay; rating de painel é
  apresentação), ativa peças modulares e troca materiais em runtime.
- **Placeholder procedural nunca é mascote.** Blockout só serve para
  testar lógica/colisão/flag, rotulado como blockout, e morre antes
  de qualquer prova visual. Geometria por primitivas (esferas,
  cilindros, cones) apresentada como modelo é reprovação automática.

**Prova da skill:** um `.glb` externo carregado pelo loader, sem
nenhuma geometria de mascote construída em código, com receipt.

## 2. Convenção obrigatória de nomes (contrato arte ↔ loader)

Para o loader funcionar sem ajuste manual, toda malha no `.blend` /
`.glb` segue:

| Papel | Nomes |
|---|---|
| Corpo base N1 | `base_gorilla`, `base_shepherd`, `base_eagle` |
| Material swap (natural → prata N9 → ouro puro N10) | `teeth_gorilla`, `teeth_shepherd`, `beak_eagle`, `claws_eagle` |
| Peças modulares | `attach_` + identificador exato da tabela de evolução |

Exemplos: `attach_strap_leather_guild`, `attach_chestplate_silver`,
`attach_armor_full_imperial_gold`, `attach_collar_leather_heavy`.

Regras duras:

- **Águia sem braços/mãos humanoides em nenhum nível** — só asas,
  torso blindado e duas patas com garras. Osso ou malha de braço
  humanoide na águia = reprovação automática, inclusive N9/N10.
- Um corpo base por espécie. **Nunca 10 modelos inteiros por
  mascote**: níveis são conjuntos de peças `attach_*` sobre o mesmo
  corpo/rig, ativados por nível, sincronizados painel ↔ Ring.
- Nome fora do padrão = validação falha no pipeline, não warning
  ignorável.

**Prova da skill:** relatório de validação de nomes do artefato, zero
malha fora do padrão, anexo ao receipt.

## 3. Sockets e peças por articulação

- Armadura = **peças rígidas separadas por articulação**, cada uma
  parentada ao osso dono via socket com offset/roll registrados,
  **sem skin weights na peça rígida** (peça rígida não deforma, não
  desliza, não racha na dobra).
- Correia/faixa flexível é a exceção: pesos só nos dois ossos que ela
  cruza, nunca espalhados pelo corpo.
- Ascensão N2–N10 = troca de conjunto de peças do mesmo socket
  (couro → prata → ouro), sem remodelar o animal, sem recarregar GLB
  inteiro. Peça fora do nível custa zero.
- Dente/bico/garra de ouro é **material swap**, não geometria nova.
- Peças de junta de asa presas ao osso da asa, nunca ao tronco.

**Prova da skill:** troca de nível ao vivo (ex.: N1 → N4 → N10) em
preview, peças sem deslizar/flutuar em pose extrema congelada.

## 4. Orçamento real G100 (parâmetros corrigidos)

Os parâmetros trazidos por Lucas são o ponto de partida; o orçamento
que vale é o medido no moto g(100) Low, não o de desktop:

- Escala: **1 unidade = 1 metro, Y-up**, pivô no chão.
- Texturas web: **PBR 2K** (basecolor 2K, normal 1K, ORM empacotado
  1K; alpha só onde há pena/lâmina). 4K só como master no repo —
  4K descomprimido não cabe na cena 5× no G100.
- LODs: LOD0 na faixa 15k–22k tris a provar por espécie, LOD1 ~8k,
  LOD2 ~3k, ≤8 draws por animal. Polycount acima disso só com
  medição de frametime no aparelho provando que cabe.
- Compressão Draco/Meshopt no GLB web, com decoder servido pelo
  próprio jogo (sem CDN externa em runtime).
- Colisão: cápsula por espécie (+ colisão de asa na águia); massa de
  gameplay vem da SSOT, não de física inventada no asset.

**Prova da skill:** manifest do GLB com tris por LOD, draws, tamanhos
de textura, bytes e SHA-256; FPS/frametime medidos, nunca estimados.

## 5. Rig e animações obrigatórias

Rig próprio por espécie, skin weights só no corpo:

- **Pastor:** quadrúpede, trote com fases diagonais, galope na
  investida, foot lock (pata em apoio ancorada, sem patinar),
  root speed casada com a passada.
- **Gorila:** knuckle-walking com punhos plantados; bípede só no
  taunt e na Pancada Terrestre, transição como clipe próprio.
- **Águia:** juntas de asa (ombro/cotovelo/pulso) para mergulho e
  freio; contato é garra no pouso/rasante; Garra de ferro com socket
  de agarre e frame de contato nomeado.

Clipes mínimos por espécie (um por vez, evento de contato nomeado):
idle, walk, run, attack (bite/lunge, ground slam, dive), damage,
death; especiais: howl/uivo (Pastor), screech (Águia), taunt
(Gorila). Nome de clipe fora do contrato = validação falha.

**Prova da skill:** sequência inteira assistida em tamanho de
telefone — ciclo de marcha, curva, parada, ataque, retorno. Still
bonito não prova movimento.

## 6. Pipeline Blender corrigido (nossa implementação)

Blender headless é ferramenta de **limpeza, retopologia, UV, bake,
rig e export** — escultura por script é procedural de novo e está
proibida como arte. O pipeline nosso (`tools/blender/`, a registrar
com testes) deve, sobre a malha refinada:

1. Validar nomes (§2), escala 1u=1m, Y-up, pivô no chão — falha dura.
2. Exportar LOD0 **antes** de qualquer decimate; decimate só em cópia
   para LOD1/LOD2, nunca destrutivo sobre o master.
3. Exportar GLB Draco + relatório de auditoria JSON (malhas, tris,
   warnings zerados, hashes).
4. FBX/UE5 fora do escopo até a gate UE5 abrir.

Script externo não entra cego no repo: lê-se, corrige-se, testa-se
sintaxe/validação sem Blender, e só então vira ferramenta nossa.

## 7. Validação visual em tamanho de telefone

Antes de qualquer PR de jogo:

- Previews frente/lateral/3-4 **ao lado da referência oficial** do
  nível, em tamanho de telefone, retrato e paisagem.
- Critérios kill: espécie irreconhecível, patas fundidas/flutuantes,
  cabeça de brinquedo, silhueta blocky/Roblox, presas/armadura no
  N1, águia com braço humanoide.
- Veredito de Lucas fecha cada gate. Desktop não prova telefone;
  merge ≠ deploy ≠ BUILD ≠ veredito no G100.

## 8. Receipt e hash (toda skill se apresenta com prova)

Cada apresentação de skill gera receipt versionado em
`docs/eva-treinamento/receipts/` com: artefato + SHA-256 + bytes,
referência usada (path/hash), métricas medidas (tris/LOD, draws,
texturas, bones, clipes), testes executados (0 = FAIL), previews,
veredito e próximo passo. Sem receipt, a skill não foi apresentada.

## 9. Currículo: um artefato por vez, Pastor primeiro

Ordem obrigatória, sem pular gate:

1. **Gate de Leitura** deste documento (hash + 10 perguntas-golden
   ≥9/10 + ingestão registrada) — sincronizar é merge + leitura
   provada + receipt, nessa ordem.
2. **Pastor N1 silhueta/proporção** contra
   `Docs/referencias/mascotes/pastor-alemao/nivel-01.jpg` (repo do
   jogo): previews telefone, veredito de Lucas antes de UV/PBR.
3. UV/PBR mapa a mapa → rig + trote com foot lock → peças N2–N4
   socketadas com troca de nível → orçamento/FPS G100.
4. Só então PR de jogo atrás de flag, CI verde no head exato, merge
   de Lucas, BUILD novo confirmado, veredito no aparelho.
5. Repetir o método (não o skeleton) em Gorila e Águia; níveis como
   peças sobre o mesmo corpo/rig.

Stall se declara: ack 30 min, checkpoint 2 h com artefato ou bloqueio
nomeado, escalação registrada. Silêncio nunca é progresso.

## 10. O que este documento não promete

Não promete EVA PhD, mascote no ar, data nem realismo oficial.
Promete contrato claro, gates pequenos e prova checável. A skill só
existe quando o artefato passar no veredito de Lucas.
