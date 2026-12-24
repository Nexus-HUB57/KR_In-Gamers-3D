# Governança do loop autônomo — via PR, sem matar o loop

Decisão de Lucas (2026-12-24): *"não matar o loop 🙏🏻 mas mantém esse controle
necessário ... Via Pr"*. Repo segue público MIT até escalar; direção da frente
com Ben57 AI.

## O que mudou

Antes: 9 workflows agendados commitavam o estado **direto na main**, sem CI no
head (auditoria 2026-12-24: 85 de 100 commits recentes de bot; 27 commits
diretos após a PR #21, 15 sem check-runs; main sem proteção).

Agora, sem desligar nenhum schedule e sem tocar nos claims do BAIT:

| Workflow | Cron (inalterado) | Estado persistido |
|---|---|---|
| agentic-heartbeat | `*/30 * * * *` | `.forge/heartbeat.json` |
| agentic-relay | `15 * * * *` | `.forge/relay-plan.json` |
| agentic-sdk-e2e | `5 * * * *` | `.forge/e2e-live.json`, `.forge/asset.glb` |
| bait-treasury | `10,40 * * * *` | `.forge/bait-ledger.json`, `.forge/btc-fallback.json` |
| brain-reexplora | `23 6 * * *` | `data/brain/state.json`, `.forge/brain.json` |
| fabric-rebalance | `20 * * * *` | `.forge/fabric.json` |
| forgenet-e2e | `50 */6 * * *` | `.forge/forgenet-e2e.json` |
| forgenet-tick | `*/15 * * * *` | `.forge/ledger-state.json` |
| lora-tor-sync | `0 */2 * * *` | `.forge/router-sync.json` |

`chain-perpetuo` já era somente leitura/dispatch e não muda. `ci.yml` ganhou
`workflow_dispatch` para o gates rodar na branch do tick.

## Como cada tick persiste (`scripts/loop-pr-persist.sh`)

1. Commita o estado numa branch `loop/<slug>-<run_id>-<attempt>`.
2. Abre PR para a main — trilha auditável de cada tick.
3. Dispara o CI `Forge3D gates` na branch. (PR aberto com `GITHUB_TOKEN` não
   dispara `pull_request` por regra anti-recursão do GitHub;
   `workflow_dispatch` é a exceção documentada — por isso o dispatch explícito.)
4. Espera o `gates` fechar **verde** no head (medido em 2026-12-24: 1,5–3,1 min
   por run, cabe no tick mais curto, de 15 min).
5. Só então mergeia (squash) e apaga a branch — dentro do próprio job, então o
   próximo tick parte da main atualizada (o ledger append-only não perde âncora).
6. Se o CI falhar, a PR fica **aberta para o Lucas** e o job falha visível.
   Estado quebrado não entra na main em silêncio.

Guarda no CI: `test/loop-governanca.test.mjs` reprova se qualquer workflow
voltar a dar `git push origin main`, perder o schedule ou persistir fora do PR.

## Custo honesto

Somados, os ticks geram até ~281 PRs/dia (a maioria mergeada e fechada em
minutos pelo próprio tick). É o preço de estado-em-git com auditoria por tick.
Se o volume incomodar, a evolução é consolidar telemetria (heartbeat/relay/
fabric/router) em persistência menos frequente ou artefatos — decisão futura de
Lucas, sem mexer no ledger do BAIT sem desenho próprio.

## Branch protection — ativar DEPOIS do merge desta PR

Não foi ativada antes porque, com os workflows antigos ainda na main, ela
quebraria o loop que Lucas mandou manter vivo. Com esta PR mergeada, ativar em
**Settings → Branches → Add branch protection rule** para `main`:

- ✅ Require a pull request before merging (approvals: **0** — PR de tick
  mergeia com CI verde; PR humana Lucas mergeia)
- ✅ Require status checks to pass before merging → check **`gates`**
- ⬜ Require branches to be up to date (NÃO marcar: ticks concorrentes de
  workflows distintos ficariam presos atrás da main)
- ✅ Block force pushes · ✅ Restrict deletions
- ⬜ Do not allow bypassing (deixar desmarcado por ora: Lucas mantém saída de
  emergência como admin; o bot não tem bypass)

Opcional: Settings → General → Pull Requests → ✅ Allow auto-merge (hoje
desligado; o tick mergeia após esperar o CI, então não é requisito).
