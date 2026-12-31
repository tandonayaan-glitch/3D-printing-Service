"""Where the toolhead should be. Worked out from what was sent, never measured.

The A1 reports no position. A1 Studio only knows it after commands it sent
itself, or from the last moves of a file it printed; anything else that could
move the printer makes it unknown again.
"""
from __future__ import annotations

import io
import re
import threading
import zipfile
from pathlib import Path

from .printer import model

_WORD = re.compile(r"([XYZ])(-?\d*\.?\d+)")


def _unknown() -> dict[str, float | None]:
    return {"x": None, "y": None, "z": None}


class Position:
    def __init__(self) -> None:
        self._at = _unknown()
        self._lock = threading.Lock()

    def get(self) -> dict[str, float | None]:
        with self._lock:
            return dict(self._at)

    def forget(self, axes: str = "xyz") -> None:
        with self._lock:
            for axis in axes:
                self._at[axis] = None

    def set(self, values: dict[str, float | None]) -> None:
        """Record axes moved to known coordinates; impossible ones become unknown."""
        with self._lock:
            for axis, value in values.items():
                ok = value is not None and 0 <= value <= model.BUILD_VOLUME[axis]
                self._at[axis] = round(value, 2) if ok and value is not None else None

    def shift(self, before: dict[str, float | None], axis: str, distance: float) -> None:
        """A relative move from the position held before it was sent."""
        start = before[axis]
        self.set({**before, axis: None if start is None else start + distance})


def end_of_gcode(lines) -> dict[str, float | None]:
    """The position after the last move in a file, axis by axis."""
    at = _unknown()
    relative = False
    for line in lines:
        code = line.split(";", 1)[0].strip().upper()
        if not code:
            continue
        head = code.split(None, 1)[0]
        rest = code[len(head):]
        if head in ("G90", "G91"):
            relative = head == "G91"
        elif head in ("G28", "G92", "G380"):
            # Homing, redefining or probing: the coordinates can no longer be followed.
            named = [a for a in "xyz" if a.upper() in rest]
            for axis in named or ("xyz" if head == "G28" else ""):
                at[axis] = None
        elif head in ("G0", "G1", "G2", "G3"):
            for letter, text in _WORD.findall(rest):
                axis, value = letter.lower(), float(text)
                if not relative:
                    at[axis] = value
                else:
                    start = at[axis]
                    at[axis] = None if start is None else start + value
    return at


def end_of_print(path: Path, gcode_name: str) -> dict[str, float | None]:
    with zipfile.ZipFile(path) as archive, archive.open(gcode_name) as raw:
        return end_of_gcode(io.TextIOWrapper(raw, encoding="utf-8", errors="replace"))
