"""Every physical action goes through here, with its interlocks.

`confirm=True` means the user has explicitly accepted the warning that was
returned by the first attempt. It never overrides a hard limit.
"""
from __future__ import annotations

import json
import threading
import time
from collections import OrderedDict
from typing import Callable

from . import eject, gcode_safety
from .db import Database
from .errors import NeedsConfirmation, Refused
from .position import Position
from .printer import commands, model
from .printer.filaments import MATERIALS
from .printer.manager import CommandResult, PrinterManager

JOG_MIN, JOG_MAX = 0.05, max(model.BUILD_VOLUME.values())
UNHOMED_JOG_MAX = 10.0
FEED_LIMITS = {"x": (300, 12000, 3000), "y": (300, 12000, 3000), "z": (60, 900, 600)}
MIN_EXTRUDE_TEMP = 170
EXTRUDE_FEED = (30, 900)
IDLE_STATES = {"IDLE", "FINISH", "FAILED"}
PREHEAT = {"PLA": (220, 65), "PETG": (255, 70), "TPU": (230, 35), "ABS": (260, 90)}  # nozzle, bed
# Sent without moving anything, so the tracked position survives them.
STILL = ("Bed ", "Nozzle ", "Part fan", "Light", "Speed", "Feed rate", "Flow", "Preheat", "Cool down")
PARK: dict[str, dict[str, float | None]] = {
    "front": {"y": 250.0}, "top": {"z": 200.0}, "centre": {"x": 128.0, "y": 128.0, "z": 100.0},
}


def _decimals(value: float) -> float:
    if abs(value * 100 - round(value * 100)) > 1e-6:
        raise Refused("Distances support at most two decimal places")
    return round(value, 2)


