# 00 — Sumário Executivo do Blueprint

**Forge3D** (KR In-Gamers 3D) é a plataforma própria de modelagem 3D do
ecosistema gcodegames/zu-ai: núcleo Rust + WebGPU, grafo procedural não
destrutivo, viewport PBR com empacotamento ORM, I/O glTF 2.0 com cadeia LOD,
gate de shaders para CI/CD e RAG de embeddings — alcançando paridade
funcional com as capacidades públicas de Blender/Houdini (modelagem/procedural),
Substance Painter (PBR) e dos motores (Unreal/Godot) nos pontos que importam
para pipelines de jogos, **sem dependência exclusiva** de nenhum deles.

| Camada | Documento | Status |
|---|---|---|
| 1. Núcleo geométrico | `01-kernel-geometrico.md` | SoA entregue; half-edge especificado W3 |
| 2. Grafo procedural (DAG) | `02-grafo-procedural-dag.md` | **entregue** |
| 3. Viewport PBR + shaders | `03-viewport-pbr-shaders.md` | **entregue** (IBL/picking especificados W3) |
| 4. I/O + LODs | `04-pipeline-io-lods.md` | glTF **entregue**; FBX W4 |
| 5. IA 3D + extensibilidade | `05-ia3d-extensibilidade-rag.md` | RAG **entregue**; plugins/adapter W3-W4 |
| 6. Plano + aceite | `06-plano-implementacao-aceite.md` | harness + roadmap |
| 7. Fusão tri-nuclear | `07-fusao-trinuclear.md` | RE contextualizada |
| 8. Forge3D Studio (R4) | `08-studio.md` | **entregue** — skills + 3 servidores MCP + auditor G100 + gate próprio |
| 9. Forge Cinematics (extensão futura) | `09-cinematics.md` | **planejado (R7)** — Movie Render Queue · UE5; a Studio segue focada em ativos 3D → UE5 |
| 10. ForgeOpt (otimizações) | `10-otimizacoes.md` | **entregue (R8)** — O1–O6 end to end · gate `forgeopt:validate` 10/10 · 155 testes |
| 11. ForgeNet replay global | `11-forgenet-replay.md` | **entregue (TICK 10)** — O7 janela de replay entre nós (FTOK pago 1× na frota) · gate `forgenet:validate` 8/8 · 165 testes |

## Prova de conceito executável (W2)

```bash
cargo test                # 26 testes verdes (kernel, I/O, gate, RAG)
cargo run --release -p shader_gate -- shaders --profile=mobile   # gate CI/CD
cargo run --release -p glb_export --bin smoke -- --out examples   # 12 checks
cargo run --release -p glb_export --bin stress                   # 5 seções
python3 tools/e2e_harness.py --out panel/status.json             # harness completo
cargo run -p viewport_wgpu   # viewport PBR + painel egui (desktop)
```

## Linhagem

- **W1 — ZFORGE 3D** (`apps/zforge_node`): protótipo Node zero-deps com
  kernel + PBR presets + texturizer PNG/ORM + animação + MCP (8 tools) +
  RAG 384d + 77 testes. O snaptrap T08 de Priadus é o asset de referência.
- **W2 — Forge3D-rs** (este monorepo): produção Rust/WebGPU publicada no
  GitHub (CI ativo com os mesmos gates do harness local).
