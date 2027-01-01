#!/data/data/com.termux/files/usr/bin/bash
# Run the whole of A1 Studio (queue included) on an Android phone in Termux.
# NOT YET TRIED ON A PHONE. It writes only inside this copy of the project,
# $PREFIX/bin/a1studio-start and ~/.termux/boot/a1studio.
set -euo pipefail
[ -n "${PREFIX:-}" ] && [ -d "$PREFIX" ] || { echo "Run this inside Termux"; exit 1; }
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

# Several packages have no ready-made Android build, so compilers are needed.
pkg install -y python python-cryptography rust clang make libffi openssl
[ -x "$REPO/.venv/bin/python" ] || python -m venv --system-site-packages "$REPO/.venv"
export ANDROID_API_LEVEL="$(getprop ro.build.version.sdk)"
echo "Installing Python packages. The first time can take a long while."
"$REPO/.venv/bin/python" -m pip install --disable-pip-version-check -r "$REPO/backend/requirements.txt"

if [ ! -f "$REPO/frontend/dist/index.html" ]; then
  command -v npm >/dev/null || pkg install -y nodejs
  (cd "$REPO/frontend" && npm ci --no-audit --no-fund && npm run build) || {
    echo "The web pages could not be built on this phone."
    echo "Copy the frontend/dist folder from a computer where A1 Studio is installed, then run this again."
    exit 1
  }
fi

cat > "$PREFIX/bin/a1studio-start" <<START
#!$PREFIX/bin/bash
# Keeps the phone awake and restarts A1 Studio if it stops.
termux-wake-lock 2>/dev/null || true
while true; do
  "$REPO/.venv/bin/python" "$REPO/run.py" --lan
  echo "A1 Studio stopped; restarting in 10 s (Ctrl+C twice to quit)"
  sleep 10
done
START
chmod +x "$PREFIX/bin/a1studio-start"

mkdir -p "$HOME/.termux/boot"
cat > "$HOME/.termux/boot/a1studio" <<BOOT
#!$PREFIX/bin/bash
nohup "$PREFIX/bin/a1studio-start" >"$HOME/a1studio.log" 2>&1 &
BOOT
chmod +x "$HOME/.termux/boot/a1studio"

echo
echo "Installed. Next:"
echo "  1. Set your sign-in:  \"$REPO/.venv/bin/python\" \"$REPO/run.py\" --set-account"
echo "  2. a1studio-start"
echo "  3. Keep the phone plugged in, turn off battery optimisation for Termux, and"
echo "     install the Termux:Boot app (open it once) to start after a reboot."
echo "  4. Stop A1 Studio on any other computer: only one should drive the printer."
