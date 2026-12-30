#!/usr/bin/env bash
# Install or update the A1 Studio gateway on Raspberry Pi OS, Debian, Ubuntu and similar.
set -euo pipefail
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
HOME_DIR="${A1GW_HOME:-$HOME/.a1studio-gateway}"

command -v python3 >/dev/null || { echo "Install Python first: sudo apt install python3 python3-venv"; exit 1; }
python3 -c 'import sys; sys.exit(sys.version_info < (3, 10))' || { echo "Python 3.10 or newer is required"; exit 1; }
mkdir -p "$HOME_DIR" "$HOME/.local/bin"
chmod 700 "$HOME_DIR"
python3 -m venv "$HOME_DIR/venv" || { echo "Install venv support: sudo apt install python3-venv"; exit 1; }
"$HOME_DIR/venv/bin/pip" install -q --disable-pip-version-check -r "$REPO/gateway/requirements.txt"

cat > "$HOME/.local/bin/a1gateway" <<WRAPPER
#!/usr/bin/env bash
export PYTHONPATH="$REPO/backend:$REPO/gateway"
export A1GW_HOME="$HOME_DIR"
exec "$HOME_DIR/venv/bin/python" -m a1gateway "\$@"
WRAPPER
chmod +x "$HOME/.local/bin/a1gateway"

if command -v systemctl >/dev/null && systemctl --user show-environment >/dev/null 2>&1; then
  mkdir -p "$HOME/.config/systemd/user"
  cat > "$HOME/.config/systemd/user/a1gateway.service" <<UNIT
[Unit]
Description=A1 Studio printer gateway
After=network-online.target

[Service]
ExecStart=%h/.local/bin/a1gateway run
Restart=always
RestartSec=10
NoNewPrivileges=true

[Install]
WantedBy=default.target
UNIT
  systemctl --user daemon-reload
  systemctl --user enable a1gateway >/dev/null
  loginctl enable-linger "$USER" 2>/dev/null || echo "To start at boot run: sudo loginctl enable-linger $USER"
  if [ -f "$HOME_DIR/config.json" ]; then systemctl --user restart a1gateway; fi
  SERVICE="systemctl --user start a1gateway      (logs: journalctl --user -u a1gateway -f)"
else
  SERVICE="$HOME/.local/bin/a1gateway run"
fi

echo
echo "Installed. Next:"
echo "  1. In A1 Studio open Printer Connectivity and create a pairing code."
echo "  2. $HOME/.local/bin/a1gateway setup"
echo "  3. $SERVICE"
