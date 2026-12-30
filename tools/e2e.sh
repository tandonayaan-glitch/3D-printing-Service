#!/usr/bin/env bash
# Run the browser walkthrough on a throwaway server. Needs a built frontend and Playwright.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DATA="$(mktemp -d)"; SHOTS="${1:-$DATA/shots}"; PORT="${PORT:-8768}"
A1STUDIO_DATA_DIR="$DATA" PYTHONPATH="$ROOT/backend" "${PYTHON:-$ROOT/.venv/bin/python}" -m a1studio --port "$PORT" >"$DATA/server.log" 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null || true' EXIT
for _ in $(seq 50); do curl -sf "http://127.0.0.1:$PORT/api/auth/state" >/dev/null && break; sleep 0.2; done
node "$ROOT/frontend/e2e/walkthrough.cjs" "http://127.0.0.1:$PORT" "$SHOTS"
