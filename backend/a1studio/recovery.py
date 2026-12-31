"""Smart Print Recovery: notices interruptions and helps the printer's own recovery.

It never re-sends a print, never rebuilds G-code and never resumes a paused
print unless the administrator has switched that on *and* approved the exact
error code. Power-loss recovery is the printer's firmware's job: no remote way
to trigger it has been verified.
"""
from __future__ import annotations

import json
import time
from typing import Callable

from .control import ControlService
from .db import Database
from .errors import NeedsConfirmation, Refused
from .monitor import Monitor
from .printer.manager import PrinterManager

STATES = (
    "IDLE", "PRINTING", "PAUSED", "INTERRUPTED", "PRINTER_OFFLINE", "RECONNECTING",
    "PRINTER_REBOOTED", "CHECKING_RECOVERY", "RECOVERY_AVAILABLE", "WAITING_FOR_CONFIRMATION",
    "RESUMING", "RECOVERED", "RECOVERY_FAILED", "UNRECOVERABLE", "HARDWARE_ERROR",
)
# push_status stg_cur values
INTENTIONAL_STAGES = {5: "a pause written into the file", 16: "paused by a person",
                      30: "a pause written into the file"}
ATTENTION_STAGES = {6: "filament ran out", 26: "the AMS connection was lost"}
CRITICAL_STAGES = {17: "toolhead cover fell", 20: "nozzle temperature fault", 21: "bed temperature fault",
                   23: "skipped step", 27: "hotend fan too slow", 28: "chamber temperature fault",
                   32: "nozzle covered in filament", 33: "cutter error", 34: "first layer problem",
                   35: "nozzle clog"}
# What a person can do about each, shown with the pause.
FIXES = {
    6: "Load a spool of the same type and colour, then resume. Two matching spools avoid this next time.",
    26: "Reseat the AMS cable at both ends, then resume.",
    17: "Clip the toolhead front cover back on firmly, then resume.",
    20: "Let it cool, then check the hotend is seated and its cable is not damaged.",
    21: "Check the heatbed cable for damage. Do not keep printing if it is worn.",
    23: "Check nothing blocks the bed or toolhead and the belts are tight. The part may be shifted.",
    27: "Check the hotend fan spins freely and clear any stray filament before printing again.",
    32: "Let it cool to a safe temperature, then clear the filament off the nozzle.",
    33: "Check the filament cutter lever moves freely and no offcut is stuck.",
    34: "Remove the part, wash the plate with dish soap, then print again.",
    35: "Unload the filament and clear the nozzle with a cold pull; dry the spool if it keeps clogging.",
}
RESUME_FAILED_CODE = "0300-400D"           # Bambu: "Resume failed after power loss."
POWER_PROTECTION_PREFIX = "0300-4100-0001"  # Bambu: power failure protection triggered
DEFAULTS = {"auto_reconnect": True, "auto_resume": False, "approved_codes": [], "max_attempts": 2,
            "retry_delay_s": 60, "recovery_window_min": 60, "notify": True}
FRESH_SECONDS = 120
RESUME_TIMEOUT = 30


def classify_pause(stage: int | None, codes: list[str], approved: list[str]) -> tuple[str, str]:
    """Return (class, explanation): auto, confirm, or never."""
    if stage in CRITICAL_STAGES:
        return "never", f"Hardware problem: {CRITICAL_STAGES[stage]}"
    if stage in INTENTIONAL_STAGES:
        return "confirm", f"This is {INTENTIONAL_STAGES[stage]}"
    if stage in ATTENTION_STAGES:
        return "confirm", f"Needs you: {ATTENTION_STAGES[stage]}"
    if codes and all(code in approved for code in codes):
        return "auto", f"Only approved error codes: {', '.join(codes)}"
    if codes:
        return "confirm", f"Printer error {', '.join(codes)}"
    return "confirm", "The printer gives no reason for the pause"


