# ZFORGE 3D

**Sistema nativo de modelagem procedural 3D com RAG + LLM + Skills + MCP.**
Zero dependências externas (npm install não é necessário). Interoperável com todo o ecossistema via **glTF 2.0 + PBR metallic-roughness** — sem Blender, Maya, ZBrush, Houdini, Substance, Unreal, Unity ou Godot no pipeline de criação (eles continuam como *consumidores* dos assets, via padrões abertos).

> Parte do ecossistema **gcodegames / zu-ai** — conectado ao Khaaos_Run (o snaptrap T08 de Priadus é o asset de referência).

## Arquitetura em camadas

```
ZBRAIN  (RAG + LLM)   corpus knowledge/ -> chunks + header contextual -> TF-IDF 384d (denso)
   |                  ⊕ BM25 lexical, fundidos por RRF k=60 (busca híbrida, Fase B)
   |                  AssetSpec v1 = contrato declarativo validado (o LLM NUNCA toca geometria)
   v
ZGK     kernel        primitivas paramétricas + stack de modificadores + Mesh indexada
ZMAT    PBR           19 presets metallic-roughness (moss, acid, obsidian, vine...)
ZTEX    texturas      encoder PNG nativo (zlib+CRC) + baker FBM -> albedo/normal/ORM
   |                  cascade (Fase D): albedo 1º, MR condicionado ao albedo, F0 por IOR
ZART    animação      pivôs hierárquicos + pulse (k³) / sin / loop -> samplers glTF
   v
ZMCP    protocolo     servidor MCP stdio (JSON-RPC 2.0) — 10 tools (validação +
   |                  otimização Tipsify de GLB nativas — Fase C), 3 resources, 1 prompt
Skills  playbooks     asset-creation, pbr-material-authoring, rag-knowledge
   v
Interoperabilidade    GLB (glTF 2.0) + OBJ + STL — Unity 2022+ / UE5 / Godot 4 / three.js / Sketchfab
```

## Uso rápido

```bash
# sem instalar nada além do próprio Node (>= 18)
node src/cli.js presets
node src/cli.js validate examples/snaptrap.spec.json
node src/cli.js compile examples/snaptrap.spec.json -o dist/snaptrap.glb \
     --preview dist/snaptrap_preview.html --obj dist/snaptrap.obj --stl dist/snaptrap.stl
node src/cli.js bake --preset obsidian --size 256 --out examples/textures
node src/cli.js compile examples/monolith.spec.json -o dist/monolith.glb --preview dist/monolith_preview.html
node src/cli.js inspect dist/monolith.glb
node src/cli.js rag query "convenção ORM metallic roughness"
node src/cli.js mcp          # servidor MCP p/ agentes (Claude, Z.ai, Cursor, ...)
npm test                     # 97 testes
```

## AssetSpec v1 (o contrato do LLM)

```json
{
  "$schema": "zforge3d/assetspec-1",
  "name": "Priadus Snaptrap",
  "seed": 8742,
  "parts": [
    { "id": "root", "shape": { "type": "pivot" } },
    { "id": "leaf", "parent": "root",
      "shape": { "type": "cylinder", "rTop": 0.02, "rBot": 0.05, "h": 0.8, "radial": 5 },
      "transform": { "position": [0, 0.35, 0], "rotation": [1.05, 0, 0] },
      "material": { "preset": "vine" },
      "repeat": { "count": 5, "radius": 0.3 } }
  ],
  "anims": [
    { "name": "bite", "duration": 3.3,
      "channels": [
        { "target": "jawTop", "axis": "x", "mode": "pulse",
          "rest": 0.55, "amp": 0.55, "freqHz": 0.3024 } ] }
  ]
}
```

Mesma spec + mesma seed = **GLB idêntico byte a byte** (pipeline determinístico; CI-friendly).

## Ferramentas MCP (`zforge mcp`)

| Tool | Faz |
|---|---|
| `zforge_validate` | valida AssetSpec sem compilar |
| `zforge_spec_compile` | AssetSpec → GLB em disco |
| `zforge_gltf_inspect` | estatísticas de qualquer GLB |
| `zforge_material_presets` | catálogo PBR |
| `zforge_texture_bake` | cozinha albedo/normal/ORM em PNG |
| `zforge_rag_query` | consulta o corpus de conhecimento |
| `zforge_rag_index` | indexa docs próprios (.md/.txt/.json) |
| `zforge_primitives_catalog` | shapes + modificadores + modos de anim |
| `zforge_validate_gltf` | validação estrutural nativa de GLB (Fase C) |
| `zforge_optimize_gltf` | Tipsify in-place com anti-regressão por ACMR (Fase C) |

Recursos: `zforge://schema`, `zforge://presets`, `zforge://knowledge`. Prompt: `asset-authoring`.

Wiring (exemplo genérico, qualquer cliente MCP):

```json
{ "mcpServers": { "zforge3d": { "command": "node", "args": ["/caminho/zforge3d/src/cli.js", "mcp"] } } }
```

## Estrutura

```
src/
  core/       math (quats), prng (mulberry32), noise (FBM), mesh
  geometry/   primitives.js (9 shapes), modifiers.js (8 modificadores)
  materials/  pbr.js (presets)
  texture/    png.js (encoder nativo), baker.js (Substance-lite)
  anim/       articulation.js (pulse k³ / sin / loop)
  export/     gltf.js (GLB), obj-stl.js, preview.js
  import/     gltf.js (inspetor)
  spec/       schema.js (validador), compiler.js
  rag/        embed.js, bm25.js (BM25), store.js (híbrido RRF), pipeline.js
  mcp/        server.js
knowledge/    13 docs PT (PBR, noise, glTF, KHR, topologia, rigging, presets, neural, AR-mesh, difusão, UV/baking, MCP, RAG)
skills/       7 SKILL.md (playbooks — na raiz do repo)
examples/     snaptrap.spec.json, monolith.spec.json, textures/
tests/        97 testes node:test
```

## Roadmap

- **W1 (entregue)**: kernel, PBR, baker (cascade — Fase D), animação, GLB/OBJ/STL, RAG híbrido BM25+RRF (Fase B), MCP com 10 tools + QA GLB nativa (Fase C), Skills, 97 testes.
- **W2**: adapters de embeddings neurais (z-ai SDK) atrás da mesma interface RAG; integração ao manifest VAST (zu-ai); CI de determinismo por hash.
- **W3**: CSG boolean (BSP), skinning por proximidade, retopologia por decimação, USD/FBX exporters.
- **W4**: editor web (three.js) com gizmos e timeline.
- **W5**: marketplace de skills + spec packs git-native.

## Licença

MIT — gcodegames / zu-ai.
