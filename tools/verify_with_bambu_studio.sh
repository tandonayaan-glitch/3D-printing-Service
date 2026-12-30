#!/usr/bin/env bash
# Prove that painted 3MF files work in the real Bambu Studio slicer.
# Needs Docker and Node 22+. Pulls the linuxserver/bambustudio image (large) and
# runs it with networking disabled. Nothing from the image is kept in this repo.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$(mktemp -d)"; chmod 777 "$WORK"; trap 'rm -rf "$WORK"' EXIT
IMAGE="${BAMBU_IMAGE:-linuxserver/bambustudio:latest}"
docker image inspect "$IMAGE" >/dev/null 2>&1 || docker pull -q "$IMAGE"
id=$(docker create "$IMAGE"); docker cp "$id:/opt/bambustudio/resources/profiles/BBL" "$WORK/BBL"; docker rm "$id" >/dev/null
python3 -I "$ROOT/tools/bambu_profiles.py" "$WORK/BBL" "$WORK"
studio() { docker run --rm --network none -v "$WORK:/w" -w /w --entrypoint sh "$IMAGE" -c \
  "timeout 300 /opt/bambustudio/AppRun --load-settings 'machine.json;process.json' --load-filaments 'fil1.json;fil2.json' --filament-colour '#E63946;#1D4ED8' $*" >>"$WORK/studio.log" 2>&1; }
cd "$ROOT/frontend"
node --experimental-strip-types "$ROOT/tools/bambu_check.mjs" models "$WORK"
studio "--arrange 1 --export-3mf project.3mf Cube.3mf Ball.3mf"
node --experimental-strip-types "$ROOT/tools/bambu_check.mjs" paint "$WORK"
studio "--slice 0 --export-3mf sliced.gcode.3mf repainted.3mf"
PYTHONPATH="$ROOT/backend" "${PYTHON:-$ROOT/.venv/bin/python}" "$ROOT/tools/bambu_result.py" "$WORK/sliced.gcode.3mf"
