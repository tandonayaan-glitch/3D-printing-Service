"""Compatibility checks run before any print is submitted."""
from __future__ import annotations

from .db import Database


def installed_nozzle(db: Database, telemetry: dict) -> tuple[float | None, str]:
    """The printer's own report wins over the record kept in the app."""
    if telemetry.get("nozzle_diameter"):
        return telemetry["nozzle_diameter"], "printer"
    row = db.one("SELECT diameter FROM nozzles WHERE active=1")
    return (row["diameter"], "app record") if row else (None, "unknown")


def resolve_mapping(plate: dict, telemetry: dict, options: dict) -> tuple[bool, list[int]]:
    """Return (use_ams, ams_mapping). Mapping is indexed by filament slot."""
    mapping = options.get("ams_mapping") or []
    if not options.get("use_ams"):
        return False, []
    highest = max((f["id"] for f in plate["filaments"]), default=1)
    mapping = list(mapping[:highest]) + [-1] * (highest - len(mapping[:highest]))
    # Positions the plate does not use never carry a slot number to the printer.
    used = {f["id"] for f in plate["filaments"]}
    return True, [slot if i + 1 in used else -1 for i, slot in enumerate(mapping)]


def check_plate(db: Database, plate: dict, telemetry: dict, options: dict) -> tuple[list[str], list[str]]:
    """Return (blocking errors, warnings needing acknowledgement)."""
    errors, warnings = list(plate["errors"]), list(plate["warnings"])
    nozzle, source = installed_nozzle(db, telemetry)
    wanted = plate["nozzle_diameter"]
    if wanted and nozzle and abs(wanted - nozzle) > 0.01:
        errors.append(f"Sliced for a {wanted:g} mm nozzle but the {source} says {nozzle:g} mm is installed")
    elif wanted and not nozzle:
        warnings.append("The installed nozzle size is unknown")

    nozzle_row = db.one("SELECT material FROM nozzles WHERE active=1")
    material_type = telemetry.get("nozzle_type") or (nozzle_row or {}).get("material")
    abrasive = [f["material"] for f in plate["filaments"]
                if f["material"] and any(t in f["material"].upper() for t in ("-CF", "-GF"))]
    if abrasive and material_type == "stainless_steel":
        warnings.append(f"{abrasive[0]} is abrasive and will wear a stainless steel nozzle")

    trays = {t["id"]: t for t in telemetry.get("trays") or []}
    use_ams, mapping = resolve_mapping(plate, telemetry, options)
    used = plate["filaments"]
    if len(used) > 1 and not use_ams:
        errors.append("This plate uses several filaments and needs an AMS mapping")
    for filament in used:
        if use_ams:
            tray_id = mapping[filament["id"] - 1]
            if tray_id < 0 or tray_id not in trays or tray_id == 254:
                errors.append(f"Filament {filament['id']} is not mapped to a reported AMS slot")
                continue
        else:
            tray_id = 254
        tray = trays.get(tray_id)
        if not tray or not tray["material"]:
            warnings.append("The printer does not report which filament is loaded")
        elif filament["material"] and tray["material"].upper() != filament["material"].upper():
            warnings.append(
                f"File expects {filament['material']} but {tray['label']} holds {tray['material']}"
            )
    if use_ams and any((f["material"] or "").upper().startswith("TPU") for f in used):
        warnings.append("Bambu advises against soft TPU in the AMS lite; use the external spool")
    return errors, list(dict.fromkeys(warnings))
