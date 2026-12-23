---
name: hdri-lighting-recipe
description: Gera o rig de luz determinístico por amostragem Poisson-disk e a cadeia de prefilter de envmap por roughness (kernel gaussiano do LTASG) — iluminação PBR nativa sem HDRI externo obrigatório.
metadata:
  author: KR Forge (Nexus-HUB57)
  version: "1.0.0"
  tags: Forge3D Studio, HDRI, envmap, iluminação, Poisson, prefilter, nativo
  documentation: docs/reverse_engineering.md
---

# Receita de Iluminação HDRI — Forge3D Studio

## Overview

Duas camadas, uma receita determinística:

1. **Rig de luz por Poisson-disk** — direções de luz distribuídas no
   hemisfério Y-up sem clumping, via algoritmo de Bridson com o PRNG
   determinístico do repo. Engenharia reversa de
   `Hyper3D/hyper3d` (`src/renderer/utils/PoissonDiskSampler.ts`): lá a
   tabela fixa de 256 pontos alimenta o jitter de sombras suaves
   (`ScreenSpaceSoftShadowFilter`); aqui a distribuição é gerada nativamente
   por seed, cobrindo qualquer `lightCount` de 1 a 64.
2. **Prefilter de envmap por roughness** — kernel gaussiano
   `exp(-0.5·(i/σ)²)` normalizado com passes separáveis por face do cubemap,
   engenharia reversa do LTASG de `Hyper3D/hyper3d-envmapgen`
   (`rust/src/ltasgblur.rs`, "linear-time approximate spherical Gaussian
   blur"). `roughnessToSigma` mapeia a roughness PBR em σ de blur e a cadeia
   de mips (0/0.25/0.5/0.75/1) é o que o motor consome para reflexos PBR.

HDRI real (16K fotodigitalizado) entra por **Poly Haven (CC0)** — primeira
fonte de `data/assets.json` — sem cadastro e sem paywall; a receita funciona
também com cubemap flat neutro para prototipagem.

## Quick Start

```bash
# Via MCP (forge-scene-mcp):
#   tools/call studio_lighting_recipe {"roughness":0.5,"lightCount":8,"seed":57}

# Via Node:
node -e "import('./src/studio/skills.mjs').then(m => {
  const r = m.runSkill('hdri-lighting-recipe', { roughness: 0.5, lightCount: 8, seed: 57 });
  console.log('luzes:', r.lightCount, '| σ(roughness 0.5):', r.env.sigmaAtRoughness);
})"

# Prefilter direto de um cubemap próprio:
node -e "import('./src/studio/envmap.mjs').then(m => {
  const face = new Uint8Array(16*16*4).fill(200);
  const faces = Object.fromEntries(['px','nx','py','ny','pz','nz'].map(k => [k, Uint8Array.from(face)]));
  const r = m.prefilterCubemap({ faces, size: 16, roughness: 0.75 });
  console.log('σ:', r.sigma.toFixed(2), '| raio:', r.radius);
})"
```

## Parameter Reference

| Parâmetro | Tipo | Default | Descrição |
|---|---|---|---|
| `roughness` | float `[0,1]` | `0.5` | Roughness alvo do prefilter (σ = r² · maxSigma) |
| `lightCount` | int `[1,64]` | `8` | Número de direções de luz (intensidade repartida igualmente) |
| `seed` | int | `0` | Determinismo do Poisson-disk |
| `maxSigma` | float | `8` | Teto do σ do prefilter no mip mais difuso |
| `size` | int (envmap) | `64` | Lado da face do cubemap |
| `levels` | list | `[0,.25,.5,.75,1]` | Degraus de roughness dos mips |

## Usage Recipes

**Luz de fim de tarde do CIGKV:** `lightCount: 8, seed: 57` + rig principal
com `intensity` maior no slot 0 (direção mais próxima do zênite) — a
distribuição Poisson evita dois slots quase paralelos.

**Reflexo de água do Huran:** prefilter com `roughness: 0.1` (σ pequeno,
reflexo nítido) para o mip 0 e `roughness: 0.9` para o mip 4 — a cadeia
`mipSigmas` da receita já devolve os dois extremos.

**Prototipagem sem HDRI:** passe um cubemap flat neutro (função
`prefilterCubemap` aceita qualquer RGBA8 6×faces); troque por Poly Haven
CC0 quando o mundo entrar em validação visual.

## Error Handling

| Erro | Causa | Resolução |
|---|---|---|
| `roughness precisa estar em [0, 1]` | valor fora do intervalo PBR | clamp em [0,1] antes de chamar |
| `esperado 6 faces: px, nx…` | cubemap incompleto | forneça as 6 faces na ordem glTF/DDS |
| `data precisa ser Uint8Array` | face não é RGBA8 | converta o HDRI para RGBA8 por face |
| luzes aglomeradas | `lightCount` alto com radius grande demais | a receita calcula o radius pelo `lightCount` — não sobrescreva |
