---
name: pbr-material-recipe
description: Empacota canais AO/Roughness/Metallic na textura ORM única (R=AO, G=Roughness, B=Metallic) com orm_factors — o mesmo contrato do shader pbr_orm.wgsl e da regra 06/07 das convenções.
metadata:
  author: KR Forge (Nexus-HUB57)
  version: "1.0.0"
  tags: Forge3D Studio, PBR, ORM, material, textura, nativo
  documentation: docs/reverse_engineering.md
---

# Receita de Material PBR (ORM) — Forge3D Studio

## Overview

Material da Forge é **um material por prop** (regra 10) com a textura ORM
empacotada em canal único Non-Color: **R = AO, G = Roughness, B = Metallic**
(padão glTF; regra 06). O viewport e o shader `shaders/pbr_orm.wgsl` leem os
fatores via `orm_factors` (x = AO strength, y = roughness, z = metallic,
w = alpha cutoff) multiplicando a textura — regra 07. Esta skill produz o
empacotamento em memória (RGB8) com os fatores validados em [0,1]; o encoder
PNG que grava em disco fica no W1 (`zforge_texture_bake`, apps/zforge_node),
que já é verde no harness.

Referências de engenharia reversa: as texturas de exemplo da Forge
(`SM_Barril_CIGKV_basecolor.png`) e o contrato ORM do `pbr_orm.wgsl`; o
formato do pacote segue `DeemosTech/rodin3d-skills`.

## Quick Start

```bash
# Via MCP (forge-scene-mcp):
#   tools/call studio_pack_orm {"ao":1,"roughness":0.75,"metallic":0.1}

# Via Node:
node -e "import('./src/studio/skills.mjs').then(m => {
  const r = m.runSkill('pbr-material-recipe', { ao: 1, roughness: 0.75, metallic: 0.1, size: 4 });
  console.log(r.format, '| factors:', r.ormFactors.join(', '));
})"
```

## Parameter Reference

| Parâmetro | Tipo | Default | Descrição |
|---|---|---|---|
| `ao` | float `[0,1]` | `1.0` | Oclusão ambiental (canal R) |
| `roughness` | float `[0,1]` | `0.75` | Rugosidade (canal G) — 0 = espelho, 1 = difuso |
| `metallic` | float `[0,1]` | `0.1` | Metálico (canal B) |
| `size` | int `[1,1024]` | `4` | Lado da textura uniforme em memória |
| `aoStrength` | float `[0,1]` | `1.0` | `orm_factors.x` — peso do AO no shader |
| `alphaCutoff` | float `[0,1]` | `1.0` | `orm_factors.w` — corte alpha (recorte de folhagem) |

## Usage Recipes

**Rust de barril do CIGKV:** `{ao: 0.8, roughness: 0.85, metallic: 0.2}` —
metal oxidado difuso. Combinar com a basecolor embutida de 512² do asset.

**Metal forjado (arma):** `{ao: 0.9, roughness: 0.35, metallic: 0.9}` —
reflexo especular forte; conferir no viewport `viewport_wgpu` antes do cook.

**Folhagem de Priadus:** `{ao: 1, roughness: 0.7, metallic: 0, alphaCutoff: 0.5}`
— recorte alpha ligado no `orm_factors.w`.

## Error Handling

| Erro | Causa | Resolução |
|---|---|---|
| `X precisa estar em [0, 1]` | canal/fator fora do intervalo PBR | normalize o valor antes de chamar |
| `size precisa ser inteiro em [1, 1024]` | tamanho inválido | use potência de 2 (4…512) — 512² é o teto G100 |
| ORM com cores invertidas | canais trocados na ingestão externa | sempre R=AO, G=Roughness, B=Metallic (regra 06) — nunca embuta lightmap na UV0 (regra 04) |
