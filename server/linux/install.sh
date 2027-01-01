#!/usr/bin/env bash
# Run the whole of A1 Studio (queue included) on a Raspberry Pi or other Linux box.
# Safe to run again after `git pull`. Your data directory is never touched.
set -euo pipefail
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

command -v python3 >/dev/null || { echo "Install Python first: sudo apt install python3 python3-venv"; exit 1; }
python3 -c 'import sys; sys.exit(sys.version_info < (3, 10))' || { echo "Python 3.10 or newer is required"; exit 1; }
[ -x "$REPO/.venv/bin/python" ] || python3 -m venv "$REPO/.venv" || { echo "Install venv support: sudo apt install python3-venv"; exit 1; }
"$REPO/.venv/bin/python" -m pip install -q --disable-pip-version-check -r "$REPO/backend/requirements.txt"

# The web pages need a recent Node.js to build; ones copied from another computer work too.
if command -v node >/dev/null && node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit((a>22||(a===22&&b>=12)||(a===20&&b>=19))?0:1)'; then
  (cd "$REPO/frontend" && npm ci --no-audit --no-fund && npm run build)
elif [ -f "$REPO/frontend/dist/index.html" ]; then
  echo "Node.js is missing or too old: keeping the web pages already in frontend/dist."
else
  echo "No web pages yet. Either install Node.js 22 or newer (https://nodejs.org/) and run this again,"
  echo "or copy the frontend/dist folder from a computer where A1 Studio is installed."
  exit 1
fi

if command -v systemctl >/dev/null && systemctl --user show-environment >/dev/null 2>&1; then
  mkdir -p "$HOME/.config/systemd/user"
  cat > "$HOME/.config/systemd/user/a1studio.service" <<UNIT
[Unit]
Description=A1 Studio
After=network-online.target

[Service]
ExecStart="$REPO/.venv/bin/python" "$REPO/run.py" --lan
Restart=always
RestartSec=10
NoNewPrivileges=true

[Install]
WantedBy=default.target
UNIT
  systemctl --user daemon-reload
  systemctl --user enable a1studio >/dev/null
  systemctl --user restart a1studio
  loginctl enable-linger "$USER" 2>/dev/null || echo "To start at boot run: sudo loginctl enable-linger $USER"
  echo "A1 Studio is running. Logs: journalctl --user -u a1studio -f"
else
  echo "Start it with: \"$REPO/.venv/bin/python\" \"$REPO/run.py\" --lan"
fi

echo
echo "Next:"
echo "  1. Set your sign-in:  \"$REPO/.venv/bin/python\" \"$REPO/run.py\" --set-account"
echo "  2. Open http://$(hostname).local:8000 from a device on your network."
echo "  3. Stop A1 Studio on any other computer: only one should drive the printer."