class ControlService:
    def __init__(self, manager: PrinterManager, db: Database):
        self.manager, self.db = manager, db
        self._motion_lock = threading.Lock()
        self._busy_until = 0.0
        self._requests: OrderedDict[str, dict | None] = OrderedDict()
        self._requests_lock = threading.Lock()
        self.position = Position()
        # Returns why manual actions must wait (a print being started or recovered).
        self.pending_reason: Callable[[], str | None] = lambda: None

    # -- plate ---------------------------------------------------------------
    @property
    def plate_clear(self) -> bool:
        return bool(self.db.get_setting("plate_clear", False))

    def set_plate_clear(self, clear: bool) -> None:
        self.db.set_setting("plate_clear", clear)

    # -- helpers -------------------------------------------------------------
    def _telemetry(self) -> dict:
        status = self.manager.status()
        if not status["connected"]:
            raise Refused("Printer is not connected")
        if status["telemetry"]["updated_at"] is None:
            raise Refused("Waiting for the first telemetry report from the printer")
        return status["telemetry"]

    def _require_free(self) -> None:
        reason = self.pending_reason()
        if reason:
            raise Refused(reason)

    def _require_idle(self, telemetry: dict, what: str) -> None:
        self._require_free()
        state = telemetry["gcode_state"]
        if state not in IDLE_STATES:
            raise Refused(f"{what} is disabled while the printer is {state or 'in an unknown state'}")

    def _send(self, action: str, payload: dict) -> dict:
        if not action.startswith(STILL):
            self.position.forget()  # movers record where they went once accepted
        result: CommandResult = self.manager.send(payload)
        self.db.insert(
            "commands", ts=time.time(), action=action, payload=json.dumps(payload),
            status=result.status, detail=result.detail,
        )
        if not result.ok:
            raise Refused(result.detail or "Command failed")
        return {**result.as_dict(), "action": action}

    def once(self, request_id: str | None, run) -> dict:
        """Run `run` at most once per client request id (double clicks, retries)."""
        if not request_id:
            return run()
        with self._requests_lock:
            if request_id in self._requests:
                previous = self._requests[request_id]
                if previous is None:
                    raise Refused("This request is already being processed")
                return previous
            self._requests[request_id] = None
        try:
            result = run()
        except BaseException:
            with self._requests_lock:
                self._requests.pop(request_id, None)
            raise
        with self._requests_lock:
            self._requests[request_id] = result
            while len(self._requests) > 500:
                self._requests.popitem(last=False)
        return result

    def motion_busy_for(self) -> float:
        return max(0.0, self._busy_until - time.monotonic())

    def _exclusive_motion(self, seconds: float, action: str, payload: dict) -> dict:
        if not self._motion_lock.acquire(blocking=False):
            raise Refused("Another movement is being sent")
        try:
            if self.motion_busy_for() > 0:
                raise Refused("The previous movement is still running")
            result = self._send(action, payload)
            self._busy_until = time.monotonic() + seconds
            return {**result, "busy_seconds": round(seconds, 2)}
        finally:
            self._motion_lock.release()

    def _require_plate(self, confirm: bool, what: str) -> None:
        if not self.plate_clear and not confirm:
            raise NeedsConfirmation(
                f"The build plate has not been confirmed clear. {what} could hit a printed part. "
                "Check the printer before continuing."
            )

    # -- temperatures, fan, light, speed -------------------------------------
    def set_bed(self, celsius: int, confirm: bool = False) -> dict:
        telemetry = self._telemetry()
        if not 0 <= celsius <= model.BED_MAX:
            raise Refused(f"Bed temperature must be 0-{model.BED_MAX} C")
        if telemetry["busy"] and not confirm:
            raise NeedsConfirmation("A print is active. Changing the bed temperature can ruin it.")
        return self._send(f"Bed {celsius} C", commands.bed_temp(celsius))

    def set_nozzle(self, celsius: int, confirm: bool = False) -> dict:
        telemetry = self._telemetry()
        if not 0 <= celsius <= model.NOZZLE_MAX:
            raise Refused(f"Nozzle temperature must be 0-{model.NOZZLE_MAX} C")
        warnings = []
        if telemetry["busy"]:
            warnings.append("A print is active. Changing the nozzle temperature can ruin it.")
        tray_id = telemetry["active_tray"]
        tray = next((t for t in telemetry["trays"] if t["id"] == tray_id), None)
        if tray and tray["nozzle_max"] and celsius > tray["nozzle_max"]:
            warnings.append(
                f"{celsius} C is above the {tray['nozzle_max']} C maximum of the loaded "
                f"{tray['material'] or 'filament'}."
            )
        if warnings and not confirm:
            raise NeedsConfirmation(" ".join(warnings))
        return self._send(f"Nozzle {celsius} C", commands.nozzle_temp(celsius))

    def set_fan(self, percent: int, confirm: bool = False) -> dict:
        telemetry = self._telemetry()
        if not 0 <= percent <= 100:
            raise Refused("Fan speed must be 0-100 %")
        if telemetry["busy"] and not confirm:
            raise NeedsConfirmation(
                "A print is active. The file's own fan commands will override this value."
            )
        return self._send(f"Part fan {percent}%", commands.part_fan(percent))

    def set_light(self, on: bool) -> dict:
        self._telemetry()
        return self._send(f"Light {'on' if on else 'off'}", commands.light(on))

    def set_speed_level(self, level: int) -> dict:
        telemetry = self._telemetry()
        if level not in model.SPEED_LEVELS:
            raise Refused("Unknown speed mode")
        if not telemetry["busy"]:
            raise Refused("Speed modes apply to a running print")
        return self._send(f"Speed mode {model.SPEED_LEVELS[level][0]}", commands.print_speed(level))

    def set_feed_rate(self, percent: int, confirm: bool = False) -> dict:
        self._telemetry()
        if not 50 <= percent <= 166:
            raise Refused("Speed percentage must be 50-166 %")
        if not confirm:
            raise NeedsConfirmation(
                "Custom speed percentage (M220) is not verified on the A1. Use the speed modes "
                "if you want the supported behaviour."
            )
        return self._send(f"Feed rate {percent}% (M220)", commands.feed_rate(percent))

    def set_flow_rate(self, percent: int, confirm: bool = False) -> dict:
        self._telemetry()
        if not 75 <= percent <= 125:
            raise Refused("Flow rate must be 75-125 %")
        if not confirm:
            raise NeedsConfirmation(
                "Flow override (M221) is not verified on the A1 and is not reported back by the "
                "printer. A new print resets it."
            )
        return self._send(f"Flow {percent}% (M221)", commands.flow_rate(percent))

    # -- print control -------------------------------------------------------
    def pause(self) -> dict:
        if self._telemetry()["gcode_state"] != "RUNNING":
            raise Refused("No running print to pause")
        return self._send("Pause", commands.pause())

    def resume(self, confirm: bool = False) -> dict:
        telemetry = self._telemetry()
        if telemetry["gcode_state"] != "PAUSE":
            raise Refused("The print is not paused")
        faults = [e["code"] for e in telemetry["errors"]]
        if faults and not confirm:
            raise NeedsConfirmation(
                f"The printer is reporting {', '.join(faults)}. Fix the cause at the printer before resuming.")
        return self._send("Resume", commands.resume())

    def stop(self, confirm: bool = False) -> dict:
        if not self._telemetry()["busy"]:
            raise Refused("No print to stop")
        if not confirm:
            raise NeedsConfirmation("Stop the print? It cannot be resumed afterwards.")
        self.db.set_setting("stop_requested", True)
        return self._send("Stop", commands.stop())

    def clear_error(self) -> dict:
        self._telemetry()
        return self._send("Clear error", commands.clear_error())

    def skip_objects(self, ids: list[int], confirm: bool = False) -> dict:
        if self._telemetry()["gcode_state"] not in ("RUNNING", "PAUSE"):
            raise Refused("Objects can only be skipped during a print")
        if not ids or len(ids) > 64 or any(i < 0 for i in ids):
            raise Refused("Choose between 1 and 64 objects")
        if not confirm:
            raise NeedsConfirmation(f"Skip {len(ids)} object(s)? This cannot be undone.")
        return self._send("Skip objects", commands.skip_objects(sorted(set(ids))))

    # -- motion --------------------------------------------------------------
    def home(self, axes: str = "", confirm: bool = False) -> dict:
        telemetry = self._telemetry()
        self._require_idle(telemetry, "Homing")
        axes = axes.upper()
        if axes not in ("", "X", "Y", "Z"):
            raise Refused("Choose X, Y, Z or all axes")
        self._require_plate(confirm, "Homing")
        label = f"Home {axes or 'all'}"
        return self._exclusive_motion(12.0 if axes != "" else 30.0, label, commands.home(axes))

    def jog(self, axis: str, distance: float, feed: int | None = None, confirm: bool = False) -> dict:
        telemetry = self._telemetry()
        self._require_idle(telemetry, "Jogging")
        axis = axis.lower()
        if axis not in FEED_LIMITS:
            raise Refused("Axis must be X, Y or Z")
        distance = _decimals(distance)
        if not JOG_MIN <= abs(distance) <= JOG_MAX:
            raise Refused(f"Distance must be between {JOG_MIN} and {JOG_MAX:g} mm")
        low, high, default = FEED_LIMITS[axis]
        feed = default if feed is None else feed
        if not low <= feed <= high:
            raise Refused(f"{axis.upper()} speed must be {low}-{high} mm/min")
        homed = (telemetry["homed"] or {}).get(axis, False)
        warnings = []
        if not homed:
            if axis == "z" and distance < 0:
                raise Refused("Home Z before moving down: the nozzle height is unknown")
            if abs(distance) > UNHOMED_JOG_MAX:
                raise Refused(
                    f"{axis.upper()} is not homed; moves are limited to {UNHOMED_JOG_MAX:g} mm"
                )
            warnings.append(
                f"{axis.upper()} is not homed, so the printer cannot enforce travel limits."
            )
        # Every warning goes into one prompt: a single "yes" must have seen them all.
        if not self.plate_clear and (axis != "z" or distance < 0):
            warnings.append(
                "The build plate has not been confirmed clear; this move could hit a printed part."
            )
        start = self.position.get()[axis]
        if homed and start is not None and not -0.01 <= start + distance <= model.BUILD_VOLUME[axis] + 0.01:
            raise Refused(f"{axis.upper()} would leave the printer's travel: it is at {start:g} mm "
                          f"of 0-{model.BUILD_VOLUME[axis]:g}")
        if warnings and not confirm:
            raise NeedsConfirmation(" ".join(warnings))
        seconds = abs(distance) / (feed / 60) + 0.4
        before = self.position.get()
        result = self._exclusive_motion(
            seconds, f"Jog {axis.upper()} {distance:+g} mm", commands.jog(axis, distance, feed)
        )
        self.position.shift(before, axis, distance)
        return result

    def home_to_centre(self, confirm: bool = False) -> dict:
        """Home every axis, then go to a known spot so the position can be followed."""
        telemetry = self._telemetry()
        self._require_idle(telemetry, "Homing")
        spot = {a: float(v) for a, v in PARK["centre"].items() if v is not None}
        if not confirm:
            raise NeedsConfirmation(
                f"Home all axes, then move to X {spot['x']:g}, Y {spot['y']:g}, Z {spot['z']:g}? "
                "The build plate must be empty."
            )
        away = commands.move_absolute(dict(spot), FEED_LIMITS["x"][2], FEED_LIMITS["z"][2], True)
        block = commands.home("")["print"]["param"].rstrip("\n") + "\n" + away["print"]["param"]
        result = self._exclusive_motion(45.0, "Home all and centre", commands.gcode(block))
        self.position.set(dict(spot))
        return result

    def move_absolute(self, targets: dict[str, float | None], feed_xy: int | None = None,
                      feed_z: int | None = None, confirm: bool = False) -> dict:
        telemetry = self._telemetry()
        self._require_idle(telemetry, "Positioning")
        wanted = {a: _decimals(v) for a, v in targets.items() if v is not None}
        if not wanted or set(wanted) - {"x", "y", "z"}:
            raise Refused("Enter at least one of X, Y or Z")
        homed = telemetry["homed"] or {}
        if not all(homed.get(a) for a in "xyz"):
            raise Refused("Home all axes before moving to absolute coordinates")
        for axis, value in wanted.items():
            low = 0.2 if axis == "z" else 0.0
            if not low <= value <= model.BUILD_VOLUME[axis]:
                raise Refused(f"{axis.upper()} must be {low:g}-{model.BUILD_VOLUME[axis]:g} mm")
        feed_xy = feed_xy or FEED_LIMITS["x"][2]
        feed_z = feed_z or FEED_LIMITS["z"][2]
        if not 300 <= feed_xy <= 12000 or not 60 <= feed_z <= 900:
            raise Refused("Movement speed is out of range")
        if not confirm:
            where = ", ".join(f"{a.upper()} {v:g}" for a, v in wanted.items())
            raise NeedsConfirmation(
                f"Move to {where} mm? The current position is not reported by the printer, so make "
                "sure the whole path is clear. Raise Z first if anything is on the plate."
            )
        # Without position feedback the worst case is a full-length traverse.
        seconds = max((model.BUILD_VOLUME[a] / ((feed_z if a == "z" else feed_xy) / 60)
                       for a in wanted), default=1.0)
        z_first = wanted.get("z", 0) >= 20
        before = self.position.get()
        result = self._exclusive_motion(
            seconds, "Move to " + " ".join(f"{a.upper()}{v:g}" for a, v in wanted.items()),
            commands.move_absolute(wanted, feed_xy, feed_z, z_first),
        )
        self.position.set({**before, **wanted})
        return result

    # -- filament ------------------------------------------------------------
    def _require_hot(self, telemetry: dict) -> None:
        self._require_free()
        if telemetry["gcode_state"] not in IDLE_STATES | {"PAUSE"}:
            raise Refused("Filament cannot be moved manually during a print")
        actual, target = telemetry["nozzle_temp"], telemetry["nozzle_target"]
        if actual is None or actual < MIN_EXTRUDE_TEMP or (target or 0) < MIN_EXTRUDE_TEMP:
            raise Refused(
                f"Cold extrusion blocked: heat the nozzle to at least {MIN_EXTRUDE_TEMP} C "
                "(use your filament's printing temperature) and wait for it"
            )

    def extrude(self, distance: float, feed: int = 180) -> dict:
        telemetry = self._telemetry()
        self._require_hot(telemetry)
        distance = _decimals(distance)
        if not 0.1 <= abs(distance) <= 100:
            raise Refused("Length must be 0.1-100 mm")
        if not EXTRUDE_FEED[0] <= feed <= EXTRUDE_FEED[1]:
            raise Refused(f"Extrusion speed must be {EXTRUDE_FEED[0]}-{EXTRUDE_FEED[1]} mm/min")
        word = "Extrude" if distance > 0 else "Retract"
        return self._exclusive_motion(
            abs(distance) / (feed / 60) + 0.4, f"{word} {abs(distance):g} mm",
            commands.extrude(distance, feed),
        )

    def change_filament(self, load: bool, tray_id: int, temperature: int, confirm: bool = False) -> dict:
        telemetry = self._telemetry()
        self._require_free()
        if telemetry["gcode_state"] not in IDLE_STATES | {"PAUSE"}:
            raise Refused("Filament cannot be changed during a print")
        if load and tray_id not in {t["id"] for t in telemetry["trays"]}:
            raise Refused("That filament slot is not reported by the printer")
        if not MIN_EXTRUDE_TEMP <= temperature <= model.NOZZLE_MAX:
            raise Refused(f"Temperature must be {MIN_EXTRUDE_TEMP}-{model.NOZZLE_MAX} C")
        if not confirm:
            raise NeedsConfirmation(
                f"The printer will heat to {temperature} C and move on its own to "
                f"{'load' if load else 'unload'} filament. Stay near the printer."
            )
        return self._send(
            "Load filament" if load else "Unload filament",
            commands.change_filament(load, tray_id, temperature),
        )

    def set_slot(self, tray_id: int, material: str, color: str) -> dict:
        """Record a spool's material and colour on the printer. Moves nothing."""
        telemetry = self._telemetry()
        self._require_free()
        if telemetry["gcode_state"] not in IDLE_STATES | {"PAUSE"}:
            raise Refused("Slot settings cannot be changed during a print")
        if tray_id not in {t["id"] for t in telemetry["trays"]}:
            raise Refused("That filament slot is not reported by the printer")
        if material not in MATERIALS:
            raise Refused(f"Choose one of: {', '.join(MATERIALS)}")
        color = color.lstrip("#")
        if len(color) != 6 or any(c not in "0123456789abcdefABCDEF" for c in color):
            raise Refused("Colours are six hex digits, such as #FF8800")
        info_idx, low, high = MATERIALS[material]
        return self._send(
            f"Slot {'external' if tray_id == 254 else tray_id + 1}: {material} #{color.upper()}",
            commands.filament_setting(tray_id, info_idx, material, color, low, high),
        )

    # -- quick actions -------------------------------------------------------
    def preheat(self, material: str, confirm: bool = False) -> dict:
        telemetry = self._telemetry()
        self._require_idle(telemetry, "Preheating")
        if material not in PREHEAT:
            raise Refused(f"Choose one of: {', '.join(PREHEAT)}")
        nozzle, bed = PREHEAT[material]
        if not confirm:
            raise NeedsConfirmation(f"Heat the nozzle to {nozzle} C and the bed to {bed} C? Stay with the printer.")
        self._send(f"Preheat {material}: bed {bed} C", commands.bed_temp(bed))
        return self._send(f"Preheat {material}: nozzle {nozzle} C", commands.nozzle_temp(nozzle))

    def cooldown(self) -> dict:
        self._require_idle(self._telemetry(), "Cooling down")
        self._send("Cool down: bed off", commands.bed_temp(0))
        self._send("Cool down: nozzle off", commands.nozzle_temp(0))
        return self._send("Cool down: fan off", commands.part_fan(0))

    def park(self, position: str, confirm: bool = False) -> dict:
        """A named absolute move, with every check of a typed one."""
        if position not in PARK:
            raise Refused("Unknown position")
        return self.move_absolute(dict(PARK[position]), confirm=confirm)

    # -- clearing the bed ------------------------------------------------------
    def eject_status(self) -> dict:
        return {"allowed": bool(self.db.get_setting("eject_allowed")),
                "dry_run_done": bool(self.db.get_setting("eject_dry_run")),
                "simulated": self.manager.is_simulated}

    def allow_eject(self, allowed: bool) -> dict:
        if allowed and not self.db.get_setting("eject_dry_run"):
            raise Refused("Do a dry run on your printer first, and watch it")
        self.db.set_setting("eject_allowed", allowed)
        return self.eject_status()

    def eject_history(self) -> list[dict]:
        """One row per dry run or clear; each sends one command per lane."""
        rows = self.db.all("SELECT ts, action, status FROM commands WHERE action LIKE '%bed clear%' ORDER BY id DESC LIMIT 600")
        runs: list[dict] = []
        previous = None
        for row in rows:
            if not previous or previous["action"] != row["action"] or previous["ts"] - row["ts"] > 30:
                runs.append(row)
            previous = row
        return runs[:100]

    def eject(self, height: float, style: str, dry_run: bool = False, confirm: bool = False,
              hit: float | None = None, area: dict | None = None, skip_cooling: bool = False) -> dict:
        telemetry = self._telemetry()
        self._require_idle(telemetry, "Clearing the bed")
        job = eject.plan(height, style, dry_run, hit, area)
        # Homing here could crash into the part, so the printer must already know where it is.
        homed = telemetry["homed"] or {}
        if not all(homed.get(a) for a in "xyz"):
            raise Refused("The printer is not homed. Do not home with a part on the bed: remove it by hand")
        simulated = self.manager.is_simulated
        if not dry_run:
            if not simulated and not self.db.get_setting("eject_allowed"):
                raise Refused("Bed clearing is locked: do a dry run, then allow it on your printer")
            bed = telemetry["bed_temp"]
            if (bed is None or bed > eject.MAX_BED_TEMP) and not skip_cooling:
                now = "unknown" if bed is None else f"{bed:.0f} C"
                raise Refused(f"Wait for the bed to cool to {eject.MAX_BED_TEMP:g} C (now {now}); a warm part stays stuck")
        if not confirm:
            if dry_run:
                question = (f"Dry run: move over the whole bed at Z {job['push_z']:g} mm. Is nothing on the bed "
                            "taller than that?")
            else:
                if style == "tall":
                    question = (f"Knock a {height:g} mm part over with the X rail, {job['hit']:g} mm up "
                                f"(nozzle at Z {job['push_z']:g}), toolhead at X 0? ")
                elif style == "unsure":
                    question = (f"Not sure of the height: sweep the whole bed slowly, nozzle {job['push_z']:g} mm above "
                                "the plate? If the part may be over 30 mm, cancel and enter its height instead. ")
                else:
                    question = f"Push a {height:g} mm part off the bed at Z {job['push_z']:g} mm? "
                if skip_cooling:
                    question += "Cooling is skipped: a warm part may be stuck fast. "
                question += ("Check: nothing is in the back 20 mm of the plate, there is room for the part to fall, "
                             "and you are watching with your hand near the power switch. It cannot be stopped from here.")
            raise NeedsConfirmation(question)
        label = f"{'Dry run of ' if dry_run else ''}{style} bed clear" + ("" if style == "unsure" else f" for {height:g} mm")
        # The first block takes the motion lock for the whole routine, so a move
        # still running refuses it before anything at all is sent.
        first, *rest = job["blocks"]
        result = self._exclusive_motion(job["seconds"], label, commands.gcode(first))
        for block in rest:
            if result["status"] not in ("acked", "unconfirmed"):
                break
            result = self._send(label, commands.gcode(block))
        self.position.set({"x": job["lanes"][-1], "y": eject.FRONT, "z": job["clear_z"]})
        if dry_run:
            if not simulated and result["status"] in ("acked", "unconfirmed"):
                self.db.set_setting("eject_dry_run", True)
        else:
            # Never assume it worked: a person has to look before anything else prints.
            self.set_plate_clear(False)
        return result

    # -- AMS -----------------------------------------------------------------
    def _require_not_printing(self) -> dict:
        telemetry = self._telemetry()
        self._require_free()
        if telemetry["gcode_state"] not in IDLE_STATES | {"PAUSE"}:
            raise Refused("The AMS cannot be operated during a print")
        return telemetry

    def ams_action(self, action: str, confirm: bool = False) -> dict:
        self._require_not_printing()
        if action not in ("resume", "done"):
            raise Refused("Unknown AMS action")
        if not confirm:
            raise NeedsConfirmation("The printer may move and feed filament. Is it safe to continue?")
        return self._send(f"AMS {action}", commands.ams_control(action))

    def read_tag(self, tray_id: int, confirm: bool = False) -> dict:
        telemetry = self._require_not_printing()
        if tray_id == 254 or tray_id not in {t["id"] for t in telemetry["trays"]}:
            raise Refused("That AMS slot is not reported by the printer")
        if not confirm:
            raise NeedsConfirmation("The AMS will turn the spool to read its tag. Continue?")
        return self._send(f"Read tag of slot {tray_id + 1}", commands.ams_read_tag(tray_id))

    def ams_settings(self, on_insert: bool, on_startup: bool, remaining: bool) -> dict:
        self._require_not_printing()
        return self._send("AMS tag reading", commands.ams_read_settings(on_insert, on_startup, remaining))

    # -- calibration and options --------------------------------------------
    def calibrate(self, bed_level: bool, vibration: bool, motor_noise: bool, confirm: bool = False) -> dict:
        telemetry = self._telemetry()
        self._require_idle(telemetry, "Calibration")
        if not (bed_level or vibration or motor_noise):
            raise Refused("Select at least one calibration")
        if not confirm:
            raise NeedsConfirmation(
                "Calibration moves and heats the printer for several minutes. The build plate "
                "must be empty."
            )
        result = self._send("Calibration", commands.calibration(bed_level, vibration, motor_noise))
        # Calibration reports RUNNING; it must not be recorded as a print.
        self.db.set_setting("calibration_started", time.time())
        return result

    def set_option(self, name: str, enabled: bool) -> dict:
        self._telemetry()
        builders = {
            "timelapse": commands.timelapse,
            "camera_record": commands.camera_record,
            "auto_recovery": lambda v: commands.print_option("auto_recovery", v),
            "sound_enable": lambda v: commands.print_option("sound_enable", v),
            "auto_switch_filament": lambda v: commands.print_option("auto_switch_filament", v),
            "air_print_detect": lambda v: commands.print_option("air_print_detect", v),
            # Names from OpenBambuAPI; neither is confirmed on an A1.
            "filament_tangle_detect": lambda v: commands.print_option("filament_tangle_detect", v),
            "nozzle_blob_detect": lambda v: commands.print_option("nozzle_blob_detect", v),
        }
        if name not in builders:
            raise Refused("Unknown option")
        result = self._send(f"{name} {'on' if enabled else 'off'}", builders[name](enabled))
        if name == "auto_switch_filament":
            self.db.set_setting("auto_refill", enabled)  # print starts follow this choice
        return result

    # -- console -------------------------------------------------------------
    def console_gcode(self, text: str, confirm: bool = False) -> dict:
        verdict = gcode_safety.classify(text)
        if verdict["risk"] == "blocked":
            raise Refused(f"Blocked: {verdict['reason']}")
        telemetry = self._telemetry()
        # Send only what was classified: comments are dropped and case normalised.
        lines = [p if p.upper().startswith("M1002") else p.upper()
                 for p in (ln["line"].split(";")[0].strip() for ln in verdict["lines"]) if p]
        if telemetry["busy"] and any(line != "M400" for line in lines):
            # Even mode changes (G91, G92, M83) would corrupt the running job.
            raise Refused("The console only accepts M400 while the printer is busy")
        warnings = []
        # A block can both move and extrude: every kind of line brings its own interlocks.
        risks = {line["risk"] for line in verdict["lines"]}
        codes = [line.split()[0] for line in lines]
        moving = "motion" in risks or any(
            line.split()[0] in ("G0", "G1") and any(w[0] in "XYZ" for w in line.split()[1:]) for line in lines)
        if moving or "G28" in codes:
            self._require_idle(telemetry, "Motion G-code")
            moves = [line for line in lines
                     if line.split()[0] in ("G0", "G1") and any(w[0] in "XYZ" for w in line.split()[1:])]
            if moves and not all((telemetry["homed"] or {}).get(a) for a in "xyz"):
                raise Refused("Home all axes before sending movement G-code")
            if not self.plate_clear:
                warnings.append("The build plate has not been confirmed clear.")
        if "extrude" in risks:
            self._require_hot(telemetry)
        if verdict["risk"] != "safe":
            warnings.insert(0, f"Send this G-code? Risk: {verdict['risk']} ({verdict['reason']}).")
        if warnings and not confirm:
            raise NeedsConfirmation(" ".join(warnings))
        clean = "\n".join(lines)
        if moving:
            clean = f"M211 S\nM211 X1 Y1 Z1\n{clean}\nM211 R"
        return self._send("Console G-code", commands.gcode(clean))
