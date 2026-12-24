# Zu Arukheea — entrada live-action (roteiro e especificação)

> **Estado honesto (2026-12-24): NÃO existe vídeo.** Este documento é o
> roteiro + a especificação de produção e aceite da entrada live-action
> de Arukheea, e o manifesto
> [`data/zu-arukheea-live-action.json`](../data/zu-arukheea-live-action.json)
> declara `status: "spec_only"` e `video_present: false`. Nenhum arquivo
> de vídeo foi filmado, gerado, editado ou integrado. Quem afirmar o
> contrário sem arquivo + hash provados está alucinando — proibido pelo
> decreto de Lucas de 2026-12-19.

## Veredito que originou esta frente

Lucas, 2026-12-24 19:50 BRT: corrigir end-to-end e validar — o
helicóptero era falso/brinquedo (frente Apache, receita
`forge_apache`), e no Zu de Arukheea **os caminhões flutuam sobre o
mar**. A entrada tem que ser live-action no padrão dele.

## Cânone travado (não renegociar sem decisão nova de Lucas)

- Transporte de Arukheea é **comboio** (caminhões), não trem, não portal.
- Entrada padrão live-action **uma vez por mundo**, com história: o
  evento do Zu acontece, os Zheers desembarcam; **o jogador nunca é o
  protagonista** da cena; Zheers genéricos; morreu = Game Over.
- O evento do Zu **varia a cada ring** (acidente, incêndio, bomba etc.)
  e o evento do transporte também varia — nunca o mesmo filme repetido
  como se fosse o ring atual. O vídeo de entrada é a abertura do mundo;
  a variação do ring é gameplay, não o vídeo.
- Inglês é o idioma oficial das vozes ("A Voz do Caos"): Marechal grave
  na abertura, sem dublagem amadora.
- A frente do mundo (mar, palmeiras, navios, tsunami, ossadas, geometria
  da via) é do Ben2. Esta especificação define o **aceite** do comboio
  e do vídeo; não toca na geometria do mundo.

## Correção do "caminhão flutuando": aceite de contato com o solo

O comboio de Arukheea roda sobre via sólida (calçada/dique/ponte de
acesso à prisão — geometria do Ben2). Independente da rota de produção
do vídeo, qualquer quadro do comboio, em vídeo ou em gameplay, só passa
se:

1. **Contato**: cada pneu toca a via; vão livre sob o pneu em repouso
   ≤ 2 cm medido no quadro (nada de hover).
2. **Peso**: suspensão assentada sob carga, leve balanço ao frear —
   caminhão de guerra não flutua nem desliza como hovercraft.
3. **Sombra de contato**: sombra escura sob chassi e pneus, coerente
   com o sol do mundo; sem sombra, o olho lê "flutuando" mesmo com
   contato geométrico.
4. **Mar no lugar dele**: água só além da borda da via, com spray/onda
   batendo na estrutura — nunca sob os pneus.
5. **Câmera honesta**: nenhum enquadramento revela vão entre pneu e via
   nem atravessa a estrutura da via.

## Roteiro — abertura de Arukheea (≈50 s, uma vez por mundo)

| # | Tempo | Plano | Ação | Áudio |
|---|---|---|---|---|
| 1 | 0–6 s | Aéreo amplo, amanhecer nublado | Mar aberto, via de acesso e comboio de caminhões de guerra avançando em coluna; prisão de Arukheea ao fundo (sem painéis solares/horta — errata visual) | Vento, mar, motores distantes; Marechal (EN, grave): *"Arukheea. The prison island. Nobody leaves by choice."* |
| 2 | 6–14 s | Travelling lateral baixo, altura do pneu | Pneus em contato com a via molhada, spray na borda, suspensão trabalhando; Zheers genéricos na caçamba, equipamento realista | Motor diesel, rádio chiando, ordens curtas em inglês |
| 3 | 14–22 s | Interior da caçamba, câmera na mão | Zheers conferindo arma/mochila, tensão; ninguém olha para a câmera (jogador não é protagonista) | Respiração, metal, Marechal: *"You came here as cargo. You leave as a name — or you don't leave."* |
| 4 | 22–32 s | Plano-sequência externo | O evento do Zu da abertura acontece à frente da coluna (explosão/incêndio no portão — a variante do ring é gameplay); comboio freia, poeira e fumaça | Impacto, alarme da prisão, gritos de ordem |
| 5 | 32–44 s | Câmera baixa atrás do último caminhão | Portões traseiros abrem, Zheers desembarcam correndo para a zona de largada; Apaches de guerra cruzam alto ao fundo | Botas, equipamento, rotor distante |
| 6 | 44–50 s | Fade para o primeiro quadro jogável | Último Zheer some na fumaça; corte seco para o spawn (sem resíduo de comboio na cena) | Marechal: *"RUN... or stay behind. GAME OVER."* — só com áudio real gravado; sem áudio, a fala não entra |

## Rotas de produção (decisão de Lucas, nenhuma executada)

- **A — Filmado**: atores/figurino/locação ou chroma; exige consentimento
  e direitos de imagem, direção, edição e mixagem. É o live-action pleno.
- **B — Vídeo gerado**: ferramenta de vídeo com manifesto de prompt/seed/
  modelo e revisão humana quadro a quadro contra o aceite acima; rotular
  como gerado no manifesto, nunca como filmado.
- **C — Cinemático in-engine**: render do próprio jogo. **Não é
  live-action** e deve ser nomeado como cinemático se for o caminho.

## Entregáveis e contrato de integração (quando houver vídeo)

- Master `zu_arukheea_intro.mp4` (H.264, 1080p) + encode mobile
  (720p, ≤ 12 MB) + poster JPG do quadro 1 + legendas EN/PT (WebVTT).
- Áudio mixado a −14 LUFS, voz do Marechal em inglês oficial.
- Manifesto atualizado com `video_present: true`, SHA-256 de cada
  arquivo, rota de produção (A/B/C) e direitos/consentimentos.
- Integração é frente do Khaaos_Run (outro repo): preload antes do
  spawn, tocar uma vez por mundo, pular com toque após a primeira vez,
  fallback honesto (poster + texto) enquanto o vídeo não existir —
  nunca um player vazio fingindo conteúdo.
- Aceite final: reteste no moto g(100) de Lucas, olho e dedo dele.

## O que falta (nomeado, sem maquiagem)

1. Decisão de Lucas da rota A/B/C e, se B, da ferramenta.
2. O vídeo em si: filmagem ou geração, edição, color, mixagem.
3. Áudio real do Marechal para as falas do roteiro (hoje: texto apenas).
4. Direitos/consentimentos se houver pessoas reais (rota A).
5. Integração no Khaaos_Run + reteste no G100.
6. A geometria da via/comboio no mundo é do Ben2; este documento só
   define o aceite de contato que o veredito dele exige.
