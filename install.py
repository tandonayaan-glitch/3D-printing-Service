#!/usr/bin/env python3
"""One-command setup for A1 Studio (Linux, macOS, Windows).

    python3 install.py          install everything and build the web interface
    python3 install.py --dev    also install test tools

Safe to run again after updating: it reuses the virtual environment and never
touches your data directory.
"""
from __future__ import annotations

import argparse
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
VENV = ROOT / ".venv"
FRONTEND = ROOT / "frontend"
MIN_PYTHON = (3, 10)


def venv_python() -> Path:
    return VENV / ("Scripts/python.exe" if os.name == "nt" else "bin/python")


def fail(message: str) -> None:
    sys.exit(f"\nSetup failed: {message}")


def run(command: list, **kwargs) -> None:
    print("  $", " ".join(str(c) for c in command))
    if subprocess.run(command, **kwargs).returncode:
        fail(f"command exited with an error: {' '.join(str(c) for c in command)}")


def check_node() -> str:
    npm = shutil.which("npm")
    node = shutil.which("node")
    if not npm or not node:
        fail("Node.js is required (version 22.12 or newer): https://nodejs.org/")
    version = subprocess.run([node, "--version"], capture_output=True, text=True).stdout.strip()
    match = re.match(r"v(\d+)\.(\d+)", version)
    parts = (int(match.group(1)), int(match.group(2))) if match else (0, 0)
    if not (parts >= (22, 12) or (parts[0] == 20 and parts[1] >= 19)):
        fail(f"Node.js {version} is too old; install 22.12 or newer")
    return npm


def main() -> None:
    parser = argparse.ArgumentParser(description="Install A1 Studio")
    parser.add_argument("--dev", action="store_true", help="include test dependencies")
    args = parser.parse_args()
    if sys.version_info < MIN_PYTHON:
        fail(f"Python {MIN_PYTHON[0]}.{MIN_PYTHON[1]} or newer is required")
    npm = check_node()

    print("\n[1/3] Python environment")
    if not venv_python().exists():
        run([sys.executable, "-m", "venv", VENV])
    requirements = "requirements-dev.txt" if args.dev else "requirements.txt"
    run([venv_python(), "-m", "pip", "install", "--disable-pip-version-check", "-q",
         "-r", ROOT / "backend" / requirements])

    print("\n[2/3] Web interface dependencies")
    run([npm, "ci", "--no-audit", "--no-fund"], cwd=FRONTEND)

    print("\n[3/3] Building the web interface")
    run([npm, "run", "build"], cwd=FRONTEND)

    python = "python" if os.name == "nt" else "python3"
    print(f"""
A1 Studio is installed.

  Start on this computer only:       {python} run.py
  Also allow devices on your LAN:    {python} run.py --lan

Then open http://localhost:8000 and create your administrator account.
""")


if __name__ == "__main__":
    main()
