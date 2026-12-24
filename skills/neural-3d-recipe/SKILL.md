---
name: neural-3d-recipe
description: Presets validados do estado da arte neural 3D 2025-2026 (TRELLIS SLAT, Hunyuan3D 2.1, Meshy 7, TripoSR) por estágio shape/texturing — seed, guidance, passos e resolução prontos para orquestração agentic reprodutível.
metadata:
  author: KR Forge (Nexus-HUB57)
  version: "1.0.0"
  tags: Forge3D Studio, neural, text-to-3d, TRELLIS, Hunyuan3D, Meshy, receita
  documentation: docs/estado-da-arte-2026.md
---

# Receita Neural 3D (presets por estágio) — Forge3D Studio

## Overview

Provedores neurais externos mudam de versão em meses (Meshy deprecou o
meshy-6 com data marcada e rodou duas gerações em seguida); o que NÃO muda é
o painel de parâmetros: seed, guidance scale, passos de amostragem, resolução
de volume e resolução de textura. Esta skill fixa os presets do estado da
arte por provedor/estágio numa tabela validada — a Studio orquestra o
provedor externo e o resultado volta SEMPRE para a cadeia nativa
(`glb_export` + auditor G100), que continua sendo a fonte da verdade do
asset (regra 17).

Fontes dos presets: docs oficiais do TRELLIS (`app.py`), Hunyuan3D 2.1
(`Hunyuan3DPaintConfig`), Meshy (docs de texturing/remesh) e TripoSR —
detalhados com links em `docs/estado-da-arte-2026.md`. Determinístico:
mesma entrada, mesmo preset, sem rede.

## Quick Start

```bash
# Via MCP (forge-validate-mcp):
#   tools/call studio_run_skill {"name":"neural-3d-recipe","arguments":{"provider":"trellis"}}

# Via Node:
node -e "import('./src/studio/skills.mjs').then(m => {
  const r = m.runSkill('neural-3d-recipe', { provider: 'trellis', quality: 'production', seed: 57 });
  console.log(r.stage, JSON.stringify(r.params));
})"
```

## Parameter Reference

| Parâmetro | Tipo | Default | Descrição |
|---|---|---|---|
| `provider` | enum | `trellis` | `trellis` · `hunyuan3d-2.1` · `meshy-7` · `triposr` |
| `quality` | enum | `production` | `production` (preset cheio) · `draft` (passos/resolução pela metade) |
| `seed` | int `≥ 0` | — (preset) | Semente reprodutível; sobrescreve a do preset quando informada |

## Usage Recipes

**Shape via TRELLIS (reprodutível):** `{provider: 'trellis', seed: 57}` —
ss_guidance 7,5 com 12 passos, slat_guidance 3,0 com 12, mesh_simplify 0,95,
texture_size 1024; cachear o shape antes da textura.

**Textura PBR via Hunyuan3D 2.1:** `{provider: 'hunyuan3d-2.1'}` — seis
visões por passe em 512 px, PBR ligado, export GLB; alimentar o auditor
G100 em seguida — saída externa é insumo, não contrato.

**Rascunho rápido para bloqueio de volume:** `{provider: 'triposr',
quality: 'draft'}` — imagem 256²; destino é o rascunho da cena, nunca o
cook final do asset.

## Error Handling

| Erro | Causa | Resolução |
|---|---|---|
| `provider desconhecido: X (disponíveis: ...)` | provedor fora da tabela | use um dos 4 provedores do catálogo |
| `quality desconhecida: X (disponíveis: ...)` | qualidade inválida | `production` ou `draft` |
| `seed precisa ser inteiro ≥ 0` | seed negativa ou fracionária | inteiro não-negativo, ou omita para usar o preset |