class RecoveryService:
    def __init__(self, db: Database, manager: PrinterManager, monitor: Monitor, control: ControlService):
        self.db, self.manager, self.monitor, self.control = db, manager, monitor, control
        # One lock for both: each calls into the other.
        self._lock = monitor._lock
        self._resume_after: float | None = None
        self._stale_noted = False
        self._last_saved = 0.0
        monitor.hold = self.holds
        monitor.finished_hooks.append(self.print_finished)
        self.printer_identity: Callable[[], tuple[str | None, str | None]] = lambda: (None, None)  # (serial, gateway id)

    # -- settings and storage --------------------------------------------------
    def settings(self) -> dict:
        return {**DEFAULTS, **(self.db.get_setting("recovery") or {})}

    def save_settings(self, changes: dict) -> dict:
        merged = {**self.settings(), **changes}
        codes = [str(c).strip().upper() for c in merged["approved_codes"] if str(c).strip()]
        if len(codes) > 20 or any(len(c) > 19 or not all(ch in "0123456789ABCDEF-" for ch in c) for c in codes):
            raise ValueError("Error codes look like 0300-8000 or 0700-8000-0002-0001")
        if not 0 <= merged["max_attempts"] <= 5 or not 10 <= merged["retry_delay_s"] <= 3600:
            raise ValueError("Attempts must be 0-5 and the delay 10-3600 seconds")
        if not 5 <= merged["recovery_window_min"] <= 1440:
            raise ValueError("The recovery window must be 5-1440 minutes")
        merged["approved_codes"] = codes
        self.db.set_setting("recovery", merged)
        return merged

    def session(self) -> dict | None:
        with self._lock:
            return self._session()

    def _session(self) -> dict | None:
        record = self.monitor.open_print()
        if not record:
            return None
        row = self.db.one("SELECT * FROM recovery_sessions WHERE print_id=?", (record["id"],))
        if row is None:
            serial, gateway = self.printer_identity()
            file = self.db.one("SELECT sha256 FROM files WHERE id=?", (record["file_id"] or -1,))
            self.db.insert(
                "recovery_sessions", print_id=record["id"], state="PRINTING", printer_serial=serial,
                gateway_id=gateway, file_sha256=file["sha256"] if file else None, updated_at=time.time(),
            )
            row = self.db.row("SELECT * FROM recovery_sessions WHERE print_id=?", (record["id"],))
        row["record"] = record
        row["last"] = json.loads(row["last"])
        return row

    def _event(self, print_id: int, state: str, message: str) -> None:
        self.db.insert("recovery_events", print_id=print_id, ts=time.time(), state=state, message=message)

    def _move(self, session: dict, state: str, message: str, *, level: str | None = None, **values) -> None:
        """Change state once; repeating the same state does nothing (no repeat notifications)."""
        assert state in STATES
        if session["state"] == state and not values:
            return
        changed = session["state"] != state
        values.update(state=state, updated_at=time.time())
        sets = ",".join(f"{k}=?" for k in values)
        self.db.execute(f"UPDATE recovery_sessions SET {sets} WHERE print_id=?",
                        (*values.values(), session["print_id"]))
        session.update(values)
        if changed:
            self._event(session["print_id"], state, message)
            if level and self.settings()["notify"]:
                self.monitor.notify("recovery", level, message)

    # -- hooks -----------------------------------------------------------------
    def restarted(self) -> None:
        self.interrupted("backend_restart", "A1 Studio restarted while a print was tracked")

    def interrupted(self, cause: str, message: str) -> None:
        """We were not watching: treat the open print as interrupted."""
        with self._lock:
            session = self.session()
            if session and not session["gap"]:
                self._resume_after = None
                self._move(session, "INTERRUPTED", message, gap=1,
                           interrupted_at=time.time(), interruption=cause)

    def holds(self, record: dict) -> bool:
        """An idle printer after a gap may be waiting for the user to resume."""
        row = self.db.one("SELECT gap, closed_at FROM recovery_sessions WHERE print_id=?", (record["id"],))
        return bool(row and row["gap"] and not row["closed_at"])

    def pending_reason(self) -> str | None:
        session = self.session()
        if session and session["gap"] and not (self.manager.connected and self.manager.state.is_busy):
            return "A print was interrupted; finish or abandon its recovery on the Smart Recovery page first"
        return None

    def print_finished(self, record: dict) -> None:
        with self._lock:
            row = self.db.one("SELECT * FROM recovery_sessions WHERE print_id=?", (record["id"],))
            if not row or row["closed_at"]:
                return
            if record["state"] != "success" and row["interrupted_at"] and row["state"] != "UNRECOVERABLE":
                self._move(row, "RECOVERY_FAILED", f"The interrupted print ended as {record['state']}",
                           level="error")
            self.db.execute("UPDATE recovery_sessions SET closed_at=?, result=?, gap=0 WHERE print_id=?",
                            (time.time(), record["state"], record["id"]))

    def handle(self, kind: str, data: object) -> None:
        with self._lock:
            session = self.session()
            if not session:
                return
            if kind == "connection" and not data:
                self._disconnected(session)
            elif kind == "state" and self.manager.connected:
                self._observe(session, self.manager.state.snapshot())

    # -- observations ------------------------------------------------------------
    def _disconnected(self, session: dict) -> None:
        via = getattr(self.manager.link, "via", {"type": "direct"})
        if via["type"] == "gateway" and not via.get("online"):
            cause, text = "gateway_offline", "The gateway went offline"
        else:
            cause, text = "printer_offline", "Lost contact with the printer (network or power)"
        self._resume_after = None
        self._move(session, "PRINTER_OFFLINE", f"{text}; the print may still be running", level="warning",
                   gap=1, interrupted_at=time.time(), interruption=cause)
        if self.settings()["auto_reconnect"]:
            self._move(session, "RECONNECTING", "Reconnecting automatically")

    def _observe(self, session: dict, telemetry: dict) -> None:
        state = telemetry["gcode_state"]
        if state is None:
            return
        record = session["record"]
        codes = [e["code"] for e in telemetry["errors"]]
        stage = self.manager.state.raw.get("stg_cur")
        stage = int(stage) if stage is not None else None
        same_job = telemetry["subtask_name"] in (None, record["name"]) or record["source"] != "studio"
        after_gap = bool(session["gap"])
        if any(c.startswith(POWER_PROTECTION_PREFIX) for c in codes) and session["interruption"] != "power":
            self._move(session, "INTERRUPTED", "The printer reports its power failure protection triggered",
                       level="error", interruption="power", interrupted_at=time.time())

        if (after_gap and state == "IDLE" and same_job and RESUME_FAILED_CODE not in codes
                and session["state"] == "WAITING_FOR_CONFIRMATION"):
            return  # nothing has changed since the last report

        if after_gap and session["state"] != "UNRECOVERABLE":
            self._move(session, "CHECKING_RECOVERY", "Printer is reachable; reading its real state")

        if not same_job:
            self._move(session, "UNRECOVERABLE", "The printer is now running a different job", level="error")
        elif RESUME_FAILED_CODE in codes:
            self._move(session, "UNRECOVERABLE",
                       "The printer reports that resume after power loss failed (0300-400D)", level="error")
        elif state in ("RUNNING", "PREPARE", "SLICING"):
            self._running(session, state, after_gap)
        elif state == "PAUSE":
            self._paused(session, stage, codes)
        elif state == "FINISH":
            if after_gap:
                self._move(session, "RECOVERED", "The print finished successfully", level="success", gap=0)
        elif state == "FAILED":
            if after_gap or session["interrupted_at"]:
                self._move(session, "RECOVERY_FAILED", "The printer reports the print failed", level="error")
        elif state == "IDLE" and after_gap and record["state"] == "printing":
            if session["state"] != "UNRECOVERABLE":
                self._move(session, "PRINTER_REBOOTED",
                           "The printer is idle with no job: it has probably restarted", level="warning")
                advice = ("Check the part is still stuck down, then look at the printer's screen. If it "
                          "offers to resume the print, choose Resume there.")
                layer = session["last"].get("layer")
                if layer is not None and layer <= 1:
                    advice += " Bambu states power-loss recovery does not work during the first layer."
                self._move(session, "WAITING_FOR_CONFIRMATION", advice, level="warning")
        self._snapshot(session, telemetry)
        if session["state"] == "UNRECOVERABLE" and state in ("IDLE", "FINISH", "FAILED"):
            # Nothing left to wait for: close the record so nothing stays blocked.
            self.monitor.abandon(record, "Could not be recovered")

    def _running(self, session: dict, state: str, after_gap: bool) -> None:
        if after_gap:
            self._move(session, "RECOVERED", "The print is running; monitoring restored",
                       level="success", gap=0)
        elif session["state"] == "RESUMING" and state == "RUNNING":
            self._move(session, "RECOVERED", "The print resumed", level="success")
        self._resume_after = None
        self._move(session, "PRINTING", "Printing")

    def _paused(self, session: dict, stage: int | None, codes: list[str]) -> None:
        if session["gap"]:
            self.db.execute("UPDATE recovery_sessions SET gap=0 WHERE print_id=?", (session["print_id"],))
            session["gap"] = 0
        if session["state"] == "RESUMING":
            return
        settings = self.settings()
        verdict, why = classify_pause(stage, codes, settings["approved_codes"])
        if verdict == "never":
            self._resume_after = None
            self._move(session, "HARDWARE_ERROR",
                       f"{why}. It will not be resumed automatically. {FIXES.get(stage or 0, '')}".strip(), level="error")
            return
        if verdict == "auto" and settings["auto_resume"]:
            if session["attempts"] >= settings["max_attempts"]:
                self._move(session, "WAITING_FOR_CONFIRMATION",
                           f"Automatic resume limit reached ({session['attempts']} attempts). Check the printer.",
                           level="error")
                self._resume_after = None
            elif session["state"] != "RECOVERY_AVAILABLE" or self._resume_after is None:
                self._move(session, "RECOVERY_AVAILABLE",
                           f"{why}. Resuming automatically in {settings['retry_delay_s']} s.", level="warning")
                self._resume_after = time.monotonic() + settings["retry_delay_s"]
            return
        if session["state"] not in ("WAITING_FOR_CONFIRMATION", "HARDWARE_ERROR"):
            self._move(session, "PAUSED", f"Paused. {why}.")
            self._move(session, "WAITING_FOR_CONFIRMATION",
                       f"{why}. Check the printer, then resume. {FIXES.get(stage or 0, '')}".strip(), level="warning")

    def _snapshot(self, session: dict, telemetry: dict) -> None:
        if telemetry["gcode_state"] not in ("RUNNING", "PAUSE", "PREPARE"):
            return  # keep the last values from while the job was alive
        now = time.monotonic()
        moved = any(session["last"].get(k) != telemetry[k] for k in ("gcode_state", "progress", "layer"))
        if not moved and now - self._last_saved < 30:
            return
        keys = ("job_name", "gcode_state", "progress", "layer", "total_layers", "nozzle_temp",
                "nozzle_target", "bed_temp", "bed_target")
        last = {**{k: telemetry[k] for k in keys}, "at": time.time()}
        session["last"] = last
        self.db.execute("UPDATE recovery_sessions SET last=? WHERE print_id=?",
                        (json.dumps(last), session["print_id"]))

    # -- timed work (background thread only: resume blocks on the printer) --------
    def tick(self) -> None:
        resume_print = None
        with self._lock:
            session = self.session()
            if not session:
                self._resume_after = None
                return
            settings = self.settings()
            if session["state"] == "PRINTER_OFFLINE" and not settings["auto_reconnect"]:
                return
            if (session["state"] == "WAITING_FOR_CONFIRMATION" and session["gap"]
                    and time.time() - session["interrupted_at"] > settings["recovery_window_min"] * 60
                    and self.manager.connected):
                self._move(session, "UNRECOVERABLE",
                           "The printer never resumed within the recovery window", level="error")
                self.monitor.abandon(session["record"], "Not resumed after an interruption")
                return
            updated = self.manager.state.updated_at
            fresh = self.manager.connected and updated is not None and time.time() - updated < FRESH_SECONDS
            if self.manager.connected and not fresh and not self._stale_noted:
                self._stale_noted = True
                self._event(session["print_id"], session["state"], "No recent telemetry; requesting a full report")
                self.manager.request_full_report()
            elif fresh:
                self._stale_noted = False
            if (session["state"] == "RESUMING" and self.manager.state.gcode_state == "PAUSE"
                    and time.time() - session["updated_at"] > RESUME_TIMEOUT):
                self._move(session, "WAITING_FOR_CONFIRMATION",
                           "Still paused after resuming. Check the printer.", level="error")
            if self._resume_after and time.monotonic() >= self._resume_after:
                self._resume_after = None
                if self._auto_resume(session, settings, fresh):
                    resume_print = session
        if resume_print:
            self._resume(resume_print)  # outside the lock: it waits for the printer

    def _auto_resume(self, session: dict, settings: dict, fresh: bool) -> bool:
        telemetry = self.manager.state.snapshot()
        stage = self.manager.state.raw.get("stg_cur")
        verdict, why = classify_pause(int(stage) if stage is not None else None,
                                      [e["code"] for e in telemetry["errors"]], settings["approved_codes"])
        # Everything is checked again at the moment of acting.
        if not (fresh and settings["auto_resume"] and verdict == "auto" and telemetry["gcode_state"] == "PAUSE"
                and session["state"] == "RECOVERY_AVAILABLE" and session["attempts"] < settings["max_attempts"]):
            self._move(session, "WAITING_FOR_CONFIRMATION",
                       "Automatic resume was cancelled because conditions changed", level="warning")
            return False
        self._move(session, "RESUMING", f"Automatic resume, attempt {session['attempts'] + 1}: {why}",
                   attempts=session["attempts"] + 1)
        return True

    def _resume(self, session: dict) -> None:
        """Must be called without the lock held."""
        try:
            self.control.resume(confirm=True)
        except Refused as exc:
            with self._lock:
                current = self.session()
                if current and current["state"] == "RESUMING":
                    self._move(current, "RECOVERY_FAILED", f"Resume was not accepted: {exc}", level="error")

    # -- user actions --------------------------------------------------------------
    def resume(self, confirm: bool = False) -> None:
        with self._lock:
            session = self.session()
            if not session or not self.manager.connected or self.manager.state.gcode_state != "PAUSE":
                raise Refused("There is no paused print to resume")
            if not confirm:
                stage = self.manager.state.raw.get("stg_cur")
                verdict, why = classify_pause(
                    int(stage) if stage is not None else None,
                    [e["code"] for e in self.manager.state.errors()], [])
                raise NeedsConfirmation(
                    (f"{why}. Fix that at the printer first. " if verdict == "never" else "") +
                    "Is the part still firmly attached, the plate clear of debris and the printer free "
                    "of faults? Resume only after looking at it."
                )
            self._resume_after = None
            self._move(session, "RESUMING", "Resume requested by you")
        self._resume(session)

    def abandon(self, confirm: bool = False) -> None:
        with self._lock:
            session = self.session()
            if not session:
                raise Refused("There is no tracked print")
            if self.manager.connected and self.manager.state.is_busy:
                raise Refused("The printer is still working on it; use Stop instead")
            if not confirm:
                raise NeedsConfirmation("Record this print as lost? Nothing is sent to the printer.")
            self._move(session, "UNRECOVERABLE", "Marked as lost by you")
            self.monitor.abandon(session["record"], "Abandoned after an interruption")

    def overview(self) -> dict:
        session = self.session()
        latest = session or self.db.one(
            "SELECT * FROM recovery_sessions ORDER BY updated_at DESC LIMIT 1")
        if latest and not session:
            latest["last"] = json.loads(latest["last"])
            latest["record"] = self.db.one("SELECT * FROM prints WHERE id=?", (latest["print_id"],))
        return {
            "state": session["state"] if session else "IDLE",
            "session": latest,
            "active": bool(session),
            "resume_in": max(0, round(self._resume_after - time.monotonic())) if self._resume_after else None,
            "events": self.db.all("SELECT * FROM recovery_events ORDER BY id DESC LIMIT 100"),
            "settings": self.settings(),
        }
