# 09 — Forge Cinematics (extensão futura · Movie Render Queue · UE5)

> **Decisão de escopo (2026-12-24):** o **Forge3D Studio (R4) permanece focado
> em ativos 3D → UE5** — prompt→grafo→GLB→gate G100→jogo/UE5. Trailers e
> cinemáticos são **outra camada, downstream e futura**. Este documento
> especifica a extensão "Forge Cinematics" **sem tocar no caminho crítico da
> Studio**: nenhum gate, tool MCP, skill ou teste existente muda nesta fase.

## 1. Por que uma camada separada

A Studio é a **fábrica de ativos** (GLB byte a byte, orçamento do jogo,
convenções 9–17). O cinemático é **consumo orquestrado** desses ativos num
runner licenciado de UE5 para storytelling — câmera, luz, takes, render.
Misturar as duas acoplaria a régua do trailer à régua do asset: um gate que
falha por enquadramento de câmera deixa de ser um gate de asset.

Regras de convivência (vínculo frouxo, contrato explícito):

1. A Studio continua entregando **só** ativos → UE5 (contrato atual inalterado,
   8 gates da Studio e 117 testes intactos).
2. O Forge Cinematics consome **apenas** ativos aprovados: `asset.generator`
   reconhecido (regra 15) + auditoria G100 sem erro (`npm run audit`).
3. Cinematics fica **fora do caminho crítico de código** — mesma regra da
   `reserva-operacional` do plano 1 BTC: falha de cinemático nunca bloqueia
   os gates da Studio (CI com job isolado).

## 2. Pipeline end-to-end proposto (C0–C6)

| Fase | Nome | Entrada → saída | Nativo / externo |
|---|---|---|---|
| C0 | Manifesto de cinemático | ativos validados + takes → `cinematic.manifest.json` determinístico (seed, shots, duração, resolução) | **nativo** Node zero-deps (`src/cinematics/manifest.mjs`) |
| C1 | Import no UE5 | GLB/FBX → Interchange → StaticMesh/SkeletalMesh no projeto | UE 5.x (glTF nativo; FBX via `tools/blender_batch_export.py`) |
| C2 | Level Sequence | manifesto → spawns `SM_<Nome>_LOD0..3`, câmeras orbit/dolly (SDK R2), luz pela skill `hdri-lighting-recipe` | UE5 Sequencer (remote control / Python — decisão da implementação) |
| C3 | Movie Render Queue | preset declarativo → frames (EXR/PNG) + vídeo | **UE5 MRQ** (anti-aliasing, console variables, samples por frame, warmup) |
| C4 | Pós | frames → trailer final (encode, trilha, mix) | fora do repo (ffmpeg/editor de vídeo) |
| C5 | Gate cinemático | manifest + relatório de render → `reports/cinematics_report.json` | **nativo** (`scripts/cinematics-validate.mjs`) |
| C6 | Publicação | trailer → storage de artefatos da linha `banda-relay` (plano 1 BTC) | infraestrutura fora do repo |

O elo entre as camadas é o **GLB aprovado pelo gate**: a cadeia de
`sha256(SM_*.glb)` que hoje prova que o jogo recebe o asset byte a byte é a
mesma que o manifesto C0 referencia — o trailer usa exatamente o asset que
passou no `npm run studio`, não uma variante solta.

## 3. Contratos futuros (esboço — congelar na implementação)

1. **`cinematic.manifest.json`** (schema v1): `assets[]` — cada entrada com
   `sha256` do GLB aprovado e caminho no projeto UE5; `shots[]` — câmera
   (preset orbit/dolly + parâmetros), take, janela de tempo; `preset` — chave
   do preset MRQ; `seed` — determinismo (duas gerações → bytes idênticos).
2. **Presets MRQ declarativos** em `presets/mrq/*.json`: `trailer-4k`,
   `trailer-1080p24`, `social-vertical-9x16`, `loop-curto` — validados contra
   schema no C5. Enquanto não há runner, a validação é **estática**
   (schema + coerência de resolução/fps/exposição), nunca simulada.
3. **Gate C5 reusa as convenções G100 (9–17):** só renderiza asset que passou
   no auditor; cadeia LOD `SM_<Nome>_LOD0..3` contígua; `asset.generator`
   reconhecido. O trailer herda a honestidade da fábrica.
4. **MCP (opcional, quando o runner existir):** `forge-cinematics-mcp` com
   tools `cinematics_plan`, `cinematics_check_manifest`,
   `cinematics_preset_list` — namespace `cinematics_` fixo, mesmo protocolo
   do W1/R4 (JSON-RPC 2.0 em stdio, `isError: true` em vez de exceção).

## 4. Honestidade de render — o x122 não sharda o MRQ

O tecido x122 (frota **8→17 nós**, capacityIndex **64→2414**, growth
**×37.719** após o aporte de 1 BTC) sharda o **pré-render**: manifesto,
montagem, validação, empacotamento de artefatos. O **render de pixels do
Movie Render Queue roda no runner licenciado UE5** — o mesmo "cook pendente
do runner licenciado" já declarado em `docs/reverse_engineering.md`. O repo
não inventa capacidade de render que não tem: o gate C5 valida o que é
determinístico (manifesto, presets, proveniência dos assets) e o que é do
runner (frames) entra como relatório, não como promessa.

A linha **R6** do roadmap (frota de fullnodes em GPU pública real, FTOK
creditado por render/finetune verificado) é o caminho natural para trazer o
MRQ para dentro da frota — aí sim o render entra no x122 como carga
mensurável, com FTOK por frame verificado.

## 5. Aceite da R7 (quando implementada)

- `npm run cinematics` verde (gate C5) com artefato de prova versionado.
- Testes: determinismo do manifesto (duas execuções → bytes idênticos) e
  schema dos presets MRQ — sem rede, sem runner, sem vendor (doutrina do repo).
- Painel: modo `/cinematics` no `panel/studio.html` lendo o status próprio,
  **sem** alterar os modos existentes (`/blueprint`, `/handwritten`).
- CI: job isolado — falha de cinematics **não** bloqueia os gates da Studio.
- Deste documento para a implementação: nada do escopo da Studio muda
  (regra 1 da seção 1 é o contrato de convivência permanente).

## 6. Linhagem

- R4 — Forge3D Studio (assets → UE5) — **entregue**
- R6 — frota de fullnodes em GPU real (FTOK por render verificado) — roadmap
- **R7 — Forge Cinematics (esta especificação) — planejado**
