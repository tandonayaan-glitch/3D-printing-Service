"""Ask the printer for everything again and bring the app's records up to date.

Read-only for the printer: it requests a version and full status report.
"""
from __future__ import annotations

import time

from .errors import Refused
from .printer import commands, model

NOZZLE_MATERIALS = ("stainless_steel", "hardened_steel")


def _record_nozzle(services, diameter: float, material: str) -> None:
    """Mark the nozzle the printer reports as the installed one, adding it if new."""
    db = services.db
    row = db.one("SELECT id, active FROM nozzles WHERE retired=0 AND diameter=? AND material=? "
                 "ORDER BY active DESC, id", (diameter, material))
    if row and row["active"]:
        return
    with db.transaction():
        db.execute("UPDATE nozzles SET active=0")
        if row:
            db.update("nozzles", row["id"], active=1, installed_at=time.time())
        else:
            db.insert("nozzles", diameter=diameter, material=material, label="From printer",
                      installed_at=time.time(), active=1)


def sync_from_printer(services, wait: float = 5.0) -> dict:
    manager = services.manager
    if not manager.connected:
        raise Refused("Printer is not connected")
    before = manager.state.updated_at or 0.0
    manager.publish(commands.get_version())
    # The printer asks not to be polled often, so a very recent report is reused.
    asked = manager.request_full_report()
    deadline = time.monotonic() + wait
    while asked and (manager.state.updated_at or 0.0) <= before and time.monotonic() < deadline:
        time.sleep(0.05)
    telemetry = manager.status()["telemetry"]
    diameter, material = telemetry["nozzle_diameter"], telemetry["nozzle_type"]
    recorded = False
    # Made-up readings from the simulator never change your records.
    if not manager.is_simulated and diameter in model.NOZZLE_DIAMETERS and material in NOZZLE_MATERIALS:
        _record_nozzle(services, diameter, material)
        recorded = True
    slots = sum(1 for tray in telemetry["trays"] if tray["id"] != 254)
    parts = [f"{diameter:g} mm nozzle" if diameter else "nozzle not reported",
             f"{slots} AMS slots" if slots else "no AMS", f"firmware {telemetry['firmware'] or 'not reported'}"]
    services.monitor.notify("sync", "success", "Synced with printer: " + ", ".join(parts))
    return {"nozzle": diameter, "nozzle_recorded": recorded, "slots": slots, "firmware": telemetry["firmware"]}
