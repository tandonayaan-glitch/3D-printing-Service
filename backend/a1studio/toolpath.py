"""Extrusion paths from a sliced plate, for the colour preview. Read-only."""
from __future__ import annotations

import io
import math
import re
import zipfile
from pathlib import Path

MAX_SEGMENTS = 90_000
_WORD = re.compile(r"([XYZEIJ])(-?\d*\.?\d+)")


def _arc(x0, y0, x1, y1, i, j, clockwise):
    """Points along a G2/G3 arc, excluding the start."""
    cx, cy = x0 + i, y0 + j
    radius = math.hypot(i, j)
    start, end = math.atan2(y0 - cy, x0 - cx), math.atan2(y1 - cy, x1 - cx)
    sweep = (start - end) if clockwise else (end - start)
    sweep %= 2 * math.pi
    if sweep < 1e-6:
        sweep = 2 * math.pi
    steps = max(1, min(24, int(sweep * radius / 1.5) + 1))
    sign = -1 if clockwise else 1
    for n in range(1, steps):
        angle = start + sign * sweep * n / steps
        yield cx + radius * math.cos(angle), cy + radius * math.sin(angle)
    yield x1, y1


def _moves(lines):
    """Yield (tool, layer, x0, y0, x1, y1, z) for every extruding XY move after the start G-code."""
    x = y = z = e = 0.0
    relative_e, tool, layer, printing = True, 0, 0, False
    for line in lines:
        if line.startswith(";"):
            if line.startswith("; CHANGE_LAYER"):
                printing, layer = True, layer + 1
            continue
        code = line.split(";", 1)[0].strip()
        if not code:
            continue
        head = code.split(None, 1)[0]
        if head[0] == "T" and head[1:].isdigit():
            if int(head[1:]) < 16:
                tool = int(head[1:])
            continue
        if head in ("M82", "M83"):
            relative_e = head == "M83"
            continue
        if head not in ("G0", "G1", "G2", "G3", "G92"):
            continue
        # Nothing on a 256 mm printer needs larger numbers; absurd ones are ignored.
        words = {k: float(v) for k, v in _WORD.findall(code[len(head):]) if abs(float(v)) <= 100_000}
        if head == "G92":
            e = words.get("E", e)
            continue
        nx, ny, z = words.get("X", x), words.get("Y", y), words.get("Z", z)
        extrusion = 0.0
        if "E" in words:
            extrusion = words["E"] if relative_e else words["E"] - e
            e = e + words["E"] if relative_e else words["E"]
        if printing and extrusion > 0 and (nx != x or ny != y):
            if head in ("G2", "G3"):
                px, py = x, y
                for qx, qy in _arc(x, y, nx, ny, words.get("I", 0.0), words.get("J", 0.0), head == "G2"):
                    yield tool, layer, px, py, qx, qy, z
                    px, py = qx, qy
            else:
                yield tool, layer, x, y, nx, ny, z
        x, y = nx, ny


def bounds(path: Path, gcode_name: str) -> dict | None:
    """The area of the bed the part covers, from its extruding moves."""
    low_x = low_y = math.inf
    high_x = high_y = -math.inf
    with zipfile.ZipFile(path) as archive, archive.open(gcode_name) as raw:
        for _, _, x0, y0, x1, y1, _ in _moves(io.TextIOWrapper(raw, encoding="utf-8", errors="replace")):
            low_x, high_x = min(low_x, x0, x1), max(high_x, x0, x1)
            low_y, high_y = min(low_y, y0, y1), max(high_y, y0, y1)
    if not (0 <= low_x <= high_x <= 256 and 0 <= low_y <= high_y <= 256):
        return None
    return {"x_from": round(low_x, 1), "x_to": round(high_x, 1), "y_from": round(low_y, 1), "y_to": round(high_y, 1)}


def extract(path: Path, gcode_name: str, limit: int = MAX_SEGMENTS) -> dict:
    """Segments grouped by tool. Large prints keep every n-th layer."""
    def read():
        with zipfile.ZipFile(path) as archive, archive.open(gcode_name) as raw:
            yield from io.TextIOWrapper(raw, encoding="utf-8", errors="replace")

    total, layers = 0, 0
    for move in _moves(read()):
        total, layers = total + 1, max(layers, move[1])
    step = max(1, math.ceil(total / limit))
    tools: dict[str, list[float]] = {}
    kept = 0
    for tool, layer, x0, y0, x1, y1, z in _moves(read()):
        if (layer - 1) % step and layer != layers:
            continue
        if kept >= limit:
            break
        kept += 1
        tools.setdefault(str(tool), []).extend(round(v, 2) for v in (x0, y0, z, x1, y1, z))
    return {"tools": tools, "layers": layers, "layer_step": step, "segments": kept}
