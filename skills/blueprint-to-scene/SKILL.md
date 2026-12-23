---
name: blueprint-to-scene
description: Compila um blueprint declarativo (nome, prompt, seed, detail) em cena nativa da Forge com plano LOD monotônico e GLB dentro do orçamento G100 — zero vendor, determinístico por seed.
metadata:
  author: KR Forge (Nexus-HUB57)
  version: "1.0.0"
  tags: Forge3D Studio, blueprint, cena, GLB, LOD, G100, nativo
  documentation: docs/reverse_engineering.md
---

# Blueprint → Cena (Forge3D Studio)

## Overview

Esta skill é o coração do caminho **nativo** da Forge (convenção 17 de
`hardwriten/conventions.md`): um blueprint declarativo vira cena gerada em
grafo e exportável em glTF 2.0 — sem Blender, sem atravessador, sem API
externa. A geometria nasce dos primitivos nativos (`src/agentic/geometry.mjs`:
icosphere, cylinder, box + ruído determinístico por seed) e o plano de LOD é
calculado por busca binária sobre o decimador por clustering (`decimate`),
garantindo cadeia monotônica dentro do orçamento G100 (hero props ≤ 2.000
tris no LOD0).

Referências de engenharia reversa: o formato de skill vem de
`DeemosTech/rodin3d-skills`; o contrato de cena/LOD é o já provado pelos
assets forjados (`SM_Barril_CIGKV.glb` ≡ `barrel.glb` no jogo, hash
`58675eae…`).

## Quick Start

```bash
# Via MCP (forge-scene-mcp):
#   tools/call studio_blueprint_to_scene {"blueprint":{"name":"SM_Forge_Torreta","prompt":"torreta de defesa do CIGKV","seed":57,"detail":"medium"}}

# Via Node (determinístico):
node -e "import('./src/studio/skills.mjs').then(m =>
  console.log(JSON.stringify(m.runSkill('blueprint-to-scene',
    { name: 'SM_Forge_Torreta', prompt: 'torreta de defesa do CIGKV', seed: 57, detail: 'medium' }),
    null, 1).slice(0, 400)))"
```

Saída: `archetype` detectado nativamente, `scene.nodes` com a cadeia
`SM_<Nome>_LOD0..3` (só o LOD0 na cena), `lodPlan` com alvo/realizado por
degrau e o `export` glTF (LOD0) em base64 — abre em Blender, Godot, Unreal e
three.js.

## Parameter Reference

| Parâmetro | Tipo | Default | Descrição |
|---|---|---|---|
| `name` | string | `SM_Forge_Prop` | Nome do asset; **precisa** de prefixo `SM_` (regra 09) |
| `prompt` | string | `''` | Descrição; o arquétipo (`humanoid/creature/prop/vehicle/building`) é detectado por palavras-chave nativas |
| `seed` | int | `0` | Semente determinística — mesma seed + prompt = mesma cena |
| `detail` | enum | `medium` | `low/medium/high` → subdivisão da icosfera (320/1280 tris base) |
| `lodRatios` | list | `[1, .5, .25, .12]` | Razões nominais da regra 10 |
| `trisLod0` | int | `2000` | Teto G100 do LOD0 |
| `material` | object | `{}` | `{ baseColorFactor, metallicFactor, roughnessFactor }` do glTF |

## Usage Recipes

**Prop de mundo (padrão CIGKV):** `detail: 'medium'`, seed fixa do bioma,
exigir `withinBudget: true` antes de exportar. O barril forjado (1.592 tris,
LOD0) é a referência de qualidade.

**Herói/personagem:** `detail: 'high'` + `prompt` com "guerreiro" ou
"criatura"; conferir que `lodPlan[0].actualTris ≤ 2000` — se estourar, rebaixe
para `medium` (o teto G100 é prova de FPS no aparelho-alvo, não preferência).

**Veículo:** `prompt` com "veículo/tanque/hummer" (arquétipo detectado);
companheiro de `pbr-material-recipe` para o ORM do material único.

## Error Handling

| Erro | Causa | Resolução |
|---|---|---|
| `plano LOD não monotônico` | alvo de degrau ≥ tris do degrau anterior | reduza `detail` ou ajuste `lodRatios` |
| `generateMesh não produziu posições` | falha interna do primitivo | reporte no repo (nunca exporte GLB inválido — regra 16) |
| `withinBudget: false` | LOD0 > teto G100 | decime (skill `gltf-optimization`) ou simplifique o blueprint |
