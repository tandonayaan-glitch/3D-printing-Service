"""Print submission and the production queue.

Safety invariants:
  * a print is only submitted when the user has confirmed the plate is clear,
    and submitting consumes that confirmation;
  * an intent is recorded before the command is sent, so a restart can never
    submit the same copy twice;
  * anything unexpected pauses the queue.
"""
from __future__ import annotations

import json
import threading
import time

from . import eject
from .checks import check_plate, installed_nozzle, resolve_mapping
from .control import IDLE_STATES, ControlService
from .db import Database
from .errors import NeedsConfirmation, Refused
from .library import Library
from .monitor import Monitor
from .position import end_of_print
from .printer import commands
from .printer.ftps import StorageError
from .printer.manager import PrinterManager

# A file transfer starts nothing, so a failed one is safe to repeat.
UPLOAD_TRIES = 3
UPLOAD_WAIT_S = 5.0
# After a finished print the head goes here, so its position is known again.
PARK_X, PARK_Y, PARK_Z = 0.0, 255.0, 200.0
PARK_TOP = 250.0          # used when the part's height is not known
# Extra time after a bed clear's estimate before anything else may be sent.
CLEAR_MARGIN_S = 30.0

DEFAULT_OPTIONS = {
    "bed_levelling": True, "flow_cali": False, "vibration_cali": False,
    "timelapse": False, "use_ams": False, "ams_mapping": [],
}


