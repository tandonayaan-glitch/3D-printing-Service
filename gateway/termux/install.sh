#!/data/data/com.termux/files/usr/bin/bash
# Install or update the gateway inside Termux. It only writes to ~/.a1studio-gateway,
# $PREFIX/bin/a1gateway* and ~/.termux/boot/a1gateway, so other Termux setups are untouched.
set -euo pipefail
[ -n "${PREFIX:-}" ] && [ -d "$PREFIX" ] || { echo "Run this inside Termux"; exit 1; }
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
HOME_DIR="$HOME/.a1studio-gateway"

command -v python >/dev/null || pkg install -y python
mkdir -p "$HOME_DIR" && chmod 700 "$HOME_DIR"
python -m venv "$HOME_DIR/venv"
"$HOME_DIR/venv/bin/pip" install -q --disable-pip-version-check -r "$REPO/gateway/requirements.txt"

cat > "$PREFIX/bin/a1gateway" <<WRAPPER
#!$PREFIX/bin/bash
export PYTHONPATH="$REPO/backend:$REPO/gateway"
export A1GW_HOME="$HOME_DIR"
exec "$HOME_DIR/venv/bin/python" -m a1gateway "\$@"
WRAPPER
chmod +x "$PREFIX/bin/a1gateway"

# Keeps the CPU awake and restarts the gateway if it stops.
cat > "$PREFIX/bin/a1gateway-start" <<START
#!$PREFIX/bin/bash
termux-wake-lock 2>/dev/null || true
while true; do
  a1gateway run --log-file
  echo "Gateway stopped; restarting in 10 s (Ctrl+C twice to quit)"
  sleep 10
done
START
chmod +x "$PREFIX/bin/a1gateway-start"

mkdir -p "$HOME/.termux/boot"
cat > "$HOME/.termux/boot/a1gateway" <<BOOT
#!$PREFIX/bin/bash
[ -f "$HOME_DIR/config.json" ] && nohup "$PREFIX/bin/a1gateway-start" >/dev/null 2>&1 &
BOOT
chmod +x "$HOME/.termux/boot/a1gateway"

echo
echo "Installed. Next:"
echo "  1. In A1 Studio open Printer Connectivity and create a pairing code."
echo "  2. a1gateway setup"
echo "  3. a1gateway-start"
echo
echo "For Android: disable battery optimisation for Termux, and install the"
echo "Termux:Boot app (and open it once) if the gateway should start after a reboot."
