"""Validation and metadata extraction for sliced .gcode.3mf files.

The archive is only ever read; the original bytes are what gets sent to the printer.
"""
from __future__ import annotations

import hashlib
import io
import re
import zipfile
from pathlib import Path, PurePosixPath

from defusedxml import ElementTree
from defusedxml.common import DefusedXmlException

from .printer import model

MAX_ENTRIES = 5000
MAX_TOTAL_UNCOMPRESSED = 2 * 1024**3
MAX_GCODE = 1024**3
MAX_SMALL = 8 * 1024**2
MAX_RATIO = 500

_PLATE_GCODE = re.compile(r"^Metadata/plate_(\d{1,3})\.gcode$")
_HEADER_KEYS = {
    "layer_height", "initial_layer_print_height", "nozzle_diameter", "printer_model",
    "filament_type", "filament_colour", "curr_bed_type", "nozzle_temperature",
    "total layer number", "max_z_height", "a1studio_sample",
}
_TEMP_LINE = re.compile(r"^(M104|M109|M140|M190)\b[^;]*?\bS(\d+(?:\.\d+)?)")
_DURATION_PART = re.compile(r"(\d+)\s*([dhms])")


class InvalidArchive(ValueError):
    pass


def parse_duration(text: str) -> int | None:
    units = {"d": 86400, "h": 3600, "m": 60, "s": 1}
    parts = _DURATION_PART.findall(text)
    return sum(int(v) * units[u] for v, u in parts) if parts else None


def _check_entries(archive: zipfile.ZipFile) -> None:
    infos = archive.infolist()
    if len(infos) > MAX_ENTRIES:
        raise InvalidArchive("Archive has too many entries")
    if sum(i.file_size for i in infos) > MAX_TOTAL_UNCOMPRESSED:
        raise InvalidArchive("Archive expands to an implausible size")
    seen = set()
    for info in infos:
        name = info.filename
        path = PurePosixPath(name)
        if name.startswith(("/", "\\")) or "\\" in name or ".." in path.parts or ":" in name:
            raise InvalidArchive(f"Unsafe path inside archive: {name!r}")
        if name in seen:
            raise InvalidArchive(f"Duplicate entry inside archive: {name!r}")
        seen.add(name)
        if info.flag_bits & 0x1:
            raise InvalidArchive("Encrypted archives are not supported")
        if info.file_size > MAX_SMALL and info.file_size / max(info.compress_size, 1) > MAX_RATIO:
            raise InvalidArchive("Suspicious compression ratio")


def _read_small(archive: zipfile.ZipFile, name: str) -> bytes | None:
    try:
        info = archive.getinfo(name)
    except KeyError:
        return None
    if info.file_size > MAX_SMALL:
        return None
    return archive.read(info)


def _scan_gcode(archive: zipfile.ZipFile, name: str) -> dict:
    """Stream the G-code once: slicer header values, peak temperatures and MD5."""
    info = archive.getinfo(name)
    if info.file_size > MAX_GCODE:
        raise InvalidArchive("G-code file is too large")
    header: dict[str, str] = {}
    peak_nozzle = peak_bed = 0.0
    digest = hashlib.md5()

    class _Hashing(io.RawIOBase):
        def __init__(self, raw):
            self.raw = raw

        def readable(self):
            return True

        def readinto(self, buffer):
            chunk = self.raw.read(len(buffer))
            digest.update(chunk)
            buffer[: len(chunk)] = chunk
            return len(chunk)

    with archive.open(info) as raw:
        text = io.TextIOWrapper(io.BufferedReader(_Hashing(raw)), encoding="utf-8", errors="replace")
        for line in text:
            if line.startswith(";"):
                body = line[1:].strip()
                if body.startswith("model printing time:"):
                    for part in body.split(";"):
                        key, _, value = part.partition(":")
                        header.setdefault(key.strip(), value.strip())
                    continue
                key, sep, value = body.partition("=" if "=" in body else ":")
                key = key.strip()
                if sep and key in _HEADER_KEYS:
                    header.setdefault(key, value.strip())
            elif line.startswith("M1"):
                match = _TEMP_LINE.match(line)
                if match:
                    celsius = float(match.group(2))
                    if match.group(1) in ("M104", "M109"):
                        peak_nozzle = max(peak_nozzle, celsius)
                    else:
                        peak_bed = max(peak_bed, celsius)
    return {"header": header, "peak_nozzle": peak_nozzle, "peak_bed": peak_bed,
            "md5": digest.hexdigest()}


def _slice_info(archive: zipfile.ZipFile) -> dict[int, dict]:
    data = _read_small(archive, "Metadata/slice_info.config")
    if not data:
        return {}
    try:
        root = ElementTree.fromstring(data)
    except (ElementTree.ParseError, DefusedXmlException):
        raise InvalidArchive("slice_info.config is not valid XML") from None
    plates: dict[int, dict] = {}
    for plate in root.iter("plate"):
        meta = {m.get("key"): m.get("value") for m in plate.findall("metadata")}
        try:
            index = int(str(meta.get("index")))
        except (TypeError, ValueError):
            continue
        plates[index] = {
            "meta": meta,
            "objects": [
                {"id": int(o.get("identify_id")), "name": o.get("name") or "Object"}
                for o in plate.findall("object")
                if (o.get("identify_id") or "").isdigit()
            ],
            "filaments": [dict(f.attrib) for f in plate.findall("filament")],
        }
    return plates


