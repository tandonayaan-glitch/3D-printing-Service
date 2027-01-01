"""Pushing a finished part off the bed with the toolhead.

The A1's bed moves front to back, so the toolhead is lowered behind the part and
the bed carries the part into it. EXPERIMENTAL: never tried on a real A1, and
a part that stays stuck can strain belts, skip steps or damage the toolhead.
"""
from __future__ import annotations

import math

from .errors import Refused
from .printer import commands

STYLES = ("short", "tall", "unsure")
MIN_HEIGHT, MAX_HEIGHT = 1.0, 200.0
SHORT_MAX = 30.0
MAX_BED_TEMP = 30.0           # PLA and PETG let go of the textured plate when cold
LANES = (28.0, 68.0, 108.0, 148.0, 188.0, 228.0)
LANE_WIDTH = 40.0             # how much the toolhead reliably sweeps in one pass
# Every clear first rises to Z 245, then goes to X 0, Y 255 (bed forward).
START_X, START_Y, START_Z = 0.0, 255.0, 245.0
BACK, FRONT = START_Y, 0.0
BACK_MARGIN = 20.0            # a part this close to the back edge cannot be got behind
MIN_NOZZLE_Z = 2.0            # the nozzle never goes lower: it must not touch the plate
# Bambu Studio's A1 printer profile: the X rail is this far above and behind the nozzle tip.
ROD_ABOVE_NOZZLE, ROD_BEHIND_NOZZLE = 25.0, 56.5
BEST_HIT = 0.9                # high up gives the most leverage to tip the part loose
CLEARANCE = 15.0
PUSH_FEED, TRAVEL_FEED, Z_FEED = 1200, 4000, 600
SLOW_PUSH_FEED = 600          # when the height is not known


def lanes_over(x_from: float, x_to: float) -> tuple[float, ...]:
    """Toolhead passes covering just the part: one through its middle if it is narrow."""
    width = x_to - x_from
    count = max(1, math.ceil(width / LANE_WIDTH))
    return tuple(round(x_from + width * (n + 0.5) / count, 1) for n in range(count))


def plan(height: float, style: str, dry_run: bool = False, hit: float | None = None,
         area: dict | None = None) -> dict:
    """All start at X 0, Y 255, Z 245. short: the toolhead sweeps low in lanes. tall: come
    down at X 0 so the whole X rail meets the part near its top. unsure: the height is
    not known, so sweep the whole bed low and slowly, moving across only at Z 245."""
    if style not in STYLES:
        raise Refused("Choose short, tall or not sure")
    if style == "unsure":
        height, hit, area = 0.0, None, None
    elif not MIN_HEIGHT <= height <= MAX_HEIGHT:
        raise Refused(f"Model height must be {MIN_HEIGHT:g}-{MAX_HEIGHT:g} mm")
    if style == "short" and height > SHORT_MAX:
        raise Refused(f"Short clear is for models up to {SHORT_MAX:g} mm; use Tall clear")
    if style == "tall" and height <= SHORT_MAX:
        raise Refused(f"Tall clear is for models over {SHORT_MAX:g} mm; use Short clear")
    above = START_Z if style == "unsure" else round(height + CLEARANCE, 1)
    clear = START_Z if style == "tall" else above
    push_feed = PUSH_FEED
    lanes: tuple[float, ...]
    if area and style == "tall" and area["y_to"] <= ROD_BEHIND_NOZZLE:
        raise Refused(f"The part ends {area['y_to']:g} mm from the front; the rail only reaches beyond {ROD_BEHIND_NOZZLE:g} mm")
    if area and style == "short" and area["y_to"] > BACK - BACK_MARGIN:
        raise Refused("The part reaches too close to the back edge to get behind it")
    if style == "tall":
        lowest = round(max(ROD_ABOVE_NOZZLE + 2, height * 0.5), 1)
        highest = round(height - 2, 1)
        hit = round(height * BEST_HIT, 1) if hit is None else round(hit, 1)
        if not lowest <= hit <= highest:
            raise Refused(f"For a {height:g} mm model the rail can hit between {lowest:g} and {highest:g} mm")
        lanes = (START_X,)
        push = round(hit - ROD_ABOVE_NOZZLE, 1)
    elif style == "unsure":
        lanes, push_feed = LANES, SLOW_PUSH_FEED
        push = hit = MIN_NOZZLE_Z
    else:
        if hit is not None:
            raise Refused("Short clear chooses the push height itself")
        lanes = lanes_over(area["x_from"], area["x_to"]) if area else LANES
        push = hit = round(max(MIN_NOZZLE_Z, min(height * 0.3, 10.0)), 1)
    # A dry run follows the same path entirely above the part, touching nothing.
    level = above if dry_run else push
    blocks = []
    for n, x in enumerate(lanes):
        # Straight up first, so nothing is hit on the way to the start position.
        lines = [f"G1 Z{START_Z:g} F{Z_FEED}", f"G1 X{START_X:g} Y{START_Y:g} F{TRAVEL_FEED}"] if n == 0 \
            else [f"G1 Z{clear:g} F{Z_FEED}"]
        if n or x != START_X:
            lines.append(f"G1 X{x:g} Y{BACK:g} F{TRAVEL_FEED}")
        lines += [f"G1 Z{level:g} F{Z_FEED}", f"G1 Y{FRONT:g} F{push_feed}", f"G1 Z{clear:g} F{Z_FEED}"]
        blocks.append(commands._guarded_motion("G90\n" + "\n".join(lines)))
    travel = len(lanes) * (BACK - FRONT)
    climb = 2 * START_Z + len(lanes) * 2 * clear
    seconds = travel / (push_feed / 60) + travel / (TRAVEL_FEED / 60) + climb / (Z_FEED / 60) + 10
    return {"height": height, "style": style, "dry_run": dry_run, "clear_z": clear, "push_z": level,
            "hit": hit, "lanes": list(lanes), "seconds": round(seconds), "blocks": blocks}
