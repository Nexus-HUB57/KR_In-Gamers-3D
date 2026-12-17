# Harness de Engenharia (gates executáveis)

> Playbook executável — a MESMA sequência roda localmente e no GitHub
> Actions (`.github/workflows/ci.yml`). Qualquer gate vermelho = build falha.
> Executor consolidado: `python3 tools/e2e_harness.py --out panel/status.json`.

## Ordem dos gates

| # | Gate | Comando | Critério de aceite |
|---|---|---|---|
| 1 | Build núcleo | `cargo build` (default-members) | 0 erros |
| 2 | Testes unit+integração | `cargo test` | **26 passed / 0 failed** |
| 3 | Shaders desktop | `cargo run --release -p shader_gate -- shaders --profile=desktop` | 2/2 [OK] |
| 4 | Shaders mobile | `cargo run --release -p shader_gate -- shaders --profile=mobile` | 2/2 [OK] (≤16 bindings, ≤256 inv, ≤2048 expr) |
| 5 | Smoke e2e | `cargo run --release -p glb_export --bin smoke -- --out examples` | **12/12 PASS** (round-trip bit a bit, LODs, determinismo) |
| 6 | Stress release | `cargo run --release -p glb_export --bin stress -- --out reports/stress_report.json` | 5/5 PASS + relatório JSON |
| 7 | RAG index | `cargo run -p rag_kernel --bin index -- --out rag_index.json` | chunks > 100, determinístico |
| 8 | RAG query | `cargo run -p rag_kernel --bin query -- "ORM metallic roughness"` | top-1 = doc de ORM |
| 9 | Nomenclatura | `python3 tools/test_naming_rules.py` | 100% asserts |
| 10 | W1 lineage | `node --test apps/zforge_node/tests/` | ≥1 teste verde — hoje 0 versionados: gate VERMELHO honesto até `tests/` entrar no repo; fora do CI (`--skip 10`) |
| 11 | Workspace completo | `cargo build --workspace --all` | viewport compila — prova local; fora do CI (`--skip 11`, runner sem libs gráficas) |
| 12 | Status | harness escreve `panel/status.json` | painel Sandbox+Preview atualizado |

## Regras do harness

- Gates 1–8 **determinísticos** (mesma árvore → mesmo resultado); gates de
  tempo (stress) reportam números, mas só falham por violação de contrato.
- Nenhuma dependência de rede no CI além de crates.io (RAG/adapter neural
  ficam desabilitados — ver `blueprint/05`).
- Exit codes: 0 = todos verdes; 1 = qualquer vermelho (falha o pipeline).
- Artefatos versionáveis: `reports/stress_report.json`, `panel/status.json`,
  `rag_index.json` (regeneráveis — `examples/*.glb` e índices são gitignored).

- CI roda os gates 1–9 via harness (`--skip 10,11`) e publica o
  `panel/status.json` gerado como artefato. Número de painel sem
  `status.json` versionado/gerado pelo harness é narrativa, não prova.
- Gate com 0 testes executados é FAIL, nunca PASS (corrigido 2026-12-17:
  W1 passava com `node --test` vazio).
