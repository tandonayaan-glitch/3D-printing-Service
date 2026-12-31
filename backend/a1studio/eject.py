"""Pushing a finished part off the bed with the toolhead.

The A1's bed moves front to back, so the toolhead is lowered behind the part and
the bed carries the part into it. EXPERIMENTAL: never tried on a real A1, and
a part that stays stuck can strain belts, skip steps or damage the toolhead.
"""
from __future__ import annotations

from .errors import Refused
from .printer import commands

STYLES = ("short", "tall")
MIN_HEIGHT, MAX_HEIGHT = 1.0, 200.0
SHORT_MAX = 30.0
MAX_BED_TEMP = 30.0           # PLA and PETG let go of the textured plate when cold
LANES = (28.0, 68.0, 108.0, 148.0, 188.0, 228.0)
BACK, FRONT = 250.0, 2.0
CLEARANCE = 15.0
PUSH_FEED, TRAVEL_FEED, Z_FEED = 1200, 4000, 600


def plan(height: float, style: str, dry_run: bool = False) -> dict:
    if style not in STYLES:
        raise Refused("Choose short or tall")
    if not MIN_HEIGHT <= height <= MAX_HEIGHT:
        raise Refused(f"Model height must be {MIN_HEIGHT:g}-{MAX_HEIGHT:g} mm")
    if style == "short" and height > SHORT_MAX:
        raise Refused(f"Short clear is for models up to {SHORT_MAX:g} mm; use Tall clear")
    if style == "tall" and height <= SHORT_MAX:
        raise Refused(f"Tall clear is for models over {SHORT_MAX:g} mm; use Short clear")
    clear = round(height + CLEARANCE, 1)
    # Low down: pushing near the top is what tips a part over and leaves it behind.
    push = round(max(1.0, min(height * 0.3, 10.0) if style == "short" else height * 0.25), 1)
    # A dry run follows the same path entirely above the part, touching nothing.
    level = clear if dry_run else push
    blocks = []
    for x in LANES:
        lines = [f"G1 Z{clear:g} F{Z_FEED}", f"G1 X{x:g} Y{BACK:g} F{TRAVEL_FEED}", f"G1 Z{level:g} F{Z_FEED}",
                 f"G1 Y{FRONT:g} F{PUSH_FEED}", f"G1 Z{clear:g} F{Z_FEED}"]
        blocks.append(commands._guarded_motion("G90\n" + "\n".join(lines)))
    travel = len(LANES) * (BACK - FRONT)
    seconds = travel / (PUSH_FEED / 60) + travel / (TRAVEL_FEED / 60) + len(LANES) * 3 * clear / (Z_FEED / 60) + 10
    return {"height": height, "style": style, "dry_run": dry_run, "clear_z": clear, "push_z": level,
            "lanes": list(LANES), "seconds": round(seconds), "blocks": blocks}
