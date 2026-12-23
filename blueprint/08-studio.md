# 08 — Forge3D Studio (Skills · MCP · Auditor · Panel)

> Camada R4 do README — "Skills: pacotes declarativos versionados" e "MCP:
> 3 servidores planejados" — **entregue**. Engenharia reversa das
> referências públicas Hyper3D/Rodin (ver `docs/reverse_engineering.md`),
> implementação 100% nativa em Node (zero deps, zero rede, zero vendor).

## Escopo entregue

| Componente | Caminho | Status |
|---|---|---|
| Skills (formato rodin3d-skills) | `skills/{blueprint-to-scene,pbr-material-recipe,hdri-lighting-recipe,gltf-optimization,hyper3d-agent-bridge}/SKILL.md` | **entregue** (5 pacotes) — lintado por `listSkills()` + gate `skills_lint` |
| Executor nativo das skills | `src/studio/skills.mjs` | **entregue** — compileBlueprint / packORM / lightingRecipe / optimizePlan |
| Prefilter de envmap (LTASG) | `src/studio/envmap.mjs` | **entregue** — kernel gaussiano do ltasgblur.rs + passes separáveis |
| Poisson-disk (Bridson) | `src/studio/poisson.mjs` | **entregue** — determinístico por seed, distância mínima testada |
| Auditor G100 | `src/studio/audit.mjs` | **entregue** — convenções 9-17 + orçamento do jogo, CLI + relatório |
| MCP (3 servidores R4) | `mcp/forge-{asset,scene,validate}-mcp.mjs` + `src/mcp/{server,servers}.mjs` | **entregue** — protocolo do W1 (2024-11-05), 13 tools no namespace `studio_` |
| **Ponte dos Agentes AI Hyper3D** | `src/studio/agents.mjs` + skill `hyper3d-agent-bridge` + orquestrador `orx-hyper3d` | **entregue** — 7 agentes (Rodin ×5 + ForMesh3D ×2) com capability check, `UPSTREAM_CONTRACT` compatível Rodin (default glb), upload-contract e secureUrl (RE: hyper3d-cli + form-schema + assets.py) |
| **Expansão estrutural (1 BTC autorizado)** | `src/bait/investment.mjs` + `data/economy/investment-1btc.json` | **entregue** — alocação em 5 áreas (frações de BTC, sem custódia/câmbio/preço inventado) + efeito medido: frota 8→17 nós, growth ×37.7 no `computeProfile` |
| Gate Studio | `scripts/studio-validate.mjs` | **entregue** — 8 gates, exit 0/1, artefato de prova |
| Painel Studio | `panel/studio.html` + `panel/studio_status.json` | **entregue** — painel estático lendo o status gerado |

## Comandos de aceite

```bash
npm test                 # 117 testes (80 existentes + 21 Studio + 16 agentes/investimento)
npm run studio           # gate da Studio → panel/studio_status.json (8 gates)
npm run audit            # auditor G100 em lote → reports/audit_report.json
npm run investment:plan  # regenera data/economy/investment-1btc.json (determinístico)
node mcp/forge-validate-mcp.mjs   # servidor MCP stdio (JSON-RPC 2.0)
```

## Contratos novos (referência rápida)

1. `asset.generator` aceito: `forge3d-glb-export` (regra 15) ou
   `Studio-Forge3D · …` (SDK agêntico) — qualquer outra proveniência é erro.
2. Cadeia LOD: `SM_<Nome>_LOD0..3` contígua, tris estritamente decrescentes,
   razão por degrau dentro de [0.30, 0.75] (fora da banda = WARN).
3. Pivô na base: desvio de min_y > 2 cm é WARN honesto (não falha o gate;
   falha só se quebrar o contrato do loader do jogo).
4. Skill só entra no catálogo com frontmatter completo + 5 seções
   obrigatórias — o lint é o primeiro gate.
5. Tools MCP: namespace `studio_` fixo; server desconhecido → `-32601`;
   tool com erro → resultado `isError: true` (nunca exceção no stdout).

## Linhagem

- W1 — ZFORGE 3D (protótipo, 8 tools MCP, RAG 384d) — entregue
- W2 — Forge3D-rs (núcleo Rust/WebGPU) — entregue
- W3/W4 — half-edge, IBL, FBX, plugins — especificado (blueprint 01-05)
- **R4 — Forge3D Studio (esta camada) — entregue**
