---
name: hyper3d-agent-bridge
description: Ponte nativa para os Agentes AI Hyper3D (Rodin + ForMesh3D) descobertos por engenharia reversa — registro com capability check, contrato de superfície upstream compatível Rodin e ingestão de GLB externo com auditoria antes de montar cena.
metadata:
  author: KR Forge (Nexus-HUB57)
  version: "1.0.0"
  tags: Forge3D Studio, Hyper3D, Rodin, ForMesh3D, agentes, MCP, GLB, ingestão
  documentation: docs/reverse_engineering.md
---

# Ponte dos Agentes AI Hyper3D — Forge3D Studio

## Overview

Engenharia reversa de 4 referências novas + org Hyper3D mapeou os agentes
existentes naquele ecossistema: geração de texto/imagem → 3D (Rodin),
rigging/retarget, pipeline agêntico E2E, polygen e o pós-processo completo de
malha do ForMesh3D (LOD profiles → collision → bake → engine export). A
ponte (`src/studio/agents.mjs`) replica **o que cada camada faz** — nativamente:

- **Registro com allowlist** (padrão `register.py` do ForMesh3D) e
  **capability check antes de executar** (padrão `check_*_capability`).
- **Contrato de superfície upstream compatível Rodin** (padrão `form-schema.ts`):
  `condition_mode`, `quality`, `geometry_file_format` com default **glb**,
  `material` PBR/Shaded, TAPose, até 5 imagens.
- **Contrato de upload executável** (padrão `upload-contract.ts` + `assets.py`):
  teto por tipo (imagem 25 MiB, modelo 128 MiB, malha 200 MiB) e allowlist de
  extensões `{glb, gltf, obj, fbx, ply, stl, usdz}`.
- **Segurança de endpoint** (padrão `secureUrl` do CLI): HTTPS-only, HTTP só
  em localhost — nenhuma credencial por HTTP remoto.
- Zero vendor: os agentes nativos não precisam de chave; o fluxo real
  (OAuth Device Flow/CIMD do CLI) está documentado para adapters opt-in.

## Quick Start

```bash
# Via MCP (forge-scene-mcp):
#   tools/list  → studio_list_agents / studio_run_agent
#   tools/call studio_run_agent {"id":"rodin-text-to-3d","params":{"prompt":"torreta do CIGKV","seed":57}}

# Via Node:
node -e "import('./src/studio/agents.mjs').then(m => {
  console.log(m.listAgents().map(a => a.id).join(', '));
  const r = m.runAgent('rodin-text-to-3d', { prompt: 'torreta do CIGKV', seed: 57 });
  console.log(r.ok, r.archetype, r.lodPlan.map(l => l.actualTris).join('/'));
})"

# Ingestão de GLB externo (validar antes de montar):
node -e "const fs = require('node:fs');
import('./src/studio/agents.mjs').then(m => {
  const r = m.runAgent('formesh-asset-ingest',
    { buffer: fs.readFileSync('assets/SM_Barril_CIGKV.glb'), upload: { kind: 'model', filename: 'b.glb', sizeBytes: 233656 } });
  console.log('ingest ok:', r.ok);
})"
```

## Parameter Reference

| Parâmetro (rodin-text-to-3d) | Tipo | Default | Descrição |
|---|---|---|---|
| `prompt` | string | — | Descrição do asset (exigido) |
| `seed` | int | `0` | Determinismo da cena nativa |
| `quality` | enum | `medium` | `high/medium/low/extra-low` (mapeado em `detail`) |
| `geometry_file_format` | enum | `glb` | `glb/usdz/fbx/obj/stl` — nativo exporta glTF/GLB |
| `material` | enum | `PBR` | `PBR/Shaded` |
| `name` | string | `SM_Hyper3D_Agent` | Nome SM_ do asset |

| Parâmetro (ingestão) | Tipo | Descrição |
|---|---|---|
| `buffer` | Buffer | Conteúdo do GLB (exigido) |
| `upload` | objeto | `{kind: model/mesh/image/animation/thumbnail, filename, sizeBytes}` — validado pelo contrato |
| `name` | string | Nome para o relatório de auditoria |

Agentes e capacidades: `rodin-text-to-3d` (blueprint→cena), `rodin-image-to-3d`
(≤5 imagens, exige `ctx.client` nativo), `rodin-rigging` (check→rig→retarget),
`rodin-agentic-e2e` (grafo de 12 nós), `rodin-polygen` (face_limit),
`formesh-mesh-postprocess` (LOD+colisão+bake+pacote de engine),
`formesh-asset-ingest` (upload+audit).

## Usage Recipes

**Sincronizar o ecossistema end-to-end:** rodin-text-to-3d forja a cena →
formesh-mesh-postprocess fecha LOD/colisão/bake e emite o pacote de engine →
formesh-asset-ingest audita qualquer GLB externo antes da entrada no jogo →
gate `npm run studio` confirma o contrato. Mesma seed + mesmo prompt =
mesmos bytes (determinístico por `mulberry32`).

**Adapter opt-in para a API real (fora do caminho crítico):** validar o
endpoint com `validateRemoteEndpoint('https://api.hyper3d.com/api/mcp')`,
respeitar os tetos de `UPSTREAM_CONTRACT` e o padrão de credenciais do CLI
(`~/.hyper3d` 0700/0600) — nunca liga automático.

## Error Handling

| Erro | Causa | Resolução |
|---|---|---|
| `agente desconhecido` | id fora do registro | use `listAgents()` |
| `stage: capability_check` | params fora do contrato | corrija `prompt`/`images`/`taskId`/`face_limit` |
| `extensão fora do allowlist` | ingestão de formato não suportado | converta para glb/gltf antes (SDK `convert_model`) |
| `excede o teto de N MiB` | upload acima do contrato | dividir ou simplificar o asset |
| `client nativo não injetado` | agente de tarefa sem `ctx.client` | execute com `ctx.client = createClient()` |
| `endpoint remoto precisa ser HTTPS` | URL insegura (padrão secureUrl) | use https:// ou localhost |
