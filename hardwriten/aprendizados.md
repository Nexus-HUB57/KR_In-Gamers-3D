# Aprendizados da Forge

## 2026-12-17 — orçamento e caminho nativo
- Convenção dizia hero props 5–10k tris; o teto provado no moto g(100)
  com o barril forjado é ≤2.000 tris LOD0, 1 material, textura 512².
  Convenção sem prova no aparelho-alvo é chute — corrigido.
- Exportador em lote dependia de Blender, o atravessador que o KR quer
  dispensar. Caminho nativo `glb_export` vira padrão (regra 17);
  Blender fica legado para acervo antigo.
- `harness.md` prometia CI em `.github/workflows/ci.yml`, mas o arquivo
  não existia: gate prometido sem CI é promessa, não prova. Workflow
  criado rodando `cargo test` + nomenclatura a cada push/PR.
