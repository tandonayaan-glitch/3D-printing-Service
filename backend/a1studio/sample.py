"""A made-up sliced file so the simulator has something to print.

It is marked as a sample, and preflight refuses to send it to anything but the
simulator: its G-code has no homing or heating and must never run on a printer.
"""
from __future__ import annotations

import hashlib
import math
import struct
import zipfile
import zlib
from pathlib import Path

NAME = "Simulator sample - twisted vase.gcode.3mf"
LAYERS = 150
_COLOURS = ("#E63946", "#1D4ED8")


def _png(size: int = 256) -> bytes:
    """A small top-down picture of the two walls."""
    centre = size / 2
    rows = bytearray()
    for y in range(size):
        rows.append(0)
        for x in range(size):
            r = math.hypot(x - centre, y - centre)
            angle = math.atan2(y - centre, x - centre)
            outer = size * (0.36 + 0.04 * math.cos(6 * angle))
            if abs(r - outer) < size * 0.05:
                rows += b"\xe6\x39\x46\xff"
            elif abs(r - size * 0.2) < size * 0.045:
                rows += b"\x1d\x4e\xd8\xff"
            else:
                rows += b"\x00\x00\x00\x00"

    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    header = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(bytes(rows), 9)) + chunk(b"IEND", b"")


def _gcode() -> str:
    out = ["; HEADER_BLOCK_START", "; model printing time: 41m 0s; total estimated time: 48m 0s",
           f"; total layer number: {LAYERS}", "; max_z_height: 30.00", "; a1studio_sample = 1",
           "; layer_height = 0.2", "; nozzle_diameter = 0.4", "; printer_model = Bambu Lab A1", "M83"]
    for layer in range(LAYERS):
        out += ["; CHANGE_LAYER", f"G1 Z{(layer + 1) * 0.2:.2f}"]
        twist, swell = layer / 40, 5 * math.sin(layer / 30)
        for tool, radius, petals in ((0, 34 + swell, 3.0), (1, 19 + swell / 3, 0.0)):
            points = []
            for step in range(61):
                a = step / 60 * 2 * math.pi
                r = radius + petals * math.cos(6 * (a + twist))
                points.append((128 + r * math.cos(a), 128 + r * math.sin(a)))
            out += [f"T{tool}", f"G1 X{points[0][0]:.2f} Y{points[0][1]:.2f}"]
            out += [f"G1 X{x:.2f} Y{y:.2f} E0.15" for x, y in points[1:]]
    return "\n".join(out) + "\n"


def write(path: Path) -> None:
    gcode = _gcode().encode()
    filaments = "".join(
        f'<filament id="{i + 1}" type="PLA" color="{colour}" used_m="{9 - 4 * i}.2" used_g="{27 - 12 * i}.4"/>'
        for i, colour in enumerate(_COLOURS))
    info = (f'<?xml version="1.0" encoding="UTF-8"?><config><plate><metadata key="index" value="1"/>'
            f'<metadata key="printer_model_id" value="N2S"/><metadata key="nozzle_diameters" value="0.4"/>'
            f'<metadata key="prediction" value="2880"/><metadata key="weight" value="42.8"/>'
            f'<object identify_id="1" name="Outer wall"/><object identify_id="2" name="Inner wall"/>{filaments}</plate></config>')
    # A fixed timestamp keeps the bytes, and so the library entry, the same every time.
    with zipfile.ZipFile(path, "w") as archive:
        for name, data in (("Metadata/plate_1.gcode", gcode),
                           ("Metadata/plate_1.gcode.md5", hashlib.md5(gcode).hexdigest().encode()),
                           ("Metadata/slice_info.config", info.encode()), ("Metadata/plate_1.png", _png())):
            entry = zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0))
            entry.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(entry, data)
