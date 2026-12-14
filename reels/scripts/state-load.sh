#!/usr/bin/env bash
# Pull history.json from the `reels-state` branch (keeps main's history clean and avoids re-triggering CI).
set -euo pipefail
mkdir -p reels/state
if git ls-remote --exit-code --heads origin reels-state >/dev/null 2>&1; then
  git fetch --quiet origin reels-state
  git show origin/reels-state:history.json > reels/state/history.json 2>/dev/null || echo '[]' > reels/state/history.json
else
  echo '[]' > reels/state/history.json
fi
echo "state loaded: $(wc -c < reels/state/history.json) bytes"
