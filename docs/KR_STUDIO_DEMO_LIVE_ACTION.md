# Khaaos Run — demo Studio live-action 25 s (roteiro e especificação v4)

> **Estado honesto (2026-12-30): vídeo v4 GERADO, VALIDADO e RECONSTRUÍDO
> de forma auditável (rota B).** Master 1080p 25,000 s + mobile 720p com
> legendas PT + poster + QA com SHA-256 por arquivo. Diferente da frente
> Arukheea (`docs/ZU_ARUKHEEA_LIVE_ACTION.md`, ainda `spec_only`), esta
> frente **tem arquivo + hash** (decreto de 2026-12-19 cumprido). Rota
> **B — vídeo gerado** (cogvideox-3, image-to-video) com revisão humana
> quadro a quadro contra o aceite. **Não é filmado** (rota A) e não é
> cinemático in-engine (rota C). Nenhuma pessoa real aparece — sem
> direitos de imagem pendentes.

## Correção das quatro reprovações (v1/v2 → v4)

| Reprovação de Lucas | Correção aplicada em v4 |
|---|---|
| Personagens não-oficiais | Placas canônicas dos três agentes especiais, mapeadas do `Khaaos_Run/docs/ARCHITECTURE_WORLDS_AND_SPECIAL_AGENTS.md`: **Marechal = Henricks Hunterheads III**, **King = King Krapulla**, **Embaixadora = Uryan Horks** (kit étnico/semblante FASE50) |
| Vozes não-oficiais em PT | Vozes pt-BR oficiais (neurais) por personagem + cadeias canônicas: Marechal **grave+distorcida** (cânone `MarechalVoiceCue`, Docs/CIGKV_Barburhen/SISTEMA_DO_KHAAOS_INDEX.md), Uryan limpa, Krapulla rápido/nasal, rádio banda estreita; mix a **−14 LUFS** (medido −13,7) |
| Não é live action (imagens trocadas) | Cada ato é **clipe gerado por image-to-video** (cogvideox-3, `quality`, 1080p30) a partir de quadro composto — movimento real de câmera, respiração, piscar, gesto de convocação, diálogo sussurrado, rotores com motion blur, câmera na mão no ato 4. Zero "slideshow" |
| Qualidade amadora | Pipeline com fundos cinematográficos, composição com máscara feathered + color match + grain, prompts com cláusula anti-artefato (fundo travado do primeiro quadro — corrige o "warp azul" do v3), QA automatizado (duração, LUFS, congelamento, cortes por diferença de pixels, ASR das falas) |

## Cânone travado desta frente

- Os três agentes especiais são os personagens; o **jogador nunca é
  protagonista** e nenhum Zheer olha para a câmera.
- Diálogo **em português** (decisão de Lucas para a demo Studio; o cânone
  de idioma EN "A Voz do Caos" permanece na frente Arukheea).
- **QG da Classe Especial** = cenário dos atos 1–3; ato 4 é a invasão
  após a evacuação (os três já partiram; só soldados e milicianos entram).
- Evento narrado: convite do Khaaos Run → conspiração dos **Rings** →
  extração por **drones** → queda do QG para a milícia. Variações por ring
  são gameplay (mesma regra do Zu: o vídeo é abertura, não ring corrente).

## Roteiro executado (25,000 s @ 30 fps, 4 atos)

| # | Tempo | Plano | Ação | Áudio |
|---|---|---|---|---|
| 1 | 0–5 s | Close, câmera lenta, sala de guerra | **Marechal (Henricks)** respira, pisca, aperta a mandíbula e ergue a mão convocando; telas táticas vermelhas pulsam | Marechal grave: *"Atenção, Zheers! O Khaaos Run vai começar. Entra no ring."* |
| 2 | 5–10 s | Dois-planos, mesa tática | **Embaixadora (Uryan)** sussurra ao **King (Krapulla)** sobre o holograma; ele olha de lado, confirma; **anel vermelho (Rings)** gira no holograma | Uryan: *"King, os Rings estão em posição."* / Krapulla: *"Ninguém pode saber. O mercado é nosso."* |
| 3 | 10–20 s | Plano-sequência, heliponto do QG | **Drone militar** paira com rotores em motion blur e cabos prontos; os três reagindo ao vento do rotor; câmera empurra | Marechal: *"Extração! Ao drone, agora!"* |
| 4 | 20–25 s | Câmera na mão, portão rompido | **Soldados e milicianos** invadem o QG vazio; alarmes, fumaça, facho de lanterna | Rádio milícia: *"Milícia no QG da Classe Especial. Repitam: o QG caiu."* |

