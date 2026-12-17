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

## 2026-12-17 — painel: número sem status gerado é narrativa
- Painel publicado mostrava 419 MB/s, 206 chunks RAG e 77 testes W1,
  mas `panel/status.json` não era versionado e `apps/zforge_node/tests/`
  não existe no repo: foto de execução local, não prova auditável.
- Harness rodado de verdade (461s): 10/11 gates — build, 26 testes,
  shader desktop+mobile, smoke 14, stress 340 MB/s, RAG 160 chunks/27
  arquivos, naming 21, viewport compila; gate 10 W1 VERMELHO honesto
  (0 testes versionados; antes passava com `node --test` vazio — gate
  com 0 testes é FAIL, nunca PASS).
- `panel/status.json` real versionado; CI roda gates 1–9 via harness
  (`--skip 10,11` declarados: W1 sem testes no repo, viewport sem libs
  gráficas no runner) e publica o status gerado como artefato.
- Blueprint 01–07 e W1 77 testes marcados como desenho/execução local,
  não conteúdo do repo. Só o blueprint/00 está versionado.