class JobService:
    def __init__(self, db: Database, library: Library, manager: PrinterManager,
                 control: ControlService, monitor: Monitor):
        self.db, self.library, self.manager = db, library, manager
        self.control, self.monitor = control, monitor
        self._start_lock = threading.Lock()
        self.transfer: dict | None = None
        self.submitting_queue_id: int | None = None
        control.pending_reason = self._pending_reason
        monitor.on_print_finished = self._print_finished
        # A half-done clear never carries over a restart: a person has to look.
        self.db.set_setting("failed_clear", None)

    def _pending_reason(self) -> str | None:
        record = self.monitor.open_print()
        if self._start_lock.locked() or (record and record["state"] == "starting"):
            return "A print is being started; wait until it is running"
        return None

    # -- queue state ---------------------------------------------------------
    @property
    def paused(self) -> bool:
        return bool(self.db.get_setting("queue_paused", True))

    def set_paused(self, paused: bool, reason: str | None = None) -> None:
        self.db.set_setting("queue_paused", paused)
        self.db.set_setting("queue_reason", reason if paused else None)

    def add(self, file_id: int, plate: int, copies: int | None = 1, priority: int = 0,
            options: dict | None = None) -> int:
        row = self.library.get(file_id)
        meta = self.library.plate(row, plate)
        if meta["errors"]:
            raise Refused("; ".join(meta["errors"]))
        if copies is not None and not 1 <= copies <= 10000:
            raise Refused("Copies must be 1-10000, or unlimited")
        position = self.db.row("SELECT COALESCE(MAX(position),0)+1 AS p FROM queue")["p"]
        return self.db.insert(
            "queue", file_id=file_id, plate=plate, position=position, priority=priority,
            copies=copies, options=json.dumps({**DEFAULT_OPTIONS, **(options or {})}),
            created_at=time.time(), simulated=int(self.manager.is_simulated),
        )

    def _item(self, item_id: int) -> dict:
        item = self.db.one("SELECT * FROM queue WHERE id=?", (item_id,))
        if not item:
            raise KeyError("Queue item not found")
        return item

    def update(self, item_id: int, changes: dict) -> None:
        item = self._item(item_id)
        values: dict = {}
        if "copies" in changes:
            copies = changes["copies"]
            if copies is not None and not max(item["completed"], 1) <= copies <= 10000:
                raise Refused("Copies cannot be below the number already completed")
            values["copies"] = copies
            if item["state"] == "done" and (copies is None or copies > item["completed"]):
                values["state"] = "pending"
        if changes.get("priority") is not None:
            values["priority"] = changes["priority"]
        if changes.get("held") is not None:
            if item["state"] in ("active", "done"):
                raise Refused("This item cannot be held right now")
            values["state"] = "held" if changes["held"] else "pending"
        if changes.get("auto_next") is not None:
            if changes["auto_next"] and not changes.get("confirm"):
                raise NeedsConfirmation(
                    "Print this without anyone checking the plate, starting with the first copy? Only tick "
                    "this if the file's own G-code pushes the part off. A1 Studio cannot see the plate: anything "
                    "already on it, or a part that stays stuck, gets hit and can damage the printer."
                )
            options = {**json.loads(item["options"]), "auto_next": changes["auto_next"]}
            values["options"] = json.dumps(options)
        if values:
            self.db.update("queue", item_id, **values)

    def remove(self, item_id: int) -> None:
        if item_id == self.submitting_queue_id:
            raise Refused("This item is being sent to the printer")
        if self._item(item_id)["state"] == "active":
            raise Refused("This item is printing; stop the print first")
        self.db.execute("DELETE FROM queue WHERE id=?", (item_id,))

    def reorder(self, ids: list[int]) -> None:
        current = {r["id"] for r in self.db.all("SELECT id FROM queue")}
        if len(ids) != len(set(ids)) or set(ids) != current:
            raise Refused("The queue changed; reload and try again")
        with self.db.transaction():
            for position, item_id in enumerate(ids, start=1):
                self.db.update("queue", item_id, position=position)

    def next_item(self) -> dict | None:
        # A job queued while simulating must never start on a real printer, or the reverse.
        return self.db.one(
            "SELECT * FROM queue WHERE state='pending' AND (copies IS NULL OR completed<copies) "
            "AND simulated=? ORDER BY priority DESC, position LIMIT 1", (int(self.manager.is_simulated),)
        )

    def overview(self) -> dict:
        items = self.db.all(
            "SELECT q.*, f.name AS file_name, f.sha256, f.meta FROM queue q "
            "JOIN files f ON f.id=q.file_id ORDER BY q.priority DESC, q.position"
        )
        seconds = grams = 0.0
        unlimited = unknown = False
        telemetry = self.manager.status()["telemetry"]
        left = telemetry["remaining_min"] if telemetry["busy"] else None
        for item in items:
            meta = json.loads(item.pop("meta"))
            plate = next(p for p in meta["plates"] if p["index"] == item["plate"])
            item["options"] = json.loads(item["options"])
            item["print_seconds"], item["weight_g"] = plate["print_seconds"], plate["weight_g"]
            item["has_thumbnail"] = bool(plate["thumbnail"])
            item["remaining"] = None if item["copies"] is None else max(0, item["copies"] - item["completed"])
            if item["state"] in ("done", "held"):
                continue
            if item["remaining"] is None:
                unlimited = True
                continue
            unknown = unknown or plate["print_seconds"] is None
            seconds += (plate["print_seconds"] or 0) * item["remaining"]
            if item["state"] == "active" and left is not None and item["remaining"] and plate["print_seconds"]:
                # The running copy is partly done: count only what the printer says is left.
                seconds += left * 60 - plate["print_seconds"]
            grams += (plate["weight_g"] or 0) * item["remaining"]
        # The running job comes round again if it has copies beyond the current one.
        usable = [i for i in items if bool(i["simulated"]) == self.manager.is_simulated]
        upcoming = next((i for i in usable if (i["state"] == "pending" and i["remaining"] != 0)
                         or (i["state"] == "active" and (i["remaining"] is None or i["remaining"] > 1))), None)
        return {
            "paused": self.paused,
            "reason": self.db.get_setting("queue_reason"),
            "plate_clear": self.control.plate_clear,
            "items": items,
            "active": next((i["id"] for i in items if i["state"] == "active"), None),
            "next": upcoming["id"] if upcoming else None,
            "remaining_seconds": seconds,
            "remaining_grams": round(grams, 1),
            "has_unlimited": unlimited,
            "estimate_incomplete": unknown,
            "transfer": self.transfer,
            "clear_failed": bool(self.db.get_setting("clear_failed")),
        }

    # -- clearing a failed print ---------------------------------------------
    def set_clear_failed(self, enabled: bool, confirm: bool = False) -> None:
        if enabled:
            if not self.manager.is_simulated and not self.db.get_setting("eject_allowed"):
                raise Refused("First do a Clear bed dry run on your printer, watch it, and allow clearing")
            if not confirm:
                raise NeedsConfirmation(
                    "When a queued print with Start without me fails, A1 Studio will push it off with nobody "
                    "watching and start the next copy. It cannot see whether the part came off: a stuck part gets "
                    "hit again and can damage the printer. This has never run on a real A1."
                )
        else:
            self.db.set_setting("failed_clear", None)
        self.db.set_setting("clear_failed", enabled)

    def _plan_failed_clear(self, item: dict | None, record: dict) -> bool:
        """Whether this failure may be cleared automatically; remembers what to do."""
        if not item or record["state"] != "failed" or not self.db.get_setting("clear_failed"):
            return False
        if not json.loads(item["options"]).get("auto_next") or not record["file_id"]:
            return False
        last = self.db.all("SELECT state FROM prints WHERE queue_id=? ORDER BY id DESC LIMIT 2", (item["id"],))
        if len(last) == 2 and all(p["state"] == "failed" for p in last):
            self.monitor.notify("queue", "warning", "Failed twice in a row: not clearing again")
            return False
        try:
            plate = self.library.plate(self.library.get(record["file_id"]), record["plate"] or 1)
        except KeyError:
            return False
        # How tall the part got. Without both numbers it is not safe to guess.
        layer = self.manager.status()["telemetry"]["layer"]
        if layer is None or not plate.get("layer_height") or not plate.get("max_z"):
            self.monitor.notify("queue", "warning", "Failed print height unknown: clear the bed yourself")
            return False
        height = round(max(1.0, min(layer * plate["layer_height"], plate["max_z"])), 1)
        self.db.set_setting("failed_clear", {"height": height, "done_at": None, "waiting": None})
        return True

    def _clear_failed_tick(self, pending: dict) -> None:
        """One step at a time: cool, push, wait for the moves, then let the queue go on."""
        status = self.manager.status()
        telemetry = status["telemetry"]
        if not status["connected"] or telemetry["gcode_state"] not in IDLE_STATES:
            return
        if pending["done_at"]:
            if time.time() >= pending["done_at"] and not self.control.motion_busy_for():
                self.db.set_setting("failed_clear", None)
                self.db.set_setting("part_on_plate", False)
                self.control.set_plate_clear(True)
                self.monitor.notify("queue", "info", "Failed print pushed off (not checked); carrying on")
            return
        waiting = None
        if telemetry["errors"]:
            waiting = "the printer still reports an error"
        elif telemetry["bed_temp"] is None or telemetry["bed_temp"] > eject.MAX_BED_TEMP:
            waiting = f"the bed to cool to {eject.MAX_BED_TEMP:g} C"
        if waiting:
            if telemetry["bed_target"]:
                self.control.set_bed(0, confirm=True)
            if pending["waiting"] != waiting:
                self.db.set_setting("failed_clear", {**pending, "waiting": waiting})
                self.monitor.notify("queue", "info", f"Before clearing the failed print, waiting for {waiting}")
            return
        height = pending["height"]
        style = "tall" if height > eject.SHORT_MAX else "short"
        try:
            # Every lock of the Clear bed button still applies, homing included.
            self.control.eject(height, style, confirm=True)
        except (Refused, NeedsConfirmation) as exc:
            self.db.set_setting("failed_clear", None)
            self.set_paused(True, f"The failed print was not cleared: {exc}")
            self.monitor.notify("queue", "warning", f"Queue paused: {exc}")
            return
        seconds = eject.plan(height, style)["seconds"]
        self.db.set_setting("failed_clear", {**pending, "done_at": time.time() + seconds + CLEAR_MARGIN_S})
        self.monitor.notify("queue", "info", f"Pushing the failed {height:g} mm print off the bed")

    # -- submission ----------------------------------------------------------
    def preflight(self, file_id: int, plate_index: int, options: dict) -> dict:
        row = self.library.get(file_id)
        plate = self.library.plate(row, plate_index)
        status = self.manager.status()
        telemetry = status["telemetry"]
        errors, warnings = check_plate(self.db, plate, telemetry, options)
        if plate.get("sample") and not self.manager.is_simulated:
            errors.append("This is the simulator's sample file; it can never be sent to a printer")
        if not status["connected"]:
            errors.append("Printer is not connected")
        else:
            if telemetry["gcode_state"] not in IDLE_STATES:
                errors.append(f"Printer is {telemetry['gcode_state'] or 'not reporting its state'}")
            if telemetry["developer_mode"] is False:
                errors.append("Developer Mode is off, so the printer will reject commands")
            if telemetry["sdcard"] is False:
                errors.append("No microSD card in the printer")
        for capability in ("file_upload", "print_start"):
            if status["connected"] and (reason := self.manager.unavailable(capability)):
                errors.append(reason)
                break
        if self.monitor.open_print():
            errors.append("Another print is already being started or tracked")
        nozzle, source = installed_nozzle(self.db, telemetry)
        return {"errors": errors, "warnings": warnings, "plate_clear": self.control.plate_clear,
                "nozzle": nozzle, "nozzle_source": source}

    def start(self, file_id: int, plate_index: int, options: dict, *, plate_confirmed: bool = False,
              accept_warnings: bool = False, queue_id: int | None = None) -> int:
        """Upload, verify and start one copy. Returns the print record id."""
        if not self._start_lock.acquire(blocking=False):
            raise Refused("A print is already being submitted")
        try:
            options = {**DEFAULT_OPTIONS, **options}
            self.submitting_queue_id = queue_id
            report = self.preflight(file_id, plate_index, options)
            if report["errors"]:
                raise Refused("; ".join(report["errors"]))
            # One prompt carries every open question.
            questions = []
            if not (self.control.plate_clear or plate_confirmed):
                questions.append("Confirm that the build plate is empty before printing.")
            if report["warnings"] and not accept_warnings:
                questions.append(" ".join(report["warnings"]) + " Print anyway?")
            if questions:
                raise NeedsConfirmation(" ".join(questions))
            return self._submit(file_id, plate_index, options, queue_id)
        finally:
            self.submitting_queue_id = None
            self.transfer = None
            self._start_lock.release()

    def _submit(self, file_id: int, plate_index: int, options: dict, queue_id: int | None) -> int:
        row = self.library.get(file_id)
        plate = self.library.plate(row, plate_index)
        self.library.verify_integrity(row)
        remote = self.library.remote_name(row)
        storage = self.manager.storage
        if storage is None:
            raise Refused("Printer is not connected")

        link = self.manager.link
        plate_was_clear = self.control.plate_clear

        def progress(sent: int, total: int) -> None:
            self.transfer = {"name": row["name"], "sent": sent, "total": total}

        for attempt in range(1, UPLOAD_TRIES + 1):
            try:
                storage.upload(self.library.path_of(row), remote, progress)
                break
            except StorageError as exc:
                if attempt == UPLOAD_TRIES or not self.manager.connected:
                    raise Refused(f"{exc} (tried {attempt} times)") from exc
                self.monitor.notify("print", "warning", f"Upload failed, trying again: {exc}")
                time.sleep(UPLOAD_WAIT_S * attempt)

        # The upload can take minutes: look at the printer again before committing.
        telemetry = self.manager.status()["telemetry"]
        if not self.manager.connected or telemetry["gcode_state"] not in IDLE_STATES or self.monitor.open_print():
            raise Refused("The printer's state changed during the upload; nothing was started")
        if self.manager.link is not link or (plate_was_clear and not self.control.plate_clear):
            raise Refused("The connection or plate status changed during the upload; nothing was started")
        if queue_id and (self.paused or not self.db.one(
                "SELECT 1 FROM queue WHERE id=? AND state='pending'", (queue_id,))):
            raise Refused("The queue was paused or changed during the upload; nothing was started")
        self.library.get(file_id)
        self.db.set_setting("name_before_submit", telemetry["subtask_name"])

        nozzle = self.db.one("SELECT id FROM nozzles WHERE active=1")
        job_name = remote.removesuffix(".gcode.3mf")
        with self.db.transaction():
            self.db.set_setting("plate_clear", False)
            self.db.set_setting("stop_requested", False)
            print_id = self.db.insert(
                "prints", file_id=file_id, plate=plate_index, queue_id=queue_id, name=job_name,
                state="starting", source="studio", simulated=int(self.manager.is_simulated),
                started_at=time.time(), filament_g=plate["weight_g"],
                nozzle_id=nozzle["id"] if nozzle else None,
            )
            if queue_id:
                self.db.update("queue", queue_id, state="active")

        use_ams, mapping = resolve_mapping(plate, telemetry, options)
        payload = commands.project_file(
            remote, plate_index, row["md5"], job_name,
            bed_levelling=options["bed_levelling"], flow_cali=options["flow_cali"],
            vibration_cali=options["vibration_cali"], timelapse=options["timelapse"],
            use_ams=use_ams, ams_mapping=mapping,
        )
        if use_ams and self.db.get_setting("auto_refill", True):
            self._enable_auto_refill()
        self.control.position.forget()
        result = self.manager.send(payload, timeout=15.0)
        self.db.insert("commands", ts=time.time(), action=f"Print {row['name']}",
                       payload=json.dumps(payload), status=result.status, detail=result.detail)
        if result.status in ("rejected", "not_sent"):
            # Definitely not started, so the plate is still as the user left it.
            with self.db.transaction():
                self.db.update("prints", print_id, state="cancelled", ended_at=time.time(),
                               duration_s=0, error=result.detail)
                self.db.set_setting("plate_clear", plate_was_clear)
                if queue_id:
                    self.db.update("queue", queue_id, state="pending")
            self.set_paused(True, result.detail)
            raise Refused(result.detail or "The printer did not accept the print")
        self.monitor.notify("print", "info", f"Sent {row['name']} (plate {plate_index}) to the printer")
        return print_id

    def _enable_auto_refill(self) -> None:
        """Ask the printer to carry on from a matching spool when one runs out.

        Best effort: a refusal is reported but never stops the print.
        """
        payload = commands.print_option("auto_switch_filament", True)
        result = self.manager.send(payload)
        self.db.insert("commands", ts=time.time(), action="Auto refill on",
                       payload=json.dumps(payload), status=result.status, detail=result.detail)
        if not result.ok:
            self.monitor.notify("print", "warning",
                                "Auto refill could not be switched on; check it on the printer screen")

    # -- engine --------------------------------------------------------------
    def tick(self) -> None:
        """Start the next queued copy if, and only if, every condition holds."""
        if self.monitor.open_print() or self._park():
            return
        if self.paused or self.control.motion_busy_for():
            return
        if pending := self.db.get_setting("failed_clear"):
            self._clear_failed_tick(pending)
            return
        status = self.manager.status()
        if not status["connected"] or status["telemetry"]["gcode_state"] not in IDLE_STATES:
            return
        item = self.next_item()
        if not item:
            return
        unchecked = not self.control.plate_clear
        if unchecked and not self._may_start_unchecked(item):
            return
        try:
            # Warnings are not auto-accepted unless the user accepted them for this item.
            options = json.loads(item["options"])
            self.start(item["file_id"], item["plate"], options, queue_id=item["id"],
                       plate_confirmed=unchecked, accept_warnings=bool(options.get("accept_warnings")))
        except (Refused, NeedsConfirmation, KeyError) as exc:
            if not self.paused:
                self.set_paused(True, str(exc))
            self.monitor.notify("queue", "warning", f"Queue paused: {exc}")

    def _may_start_unchecked(self, item: dict) -> bool:
        """A ticked item starts with nobody watching, unless a part is known to be on the plate."""
        return bool(json.loads(item["options"]).get("auto_next")) and not self.db.get_setting("part_on_plate")

    def _print_finished(self, record: dict) -> None:
        item = self.db.one("SELECT * FROM queue WHERE id=?", (record["queue_id"] or -1,))
        outcome = record["state"]
        self._position_after(record)
        self._plan_park(record)
        if item:
            completed = item["completed"] + (outcome == "success")
            failed = item["failed"] + (outcome == "failed")
            done = item["copies"] is not None and completed >= item["copies"]
            self.db.update("queue", item["id"], completed=completed, failed=failed,
                           state="done" if done else "pending")
        clearing = not self.paused and self._plan_failed_clear(item, record)
        if outcome != "success" and not clearing:
            if not self.paused:
                self.set_paused(True, f"Last print {outcome}. Take everything off the plate, check the "
                                      "nozzle is clean, then confirm the plate and resume")
        clears = self._clears_itself(item, record)
        self.db.set_setting("part_on_plate", not clears)
        if clearing:
            self.monitor.notify("queue", "warning", "Print failed: it will be pushed off once the bed is cool")
        elif clears and not self.paused:
            self.control.set_plate_clear(True)
            if self.next_item():
                self.monitor.notify("queue", "info", "This file clears the bed: starting the next copy unchecked")
        elif not self.paused and self.next_item():
            self.monitor.notify("queue", "warning", "Queue is waiting: clear the build plate and confirm")

    # -- parking -------------------------------------------------------------
    def _plan_park(self, record: dict) -> None:
        """Only a move: nothing is pushed off. It is sent from the background loop."""
        if record["state"] != "success":
            return
        height = None
        if record["source"] == "studio" and record["file_id"]:
            try:
                height = self.library.plate(self.library.get(record["file_id"]), record["plate"] or 1).get("max_z")
            except KeyError:
                pass
        # Above the part, in case it is still there.
        z = PARK_TOP if not height else min(max(PARK_Z, height + eject.CLEARANCE), PARK_TOP)
        self.db.set_setting("park_z", z)

    def _park(self) -> bool:
        """Send the planned park move. True if the printer is now busy with it."""
        z = self.db.get_setting("park_z")
        status = self.manager.status()
        if not z or not status["connected"] or status["telemetry"]["gcode_state"] not in IDLE_STATES:
            return False
        self.db.set_setting("park_z", None)
        try:
            self.control.move_absolute({"x": PARK_X, "y": PARK_Y, "z": z}, confirm=True)
        except (Refused, NeedsConfirmation) as exc:
            # Not homed, say. Parking is a convenience: it never holds the queue up.
            self.monitor.notify("print", "warning", f"Could not park after the print: {exc}")
            return False
        return True

    def _clears_itself(self, item: dict | None, record: dict) -> bool:
        """The owner said this file removes its own part, and it ran to the end while watched."""
        if not item or record["state"] != "success" or not self.manager.connected:
            return False
        if not json.loads(item["options"]).get("auto_next"):
            return False
        return not self.db.one(
            "SELECT 1 FROM recovery_sessions WHERE print_id=? AND interrupted_at IS NOT NULL", (record["id"],))

    def _position_after(self, record: dict) -> None:
        """A finished file of ours leaves the head where its last moves put it."""
        self.control.position.forget()
        if record["state"] != "success" or record["source"] != "studio" or not record["file_id"]:
            return
        try:
            row = self.library.get(record["file_id"])
            gcode = self.library.plate(row, record["plate"])["gcode"]
            self.control.position.set(end_of_print(self.library.path_of(row), gcode))
        except (KeyError, OSError, ValueError):
            pass  # the file was removed; the position simply stays unknown

    def confirm_plate_clear(self) -> None:
        status = self.manager.status()
        if not status["connected"]:
            # It would stay true over anything printed while the printer was out of sight.
            raise Refused("Connect to the printer before confirming the plate")
        if status["telemetry"]["busy"]:
            raise Refused("The printer is still busy")
        if self.monitor.open_print():
            raise Refused("A print is still being tracked")
        self.db.set_setting("part_on_plate", False)
        # Someone looked and took it off, so there is nothing left to push.
        self.db.set_setting("failed_clear", None)
        self.control.set_plate_clear(True)
