#!/usr/bin/env bash
# Governança do loop (decisão de Lucas, 2026-12-24): o loop NÃO morre e os
# schedules NÃO mudam — mas nenhum tick commita direto na main. Cada tick:
#   1. commita o estado numa branch loop/<slug>-<run>
#   2. abre PR para a main (trilha auditável)
#   3. dispara o CI "Forge3D gates" na branch (PR aberto com GITHUB_TOKEN não
#      dispara pull_request por regra anti-recursão do GitHub; workflow_dispatch
#      é a exceção documentada)
#   4. espera o gates fechar VERDE no head da PR
#   5. só então mergeia (squash, --match-head-commit no head validado)
#      e apaga a branch — head trocado depois do CI verde nunca mergeia
# Se o CI falhar, a PR fica aberta para o Lucas e o job falha visível — estado
# quebrado nunca entra na main em silêncio. O job espera o merge dentro do
# próprio tick (concurrency por workflow já enfileira os ticks), então o
# próximo tick parte da main atualizada — inclusive o ledger append-only.
set -euo pipefail

slug="$1"; bot="$2"; message="$3"; shift 3
files=("$@")

git config user.name "$bot"
git config user.email "actions@users.noreply.github.com"
git add "${files[@]}"
if git diff --cached --quiet; then
  echo "[loop-pr] $slug: sem mudança de estado — nenhum PR necessário"
  exit 0
fi

branch="loop/${slug}-${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-1}"
git checkout -b "$branch"
git commit -m "$message"
head_sha="$(git rev-parse HEAD)"
git push origin "$branch"

if ! gh pr create --base main --head "$branch" --title "$message" \
  --body "Tick autônomo do loop Forge3D ($slug), governança via PR (decisão de Lucas, 2026-12-24): schedule inalterado, estado só entra na main com o CI \`gates\` verde no head. Merge automático pelo próprio tick após o CI; se o CI falhar, esta PR fica aberta para decisão humana. Ver docs/GOVERNANCA_LOOP.md."; then
  echo "[loop-pr] $slug: FALHA ao criar PR (branch $branch preservada). Causa provável: Settings > Actions > General > 'Allow GitHub Actions to create and approve pull requests' desligado (can_approve_pull_request_reviews=false) — habilitar é decisão do Lucas. Estado NÃO entrou na main; próximo tick reconcilia da fonte (ex.: mainnet BAIT)." >&2
  exit 1
fi

gh workflow run ci.yml --ref "$branch"

run_id=""
for _ in $(seq 1 30); do
  run_id="$(gh run list --workflow ci.yml --branch "$branch" --event workflow_dispatch --limit 1 --json databaseId --jq '.[0].databaseId // empty')"
  [ -n "$run_id" ] && break
  sleep 5
done
if [ -z "$run_id" ]; then
  echo "[loop-pr] $slug: CI não apareceu para $branch — PR deixada aberta" >&2
  exit 1
fi

echo "[loop-pr] $slug: aguardando gates (run $run_id) em $branch"
timeout 2400 gh run watch "$run_id" --exit-status --interval 15

for i in $(seq 1 12); do
  # Já mergeada (ex.: delete-branch-on-merge/auto-merge agiu antes):
  # sucesso, não falha — o estado entrou na main com o gates verde.
  estado="$(gh pr view "$branch" --json state --jq '.state' 2>/dev/null || echo UNKNOWN)"
  if [ "$estado" = "MERGED" ]; then
    echo "[loop-pr] $slug: PR já mergeada — estado na main"
    exit 0
  fi
  # Head trocado depois do CI verde: NÃO mergear o que não foi validado.
  head_atual="$(gh pr view "$branch" --json headRefOid --jq '.headRefOid' 2>/dev/null || echo "")"
  if [ -n "$head_atual" ] && [ "$head_atual" != "$head_sha" ]; then
    echo "[loop-pr] $slug: head da PR mudou ($head_sha -> $head_atual) após o gates verde — merge recusado, PR deixada aberta para o Lucas" >&2
    exit 1
  fi
  if gh pr merge "$branch" --squash --delete-branch --match-head-commit "$head_sha"; then
    echo "[loop-pr] $slug: gates verde, PR mergeada no head validado, branch apagada"
    exit 0
  fi
  echo "[loop-pr] $slug: merge ainda não liberado (tentativa $i/12)"
  sleep 15
done
echo "[loop-pr] $slug: merge não concluído — PR deixada aberta para o Lucas" >&2
exit 1
