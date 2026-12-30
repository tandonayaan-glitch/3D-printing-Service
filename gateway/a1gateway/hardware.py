from __future__ import annotations

import os
import platform
from pathlib import Path


def describe(name: str) -> dict:
    model = ""
    try:
        model = Path("/proc/device-tree/model").read_text().strip("\x00\n ")
    except OSError:
        pass
    if os.environ.get("TERMUX_VERSION") or "com.termux" in os.environ.get("PREFIX", ""):
        kind, system = "termux", "Android (Termux)"
    elif "raspberry pi" in model.lower():
        kind, system = "raspberry-pi", platform.platform()
    else:
        kind, system = "linux" if platform.system() == "Linux" else "computer", platform.platform()
    from . import VERSION

    return {"name": name, "hardware_type": kind, "hardware_model": model or platform.machine(),
            "os": system[:100], "version": VERSION}
