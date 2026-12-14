#!/usr/bin/env bash
set -euo pipefail
ROOT="$(pwd)"; WT="$(mktemp -d)/wt"
cleanup() { cd "$ROOT" && git worktree remove --force "$WT" >/dev/null 2>&1 || true; git worktree prune; }
trap cleanup EXIT
git config user.name "orbit-reels-bot"; git config user.email "orbit-reels-bot@users.noreply.github.com"
if git ls-remote --exit-code --heads origin reels-state >/dev/null 2>&1; then
  git fetch --quiet origin reels-state
  git worktree add --quiet -B reels-state "$WT" origin/reels-state
else
  git worktree add --quiet --detach "$WT"
  (cd "$WT" && git checkout --quiet --orphan reels-state && git rm -rfq . 2>/dev/null || true)
fi
cp "$ROOT/reels/state/history.json" "$WT/history.json"
cd "$WT"
git add history.json
if git diff --cached --quiet; then echo "state unchanged"; else
  git commit -q -m "reels state $(date -u +%F' '%H:%M)"
  git push --quiet origin reels-state
  echo "state saved"
fi
