---
name: gltf-optimization
description: Audita um GLB contra as convenções (regras 9-17) e o orçamento G100 do jogo (LOD0 ≤ 2000 tris, 1 material, textura ≤ 512², cadeia LOD monotônica, pivô na base) e devolve o plano de LOD recomendado.
metadata:
  author: KR Forge (Nexus-HUB57)
  version: "1.0.0"
  tags: Forge3D Studio, glTF, GLB, otimização, G100, auditoria, LOD
  documentation: docs/reverse_engineering.md
---

# Otimização glTF/GLB (contrato G100) — Forge3D Studio

## Overview

O orçamento que o jogo cobra em `game-runtime/test/forge3d-barril-cigkv.test.js`
(tris, material, textura, LOD) vira aqui um auditor executável em qualquer
GLB — o mesmo contrato duplicado proposital dos dois lados do gate
(`hardwriten/conventions.md`, cabeçalho). O auditor valida o container
(chunks alinhados, regra 13), o contrato de arquivo (generator
`forge3d-glb-export`, regra 15), a cadeia `SM_<Nome>_LOD0..3` monotônica
(regras 09/10), o material único, a textura PNG ≤ 512² embutida e o pivô na
base (desvio > 2 cm é WARN honesto — como no `SM_Hummer_CIGKV.glb`).

O plano recomendado usa decimação por clustering para atingir
`2000 → 1000 → 500 → 240` tris (razões 0.5/0.25/0.12 da regra 10).

Referência de engenharia reversa: o fluxo de ingestão de
`DeemosTech/ChatAvatarImportTool-Omni` (asset externo → cena do motor com
material/texturas corretas) orientou a lista de checagens de ingestão; o
formato do pacote segue `DeemosTech/rodin3d-skills`.

## Quick Start

```bash
# Auditoria em lote (CLI):
node src/studio/audit.mjs assets/ --out reports/audit_report.json

# Via MCP (forge-validate-mcp):
#   tools/call studio_budget_check {"path":"assets/SM_Barril_CIGKV.glb"}

# Via Node (skill completa, com plano de LOD):
node -e "const { readFileSync } = require('node:fs');
import('./src/studio/skills.mjs').then(m => {
  const r = m.runSkill('gltf-optimization',
    { buffer: readFileSync('assets/SM_Barril_CIGKV.glb'), name: 'SM_Barril_CIGKV' });
  console.log(r.withinBudget, '|', r.suggestion, '| LODs:', r.recommendedLods.join('→'));
})"
```

## Parameter Reference

| Parâmetro | Tipo | Default | Descrição |
|---|---|---|---|
| `buffer` | Buffer | — | Conteúdo do .glb (obrigatório na skill) |
| `path` | string | — | Caminho no CLI/MCP (relativo ao cwd ou ao repo) |
| `targetTris` | int | `2000` | Teto G100 do LOD0 |
| `ratios` | list | `[.5, .25, .12]` | Razões dos degraus LOD1..3 |
| `budgets` | object | G100 | Substituições pontuais (`trisLod0`, `textureMaxEdge`, `pivotToleranceM`…) |

## Usage Recipes

**Gate de entrada no jogo:** rode `audit.mjs` no lote; `exit 1` se qualquer
GLB tiver erro — mesma semântica do harness (gate vermelho falha o pipeline).
O `reports/audit_report.json` gerado é artefato versionável de prova.

**Adequar asset externo (legado/acervo):** auditor + plano → decime pelo
`geometry.decimate` até o plano → reexporte pelo caminho nativo (`glb_export`
no Rust ou `blueprint-to-scene`) — nunca ingestão direta sem auditoria
(padrão de import do ChatAvatarImportTool: validar antes de montar cena).

**Auditoria no CI:** `scripts/studio-validate.mjs` roda este gate + skills +
MCP e publica `panel/studio_status.json` — número sem status gerado é
narrativa, não prova (aprendizados 2026-12-17).

## Error Handling

| Achado | Severidade | Resolução |
|---|---|---|
| `generator fora do contrato (regra 15)` | erro | reexporte pelo caminho nativo |
| `LOD0 com N tris > teto G100` | erro | decime até 2000 e regenere a cadeia |
| `cadeia LOD não monotônica` | erro | regenere os LODs com razões decrescentes |
| `textura WxH > 512²` | erro | reescale a basecolor para 512² |
| `accessor POSITION sem min/max` | erro | exporte com bounds (regra 13) |
| `padding do chunk JSON/BIN` | erro | exporte com alinhamento a 4 (JSON 0x20, BIN 0x00) |
| `pivô a N m do chão` | **WARN** | ajuste a origem para a base (regra 02, ±0.02 m) |
| `razão LOD fraca` | WARN | decaimento < banda [0.30, 0.75] — regenere o degrau |
