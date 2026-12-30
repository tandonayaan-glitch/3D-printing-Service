#!/usr/bin/env bash
# Remove the gateway service and program. Also remove it in A1 Studio to revoke its token.
set -euo pipefail
HOME_DIR="${A1GW_HOME:-$HOME/.a1studio-gateway}"
if command -v systemctl >/dev/null; then
  systemctl --user disable --now a1gateway 2>/dev/null || true
  rm -f "$HOME/.config/systemd/user/a1gateway.service"
  systemctl --user daemon-reload 2>/dev/null || true
fi
rm -f "$HOME/.local/bin/a1gateway"
read -r -p "Also delete the settings and stored access code in $HOME_DIR? [y/N] " answer
if [ "${answer,,}" = "y" ]; then rm -rf "$HOME_DIR"; else rm -rf "$HOME_DIR/venv"; fi
echo "Removed."
