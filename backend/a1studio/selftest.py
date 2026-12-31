"""Run every control once against a private, throwaway simulated printer.

It shows that A1 Studio's own commands and safety checks work. It says nothing
about a real printer, and it cannot reach one: it builds its own connection.
"""
from __future__ import annotations

import tempfile
from pathlib import Path

from .control import ControlService
from .db import Database
from .errors import Refused
from .printer.manager import PrinterManager
from .printer.simulator import SimulatedPrinter, SimulatedStorage


def run() -> dict:
    with tempfile.TemporaryDirectory() as folder:
        db = Database(Path(folder) / "selftest.db")
        manager = PrinterManager()
        link = SimulatedPrinter(SimulatedStorage(Path(folder) / "sd"), auto=False)
        manager.attach(link, link.storage, None, simulated=True)
        try:
            return {"results": _checks(db, manager, link)}
        finally:
            manager.detach()
            db.close()


def _checks(db, manager, link) -> list[dict]:
    results: list[dict] = []

    def check(name: str, action, expect=None) -> None:
        control = ControlService(manager, db)  # a fresh one: no motion still "in progress"
        try:
            outcome = action(control)
            ok = outcome.get("status") in ("acked", "unconfirmed") and (expect is None or expect())
            results.append({"name": name, "ok": bool(ok), "detail": outcome.get("detail") or ""})
        except Exception as exc:  # report every failure; one must not end the run
            results.append({"name": name, "ok": False, "detail": str(exc)})

    def blocked(name: str, action) -> None:
        try:
            action(ControlService(manager, db))
            results.append({"name": name, "ok": False, "detail": "was not blocked"})
        except Refused as exc:
            results.append({"name": name, "ok": True, "detail": str(exc)})

    data = link.data
    check("Home all axes", lambda c: c.home("", confirm=True), lambda: data["home_flag"] == 7)
    check("Jog X", lambda c: c.jog("x", 1.0, confirm=True))
    check("Move to a position", lambda c: c.move_absolute({"x": 100.0, "y": 100.0, "z": 50.0}, confirm=True))
    check("Heat the bed", lambda c: c.set_bed(60, confirm=True), lambda: data["bed_target_temper"] == 60)
    check("Heat the nozzle", lambda c: c.set_nozzle(220, confirm=True), lambda: data["nozzle_target_temper"] == 220)
    check("Part cooling fan", lambda c: c.set_fan(50, confirm=True))
    check("Light off", lambda c: c.set_light(False))
    link.step(600)
    check("Extrude when hot", lambda c: c.extrude(5.0))
    check("Load AMS slot 2", lambda c: c.change_filament(True, 1, 220, confirm=True),
          lambda: data["ams"]["tray_now"] == "1")
    check("Unload filament", lambda c: c.change_filament(False, 1, 220, confirm=True),
          lambda: data["ams"]["tray_now"] == "255")
    check("Set a slot colour", lambda c: c.set_slot(2, "PLA", "#123456"),
          lambda: data["ams"]["ams"][0]["tray"][2]["tray_color"] == "123456FF")
    check("Read a spool tag", lambda c: c.read_tag(0, confirm=True))
    check("AMS auto refill", lambda c: c.set_option("auto_switch_filament", True))
    check("Calibration", lambda c: c.calibrate(True, False, False, confirm=True))
    check("Cool down", lambda c: c.cooldown(), lambda: data["nozzle_target_temper"] == 0)
    link.storage.root.mkdir(parents=True, exist_ok=True)
    (link.storage.root / "test.gcode.3mf").write_bytes(b"x")
    manager.publish({"print": {"command": "project_file", "url": "file:///sdcard/test.gcode.3mf", "sequence_id": "0"}})
    link.step(120)
    check("Pause a print", lambda c: c.pause(), lambda: data["gcode_state"] == "PAUSE")
    check("Resume a print", lambda c: c.resume(confirm=True), lambda: data["gcode_state"] == "RUNNING")
    blocked("Motion is blocked while printing", lambda c: c.jog("x", 1.0, confirm=True))
    blocked("Heaters quick actions are blocked while printing", lambda c: c.cooldown())
    check("Stop a print", lambda c: c.stop(confirm=True), lambda: data["gcode_state"] == "FAILED")
    return results