def _float(value) -> float | None:
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _split(value: str | None) -> list[str]:
    if not value:
        return []
    return [v.strip().strip('"') for v in re.split(r"[;,]", value)]


def parse(path: Path) -> dict:
    """Return metadata for every sliced plate, raising InvalidArchive if unusable."""
    try:
        with zipfile.ZipFile(path) as archive:
            _check_entries(archive)
            names = set(archive.namelist())
            indexes = sorted(int(m.group(1)) for n in names if (m := _PLATE_GCODE.match(n)))
            if not indexes:
                if "3D/3dmodel.model" in names:
                    raise InvalidArchive(
                        "This 3MF has no sliced G-code. In Bambu Studio or OrcaSlicer slice the "
                        "plate, then use 'Export plate sliced file' (.gcode.3mf)."
                    )
                raise InvalidArchive("Archive contains no sliced plate")
            info = _slice_info(archive)
            return {"plates": [_plate(archive, names, i, info.get(i)) for i in indexes]}
    except (zipfile.BadZipFile, zipfile.LargeZipFile, NotImplementedError, EOFError) as exc:
        raise InvalidArchive(f"Not a readable 3MF archive: {exc}") from exc


def _plate(archive, names: set[str], index: int, info: dict | None) -> dict:
    gcode_name = f"Metadata/plate_{index}.gcode"
    scan = _scan_gcode(archive, gcode_name)
    header = scan["header"]
    meta = (info or {}).get("meta", {})
    warnings, errors = [], []

    expected = _read_small(archive, f"{gcode_name}.md5")
    if expected and expected.decode("ascii", "replace").strip().lower() != scan["md5"]:
        errors.append("G-code does not match its stored checksum; the file is damaged or was edited")

    declared = (info or {}).get("filaments", [])
    if len(declared) > 32 or any(str(f.get("id", "")).isdigit() and not 1 <= int(f["id"]) <= 32 for f in declared):
        raise InvalidArchive("slice_info.config lists implausible filament numbers")
    filaments = [
        {
            "id": int(f["id"]) if str(f.get("id", "")).isdigit() else n + 1,
            "material": f.get("type") or None,
            "color": (f.get("color") or "")[:7] or None,
            "used_g": _float(f.get("used_g")),
            "used_m": _float(f.get("used_m")),
        }
        for n, f in enumerate(declared)
    ]
    if not filaments:
        colors = _split(header.get("filament_colour"))
        filaments = [
            {"id": n + 1, "material": m, "color": colors[n] if n < len(colors) else None,
             "used_g": None, "used_m": None}
            for n, m in enumerate(_split(header.get("filament_type"))[:32]) if m
        ]

    nozzles = _split(meta.get("nozzle_diameters") or header.get("nozzle_diameter"))
    nozzle = _float(nozzles[0]) if nozzles else None
    printer_model_id = meta.get("printer_model_id") or None
    printer_name = header.get("printer_model") or None
    compatible = None
    if printer_model_id:
        compatible = printer_model_id == model.MODEL_ID
    elif printer_name:
        compatible = printer_name == model.MODEL_NAME
    if compatible is False:
        errors.append(f"Sliced for {printer_name or printer_model_id}, not the {model.MODEL_NAME}")
    elif compatible is None:
        warnings.append("The file does not say which printer it was sliced for")
    if nozzle is None:
        warnings.append("Nozzle diameter is not recorded in this file")
    if scan["peak_nozzle"] > model.NOZZLE_MAX:
        errors.append(f"G-code heats the nozzle to {scan['peak_nozzle']:g} C (limit {model.NOZZLE_MAX})")
    if scan["peak_bed"] > model.BED_MAX:
        errors.append(f"G-code heats the bed to {scan['peak_bed']:g} C (limit {model.BED_MAX})")

    seconds = _float(meta.get("prediction"))
    if not seconds:
        seconds = parse_duration(header.get("total estimated time", ""))
    weight = _float(meta.get("weight"))
    if not weight:
        used = [float(f["used_g"]) for f in filaments if isinstance(f["used_g"], float)]
        weight = round(sum(used), 2) if used else None

    thumbnail = f"Metadata/plate_{index}.png"
    layers = _float(header.get("total layer number"))
    return {
        "index": index,
        "gcode": gcode_name,
        "md5": scan["md5"],
        "objects": (info or {}).get("objects", []),
        "filaments": filaments,
        "weight_g": weight,
        "print_seconds": int(seconds) if seconds else None,
        "layers": int(layers) if layers else None,
        "layer_height": _float(header.get("layer_height")),
        "max_z": _float(header.get("max_z_height")),
        "nozzle_diameter": nozzle,
        "bed_type": header.get("curr_bed_type"),
        "printer_model": printer_name or printer_model_id,
        "peak_nozzle": scan["peak_nozzle"] or None,
        "peak_bed": scan["peak_bed"] or None,
        "thumbnail": thumbnail if thumbnail in names else None,
        "sample": header.get("a1studio_sample") == "1",
        "warnings": warnings,
        "errors": errors,
    }


def read_thumbnail(path: Path, name: str) -> bytes | None:
    with zipfile.ZipFile(path) as archive:
        data = _read_small(archive, name)
    return data if data and data.startswith(b"\x89PNG") else None