## Aceite validado (QA automatizado — `assets/studio/qa_report_v4.json`)

- Duração master **25,000 s** exatos (750 quadros), 1920×1080 @ 30 fps, H.264.
- Áudio AAC presente; **integrated loudness −13,7 LUFS** (alvo −14 ±0,5).
- **Zero congelamento** > 1 s (freezedetect).
- Cortes nas fronteiras **5/10/20 s** provados por diferença de pixels
  entre quadros vizinhos (0,436/0,433/0,422; controle mesmo plano 0,009).
- **ASR** das 5 falas pt-BR: 4/5 confirmadas direto; fala do rádio
  inteligível após re-passe de banda (300–3000 Hz) — o bug v3
  (`bandpass` com Q=1900 → silêncio) foi encontrado e corrigido.
- Mobile 720p **4,5 MB ≤ 12 MB** com legendas PT queimadas + `.vtt`/`.ass`
  de sidecar (legendas já merged no main pelo PR #272).

## Reconstrução auditável pós-recycle (2026-12-30)

A sessão de produção original sofreu reciclagem do sandbox. A
reconstrução foi feita **sem invenção**: atos 1–3 recuperados
**byte-idênticos** dos objetos CDN originais da geração (hashes
conferidos); ato 4 regenerado com o mesmo prompt anti-artefato (cena sem
personagens principais — sem risco de divergência canônica); vozes
processadas dos personagens restauradas do snapshot (mesmos arquivos de
28/12); fala de rádio refeita com a mesma cadeia corrigida; mix, grade,
montagem e QA re-executados com os mesmos contratos. Linhagem completa
(URLs de geração por ato e hashes de origem) no manifesto
[`data/kr-studio-demo-live-action.json`](../data/kr-studio-demo-live-action.json).

## Entregáveis e hashes

Arquivos entregues na sessão de produção (e anexáveis por LFS — comandos
abaixo). SHA-256 completos no manifesto.

- `KhaaosRun_LiveAction_Canon_25s_v4.mp4` — master 1080p (50.637.960 bytes)
- `KhaaosRun_LiveAction_Canon_25s_v4_mobile720p.mp4` — mobile (4.459.527 bytes)
- `KhaaosRun_LiveAction_Canon_25s_v4_poster.jpg` — poster do quadro 1
- `subs.vtt` / `subs.ass` — legendas PT (sidecar; já no main via PR #272)
- `qa_report_v4.json` — relatório de aceite (neste PR)

Anexo por LFS (mantenedor):

```bash
git lfs install && git lfs track "*.mp4" "*.jpg" && git add .gitattributes
# adicionar os 3 binários em assets/studio/ com os hashes do manifesto
git commit -m "assets(studio): demo live-action v4 (master+mobile+poster) sha256 no manifesto"
```

## Linhagem de produção (rota B — honestidade de manifesto)

1. **Fundos**: text-to-image (1344×768) por ato — prompts da sessão de
   produção.
2. **Placas canônicas**: retratos cinematográficos dos três agentes,
   compostos com máscara feathered + grade global → quadros `ff_act*.png`
   (SHA-256).
3. **Clipes**: cogvideox-3 image-to-video `quality`, 1920×1080, 30 fps,
   5/5/10/5 s, URLs de geração registradas por ato no manifesto, prompts
   com cláusula anti-artefato + revisão humana em folhas de contato
   (15%/50%/85% de cada ato).
4. **Áudio**: TTS pt-BR neural + cadeias por personagem + SFX sintetizados
   + score de tensão; mix 25 s loudnorm −14 LUFS.
5. **Montagem**: concat + grade + mux; QA (duração, LUFS, freezedetect,
   diferença de pixels nas fronteiras, ASR).

## O que falta (nomeado, sem maquiagem)

1. Anexo físico dos binários por LFS neste repo (comandos acima) — os
   arquivos + hashes já existem na entrega local.
2. Decisão de Lucas sobre idioma da demo (hoje PT, por instrução) vs
   cânone EN do Arukheea — coexistem; este documento registra a escolha.
3. Variações por ring e integração no Khaaos_Run (preload/spawn, pular
   após a primeira vez) — frente própria, como no contrato Arukheea.
