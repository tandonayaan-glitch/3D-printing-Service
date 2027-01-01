"""Turns telemetry into history, temperature samples, usage counters and notifications."""
from __future__ import annotations

import re

import threading
import time
from typing import Callable

from .db import Database
from .printer.manager import PrinterManager

ACTIVE = {"RUNNING", "PAUSE", "PREPARE", "SLICING"}
START_TIMEOUT = 120.0
SAMPLE_SECONDS = 5.0
TEMP_RETENTION = 14 * 86400



def readable(name: str) -> str:
    """The job name without the unique suffix used on the printer."""
    return re.sub(r"_[0-9a-f]{8}$", "", name).replace("_", " ")


class Monitor:
    def __init__(self, db: Database, manager: PrinterManager):
        self.db, self.manager = db, manager
        self._lock = threading.RLock()
        self._last_sample = 0.0
        self._errors: set[str] = set()
        self._reached: dict[str, float] = {}
        self._temp_alerted: set[str] = set()
        self._paused_stage: str | None = None
        self.on_event: Callable[[dict], None] = lambda _: None
        self.on_print_finished: Callable[[dict], None] = lambda _: None
        self.finished_hooks: list[Callable[[dict], None]] = []
        # Recovery keeps a record open when the printer's idle state is ambiguous.
        self.hold: Callable[[dict], bool] = lambda _: False

    def notify(self, kind: str, level: str, message: str, data=None) -> None:
        self.on_event(self.db.event(kind, level, message, data))

    def open_print(self) -> dict | None:
        return self.db.one(
            "SELECT * FROM prints WHERE state IN ('starting','printing') ORDER BY id DESC LIMIT 1"
        )

    def handle(self, kind: str, data: object) -> None:
        with self._lock:
            if kind == "connection":
                if data:
                    self.notify("connection", "info", "Printer connected")
                else:
                    # Anything may happen while we cannot see the printer.
                    self.db.set_setting("plate_clear", False)
                    # After an outage a cold printer is expected, not a drifting heater.
                    self._reached.clear()
                    self._temp_alerted.clear()
                    self.notify("connection", "warning", "Printer disconnected")
            elif kind == "state" and self.manager.connected:
                telemetry = self.manager.state.snapshot()
                self._track_print(telemetry)
                self._track_errors(telemetry)
                self._track_temperatures(telemetry)

    # -- prints --------------------------------------------------------------
    def _stale_name(self, record: dict, telemetry: dict) -> bool:
        """The A1 sends deltas, so the previous job's name can linger briefly."""
        reported = telemetry.get("subtask_name")
        return (record["state"] == "starting" and bool(reported) and reported != record["name"]
                and reported == self.db.get_setting("name_before_submit"))

    def _matches(self, record: dict, telemetry: dict) -> bool:
        reported = telemetry.get("subtask_name")
        return not reported or record["source"] != "studio" or reported == record["name"]

    def _track_print(self, telemetry: dict) -> None:
        state = telemetry["gcode_state"]
        if state is None:
            return
        record = self.open_print()
        calibrating = self.db.get_setting("calibration_started")
        if calibrating:
            if state in ACTIVE and record is None and time.time() - calibrating < 3600:
                self.db.set_setting("calibration_active", True)
                return
            if state not in ACTIVE and (self.db.get_setting("calibration_active")
                                        or time.time() - calibrating > 120):
                self.db.set_setting("calibration_started", None)
                self.db.set_setting("calibration_active", False)
        if state in ACTIVE:
            if record and self._stale_name(record, telemetry):
                return
            if record and not self._matches(record, telemetry):
                self._finish(record, "unknown", "The printer started a different job")
                record = None
            if record is None:
                self.db.set_setting("plate_clear", False)
                self.db.set_setting("stop_requested", False)
                self.db.insert(
                    "prints", name=telemetry["job_name"] or "External print", state="printing",
                    source="external", simulated=int(self.manager.is_simulated),
                    started_at=time.time(), nozzle_id=self._active_nozzle(),
                )
            elif record["state"] == "starting":
                self.db.update("prints", record["id"], state="printing")
        elif record and record["state"] == "printing":
            if not self._matches(record, telemetry):
                self._finish(record, "unknown", "Outcome was not observed")
            elif state == "FINISH":
                self._finish(record, "success", None)
            elif state == "FAILED":
                if self.db.get_setting("stop_requested", False):
                    self._finish(record, "cancelled", "Stopped by user")
                else:
                    errors = ", ".join(e["code"] for e in telemetry["errors"]) or None
                    self._finish(record, "failed", errors or "The printer reported a failure")
            elif state == "IDLE" and not self.hold(record):
                self._finish(record, "unknown", "Outcome was not observed")

    def check_start_timeout(self) -> None:
        with self._lock:
            record = self.open_print()
            if record and record["state"] == "starting" and time.time() - record["started_at"] > START_TIMEOUT:
                self._finish(record, "unknown", "The printer never reported that the print started")

    def _active_nozzle(self) -> int | None:
        row = self.db.one("SELECT id FROM nozzles WHERE active=1")
        return row["id"] if row else None

    def _finish(self, record: dict, outcome: str, error: str | None) -> None:
        now = time.time()
        duration = now - record["started_at"]
        grams = record["filament_g"]
        with self.db.transaction():
            self.db.update(
                "prints", record["id"], state=outcome, ended_at=now, duration_s=duration, error=error,
            )
            # Wear and spool usage only count real, successful or partial physical prints.
            if not record["simulated"] and outcome in ("success", "failed", "cancelled"):
                if record["nozzle_id"]:
                    self.db.execute(
                        "UPDATE nozzles SET print_seconds=print_seconds+?, filament_g=filament_g+? WHERE id=?",
                        (duration, grams if outcome == "success" and grams else 0, record["nozzle_id"]),
                    )
                if outcome == "success" and grams:
                    self.db.execute("UPDATE spools SET used_g=used_g+? WHERE active=1", (grams,))
        record = {**record, "state": outcome, "duration_s": duration, "error": error}
        self.db.set_setting("stop_requested", False)
        level = {"success": "success", "cancelled": "info"}.get(outcome, "error")
        word = {"success": "completed", "failed": "failed", "cancelled": "was cancelled"}.get(
            outcome, "ended with an unknown outcome")
        self.notify("print", level, f"Print {readable(record['name'])} {word}", {"print_id": record["id"]})
        for hook in self.finished_hooks:
            hook(record)
        self.on_print_finished(record)

    def close_unseen(self, record: dict, reason: str) -> None:
        """End a tracked print whose outcome can no longer be observed."""
        with self._lock:
            current = self.open_print()
            if current and current["id"] == record["id"]:
                self._finish(current, "unknown", reason)

    def abandon(self, record: dict, reason: str) -> None:
        with self._lock:
            current = self.open_print()
            if current and current["id"] == record["id"]:
                self._finish(current, "failed", reason)

    # -- alerts --------------------------------------------------------------
    def _track_errors(self, telemetry: dict) -> None:
        current = {e["code"] for e in telemetry["errors"]}
        for code in current - self._errors:
            self.notify("printer_error", "error", f"Printer reported error {code}")
        self._errors = current
        stage = telemetry["stage"] if telemetry["gcode_state"] == "PAUSE" else None
        if stage and stage != self._paused_stage:
            kind = "filament" if "filament" in stage.lower() else "print"
            self.notify(kind, "warning", stage)
        self._paused_stage = stage

    def _track_temperatures(self, telemetry: dict) -> None:
        """Flag a heater that drifts after having reached its target."""
        now = time.time()
        for name, tolerance in (("nozzle", 15.0), ("bed", 10.0)):
            actual, target = telemetry[f"{name}_temp"], telemetry[f"{name}_target"]
            if actual is None or not target:
                self._reached.pop(name, None)
                self._temp_alerted.discard(name)
                continue
            if abs(actual - target) <= 3:
                self._reached[name] = target
                self._temp_alerted.discard(name)
            elif (self._reached.get(name) == target and abs(actual - target) > tolerance
                  and name not in self._temp_alerted):
                self._temp_alerted.add(name)
                self.notify("temperature", "error",
                            f"{name.title()} temperature is {actual:g} C with target {target:g} C")
        if now - self._last_sample >= SAMPLE_SECONDS and telemetry["nozzle_temp"] is not None:
            self._last_sample = now
            self.db.insert(
                "temps", ts=now, nozzle=telemetry["nozzle_temp"], nozzle_target=telemetry["nozzle_target"],
                bed=telemetry["bed_temp"], bed_target=telemetry["bed_target"], fan=telemetry["part_fan"],
                simulated=int(self.manager.is_simulated),
            )

    def prune(self) -> None:
        self.db.execute("DELETE FROM temps WHERE ts < ?", (time.time() - TEMP_RETENTION,))
        self.db.execute(
            "DELETE FROM events WHERE id <= (SELECT MAX(id) FROM events) - 5000"
        )
        self.db.execute(
            "DELETE FROM commands WHERE id <= (SELECT MAX(id) FROM commands) - 5000"
        )

    # -- maintenance ---------------------------------------------------------
    def print_hours(self) -> float:
        row = self.db.row(
            "SELECT COALESCE(SUM(duration_s),0) AS s FROM prints WHERE simulated=0 AND ended_at IS NOT NULL"
        )
        return row["s"] / 3600

    def print_count(self) -> int:
        """Real prints that actually ran, however they ended."""
        row = self.db.row(
            "SELECT COUNT(*) AS n FROM prints WHERE simulated=0 AND ended_at IS NOT NULL AND duration_s>0"
        )
        return row["n"]

    def maintenance(self) -> list[dict]:
        hours, prints, now = self.print_hours(), self.print_count(), time.time()
        items = self.db.all("SELECT * FROM maintenance ORDER BY task")
        for item in items:
            since_hours = hours - item["last_done_hours"]
            since_days = (now - item["last_done_at"]) / 86400 if item["last_done_at"] else None
            since_prints = prints - item["last_done_prints"]
            item["prints_since"] = since_prints
            item["hours_since"] = round(since_hours, 1)
            item["days_since"] = round(since_days, 1) if since_days is not None else None
            item["due"] = bool(
                (item["interval_hours"] and since_hours >= item["interval_hours"])
                or (item["interval_days"] and since_days is not None and since_days >= item["interval_days"])
                or (item["interval_prints"] and since_prints >= item["interval_prints"])
            )
        return items

    def check_maintenance(self) -> None:
        notified = set(self.db.get_setting("maintenance_notified", []))
        due = {item["id"]: item["task"] for item in self.maintenance() if item["due"]}
        for item_id in due.keys() - notified:
            self.notify("maintenance", "warning", f"Maintenance due: {due[item_id]}")
        self.db.set_setting("maintenance_notified", sorted(due))


def seed_maintenance(db: Database) -> None:
    if db.get_setting("maintenance_seeded"):
        return
    now = time.time()
    # Editable starting points. Only the 3-month lead screw interval is Bambu's.
    for task, prints, hours, days, notes in (
        ("Wash build plate with dish soap", 10, None, 14,
         "Warm water and dish soap on a cool plate. Sooner if prints stop sticking."),
        ("Grease Z lead screws", None, 300, 90, "Bambu: every 3 months."),
        ("Clean and oil X and Y rails", None, 200, 60, "Never put grease on the X rail."),
        ("Check belt tension", None, 300, 90, "Run vibration calibration; act on the printer's warning."),
        ("Inspect nozzle and silicone sock", 30, 100, 30, ""),
        ("Clean extruder gears", None, 300, 180, ""),
    ):
        db.insert("maintenance", task=task, interval_prints=prints, interval_hours=hours,
                  interval_days=days, notes=notes, last_done_at=now)
    db.set_setting("maintenance_seeded", True)
