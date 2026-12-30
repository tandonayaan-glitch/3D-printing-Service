"""Allowlist and risk classification for console G-code.

Anything not listed is blocked. "safe" runs immediately, "caution" needs
confirmation, "motion"/"extrude" additionally need the same interlocks as the
control panels, and "blocked" can never be sent.
"""
from __future__ import annotations

import re

from .printer import model

MAX_LINES = 20
_WORD = re.compile(r"([A-Z])(-?(?:\d+(?:\.\d+)?|\.\d+))?")

SAFE = {"M400", "G90", "G91", "M82", "M83", "M73.2", "M1006"}
CAUTION = {"M104", "M140", "M106", "M107", "M220", "M221", "G92", "M1002"}
MOTION = {"G0", "G1", "G28"}

BLOCKED_REASONS = {
    "M302": "disables cold-extrusion protection",
    "M500": "writes settings to flash", "M502": "resets stored settings",
    "M92": "changes motor steps", "M906": "changes motor current", "M17": "changes motor current",
    "M201": "changes acceleration limits", "M203": "changes speed limits",
    "M204": "changes acceleration", "M205": "changes jerk limits",
    "M303": "PID tuning drives the heaters unattended", "M997": "firmware update",
    "M109": "blocks until heated; use M104", "M190": "blocks until heated; use M140",
}


def _words(line: str) -> tuple[str, dict[str, float | None]]:
    head, _, rest = line.partition(" ")
    if head == "M1002":
        return head, {}
    args: dict[str, float | None] = {}
    rest = rest.replace(" ", "")
    position = 0
    for match in _WORD.finditer(rest):
        if match.start() != position:
            raise ValueError(f"Cannot parse parameters: {rest!r}")
        position = match.end()
        args[match.group(1)] = float(match.group(2)) if match.group(2) else None
    if position != len(rest):
        raise ValueError(f"Cannot parse parameters: {rest!r}")
    return head, args


def classify_line(line: str) -> tuple[str, str]:
    """Return (risk, explanation) for one command."""
    line = line.split(";")[0].strip().upper()
    if not line:
        return "safe", "comment"
    if not line.isascii() or not line.isprintable():
        return "blocked", "non-printable characters"
    try:
        code, args = _words(line)
    except ValueError as exc:
        return "blocked", str(exc)
    if code in BLOCKED_REASONS:
        return "blocked", BLOCKED_REASONS[code]
    if code == "M211":
        if not args or set(args) <= {"S", "R"} and all(v is None for v in args.values()):
            return "safe", "save/restore soft-endstop state"
        if all(args.get(a) == 1 for a in args) and set(args) <= {"X", "Y", "Z"}:
            return "safe", "enables soft endstops"
        return "blocked", "disables soft endstops"
    if code == "M1002":
        if line in ("M1002 PUSH_REF_MODE", "M1002 POP_REF_MODE"):
            return "safe", "save/restore positioning mode"
        return "blocked", "undocumented Bambu macro"
    if code == "G92" and set(args) != {"E"}:
        # Redefining X/Y/Z would let later moves run past the soft endstops.
        return "blocked", "G92 may only reset the extruder (G92 E0)"
    if code in ("M104", "M140"):
        limit = model.NOZZLE_MAX if code == "M104" else model.BED_MAX
        value = args.get("S")
        if value is None or not 0 <= value <= limit or set(args) != {"S"}:
            return "blocked", f"needs S between 0 and {limit}"
        return "caution", "changes a heater target"
    if code in ("M220", "M221"):
        value = args.get("S")
        if value is None or not 50 <= value <= 166:
            return "blocked", "needs S between 50 and 166"
        return "caution", "changes speed or flow (unverified on A1)"
    if code in MOTION:
        for axis, limit in (("X", 256), ("Y", 256), ("Z", 256), ("E", 100)):
            value = args.get(axis)
            if value is not None and abs(float(value)) > limit:
                return "blocked", f"{axis} beyond {limit}"
        feed = args.get("F")
        if feed is not None and not 0 < feed <= 30000:
            return "blocked", "feed rate out of range"
        if code != "G28" and "E" in args:
            return "extrude", "moves filament"
        return "motion", "moves the printer"
    if code in SAFE:
        return "safe", "no physical action"
    if code in CAUTION:
        return "caution", "affects the printer"
    return "blocked", "not on the allowlist"


ORDER = ["safe", "caution", "motion", "extrude", "blocked"]


def classify(text: str) -> dict:
    lines = [ln for ln in text.strip().splitlines() if ln.strip()]
    if not lines:
        return {"risk": "blocked", "lines": [], "reason": "Nothing to send"}
    if len(lines) > MAX_LINES:
        return {"risk": "blocked", "lines": [], "reason": f"At most {MAX_LINES} lines"}
    results = [{"line": ln.strip(), "risk": (r := classify_line(ln))[0], "note": r[1]} for ln in lines]
    worst = max(results, key=lambda r: ORDER.index(r["risk"]))
    return {"risk": worst["risk"], "lines": results, "reason": worst["note"]}
