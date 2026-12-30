#!/usr/bin/env python3
"""Start A1 Studio. Accepts the same options as `python -m a1studio`."""
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PYTHON = ROOT / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")

if not PYTHON.exists() or not (ROOT / "frontend" / "dist" / "index.html").exists():
    sys.exit("A1 Studio is not installed yet. Run:  python3 install.py")

env = {**os.environ, "PYTHONPATH": str(ROOT / "backend")}
try:
    sys.exit(subprocess.call([str(PYTHON), "-m", "a1studio", *sys.argv[1:]], env=env))
except KeyboardInterrupt:
    sys.exit(0)
