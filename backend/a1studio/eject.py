"""Pushing a finished part off the bed with the toolhead.

The A1's bed moves front to back, so the toolhead is lowered behind the part and
the bed carries the part into it. EXPERIMENTAL: never tried on a real A1, and
a part that stays stuck can strain belts, skip steps or damage the toolhead.
"""
from __future__ import annotations

import math

from .errors import Refused
from .printer import commands

STYLES = ("short", "tall")
MIN_HEIGHT, MAX_HEIGHT = 1.0, 200.0
SHORT_MAX = 30.0
MAX_BED_TEMP = 30.0           # PLA and PETG let go of the textured plate when cold
LANES = (28.0, 68.0, 108.0, 148.0, 188.0, 228.0)
LANE_WIDTH = 40.0             # how much the toolhead reliably sweeps in one pass
BACK, FRONT = 250.0, 0.0
TALL_BACK = 256.0             # bed fully forward, so the rail starts clear of the part
TALL_TRAVEL_Z = 250.0         # tall clear moves sideways only up here, above any part
# Bambu Studio's A1 printer profile: the X rail is this far above and behind the nozzle tip.
ROD_ABOVE_NOZZLE, ROD_BEHIND_NOZZLE = 25.0, 56.5
BEST_HIT = 0.9                # high up gives the most leverage to tip the part loose
CLEARANCE = 15.0
PUSH_FEED, TRAVEL_FEED, Z_FEED = 1200, 4000, 600


def lanes_over(x_from: float, x_to: float) -> tuple[float, ...]:
    """Toolhead passes covering just the part: one through its middle if it is narrow."""
    width = x_to - x_from
    count = max(1, math.ceil(width / LANE_WIDTH))
    return tuple(round(x_from + width * (n + 0.5) / count, 1) for n in range(count))


def plan(height: float, style: str, dry_run: bool = False, hit: float | None = None,
         area: dict | None = None) -> dict:
    """short: the toolhead sweeps low in lanes. tall: rise to Z 250, go to X 0 with the
    bed fully forward, then come down so the whole X rail meets the part near its top."""
    if style not in STYLES:
        raise Refused("Choose short or tall")
    if not MIN_HEIGHT <= height <= MAX_HEIGHT:
        raise Refused(f"Model height must be {MIN_HEIGHT:g}-{MAX_HEIGHT:g} mm")
    if style == "short" and height > SHORT_MAX:
        raise Refused(f"Short clear is for models up to {SHORT_MAX:g} mm; use Tall clear")
    if style == "tall" and height <= SHORT_MAX:
        raise Refused(f"Tall clear is for models over {SHORT_MAX:g} mm; use Short clear")
    above = round(height + CLEARANCE, 1)
    clear = TALL_TRAVEL_Z if style == "tall" else above
    lanes: tuple[float, ...]
    if area and style == "tall" and area["y_to"] <= ROD_BEHIND_NOZZLE:
        raise Refused(f"The part ends {area['y_to']:g} mm from the front; the rail only reaches beyond {ROD_BEHIND_NOZZLE:g} mm")
    if area and style == "short" and area["y_to"] > BACK - 15:
        raise Refused("The part reaches too close to the back edge to get behind it")
    if style == "tall":
        lowest = round(max(ROD_ABOVE_NOZZLE + 2, height * 0.5), 1)
        highest = round(height - 2, 1)
        hit = round(height * BEST_HIT, 1) if hit is None else round(hit, 1)
        if not lowest <= hit <= highest:
            raise Refused(f"For a {height:g} mm model the rail can hit between {lowest:g} and {highest:g} mm")
        lanes, back = (0.0,), TALL_BACK
        push = round(hit - ROD_ABOVE_NOZZLE, 1)
    else:
        if hit is not None:
            raise Refused("Short clear chooses the push height itself")
        lanes, back = lanes_over(area["x_from"], area["x_to"]) if area else LANES, BACK
        push = hit = round(max(1.0, min(height * 0.3, 10.0)), 1)
    # A dry run follows the same path entirely above the part, touching nothing.
    level = above if dry_run else push
    blocks = []
    for x in lanes:
        lines = [f"G1 Z{clear:g} F{Z_FEED}", f"G1 X{x:g} Y{back:g} F{TRAVEL_FEED}", f"G1 Z{level:g} F{Z_FEED}",
                 f"G1 Y{FRONT:g} F{PUSH_FEED}", f"G1 Z{clear:g} F{Z_FEED}"]
        blocks.append(commands._guarded_motion("G90\n" + "\n".join(lines)))
    travel = len(lanes) * (back - FRONT)
    seconds = travel / (PUSH_FEED / 60) + travel / (TRAVEL_FEED / 60) + len(lanes) * 3 * clear / (Z_FEED / 60) + 10
    return {"height": height, "style": style, "dry_run": dry_run, "clear_z": clear, "push_z": level,
            "hit": hit, "lanes": list(lanes), "seconds": round(seconds), "blocks": blocks}
