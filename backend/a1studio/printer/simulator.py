"""A simulated A1 that speaks the same JSON as the real printer.

It exists so that every layer above the transport can be exercised without
hardware. Behaviour is an approximation and proves nothing about a real A1.
"""
from __future__ import annotations

import copy
import re
import shutil
import threading
from pathlib import Path
from typing import Any, Callable

from ..errors import Refused
from .camera import FrameSource
from .ftps import StorageError
from .model import SPEED_LEVELS

AMBIENT = 23.0


class SimulatedStorage:
    def __init__(self, root: Path):
        self.root = Path(root)
        self.root.mkdir(parents=True, exist_ok=True)

    def _path(self, name: str) -> Path:
        path = (self.root / name.lstrip("/")).resolve()
        if not path.is_relative_to(self.root.resolve()):
            raise StorageError("Invalid path")
        return path

    def upload(self, local: Path, name: str, progress=None) -> None:
        shutil.copyfile(local, self._path(name))
        if progress:
            size = local.stat().st_size
            progress(size, size)

    def list(self, path: str = "/") -> list[dict]:
        return [
            {"name": p.name, "dir": p.is_dir(), "size": p.stat().st_size, "modified": ""}
            for p in sorted(self._path(path).iterdir())
        ]

    def delete(self, path: str) -> None:
        try:
            self._path(path).unlink()
        except OSError as exc:
            raise StorageError(str(exc)) from exc

    def download(self, path: str, destination: Path, max_bytes: int = 1 << 30) -> None:
        try:
            shutil.copyfile(self._path(path), destination)
        except OSError as exc:
            raise StorageError(str(exc)) from exc

    def has(self, name: str) -> bool:
        return self._path(name).is_file()


class SimulatedCamera(FrameSource):
    FRAME = Path(__file__).parent / "assets" / "sim_camera.jpg"

    def _run(self) -> None:
        frame = self.FRAME.read_bytes()
        while self._wanted():
            self._publish(frame)
            self._closed.wait(1.0)


class SimulatedPrinter:
    def __init__(self, storage: SimulatedStorage, *, speed: float = 60.0, tick: float = 1.0,
                 auto: bool = True, file_times: bool = False):
        self.storage, self.speed, self.tick_seconds, self.auto = storage, speed, tick, auto
        self.print_seconds = 3600.0
        self.reject_with: str | None = None
        self.silent = False
        self.received: list[dict] = []
        self._lock = threading.RLock()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._on_message: Callable[[dict], None] = lambda _: None
        self._on_status: Callable[[bool, str | None], None] = lambda *_: None
        self.online = False
        self.file_times = file_times  # take duration and layer count from the file
        self.powered, self.gateway_down = True, False
        self._interrupted_job: dict[str, Any] | None = None
        self._elapsed = 0.0
        self._nozzle, self._bed = AMBIENT, AMBIENT
        self.data: dict[str, Any] = {
            "gcode_state": "IDLE", "mc_percent": 0, "mc_remaining_time": 0, "layer_num": 0,
            "total_layer_num": 0, "nozzle_temper": AMBIENT, "nozzle_target_temper": 0,
            "bed_temper": AMBIENT, "bed_target_temper": 0, "cooling_fan_speed": "0",
            "heatbreak_fan_speed": "0", "spd_lvl": 2, "spd_mag": 100, "stg_cur": -1,
            "home_flag": 0, "nozzle_diameter": "0.4", "nozzle_type": "stainless_steel",
            "sdcard": True, "wifi_signal": "-45dBm", "subtask_name": "", "gcode_file": "",
            "print_error": 0, "hms": [], "s_obj": [], "fun": "3EC18FFF9CFF",
            "lights_report": [{"node": "chamber_light", "mode": "on"}],
            "ams": {"ams": [{"id": "0", "tray": [
                {"id": str(i), "tray_type": material, "tray_color": color,
                 "nozzle_temp_min": "190", "nozzle_temp_max": "240", "remain": 100 - 20 * i}
                for i, (material, color) in enumerate((("PLA", "E63946FF"), ("PLA", "1D4ED8FF"),
                                                       ("PLA", "FFD60AFF"), ("PETG", "F8FAFCFF")))
            ]}], "tray_now": "254"},
            "vt_tray": {"id": "254", "tray_type": "PLA", "tray_color": "2BA84AFF",
                        "nozzle_temp_min": "190", "nozzle_temp_max": "240"},
        }

    # -- transport interface -------------------------------------------------
    def start(self, on_message, on_status) -> None:
        self._on_message, self._on_status = on_message, on_status
        self.set_online(True)
        if self.auto:
            self._thread = threading.Thread(target=self._loop, daemon=True, name="a1-sim")
            self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        self.online = False
        self._on_message = lambda _: None
        self._on_status = lambda *_: None

    # -- scenarios ------------------------------------------------------------
    @property
    def via(self) -> dict:
        if self.gateway_down:
            return {"type": "gateway", "name": "Simulated gateway", "online": False}
        return {"type": "direct", "name": "Simulator"}

    def scenario_state(self) -> dict:
        return {"online": self.online, "powered": self.powered, "gateway_down": self.gateway_down,
                "speed": self.speed, "state": self.data["gcode_state"],
                "can_resume_on_screen": self.powered and self._interrupted_job is not None}

    def scenario(self, action: str) -> None:
        """Make something happen, as if at the printer. Raises Refused if it cannot."""
        data = self.data
        printing = data["gcode_state"] in ("PREPARE", "RUNNING", "PAUSE")

        def need(condition: bool, why: str) -> None:
            if not condition:
                raise Refused(why)

        if action in ("disconnect", "gateway_drop"):
            need(self.online, "The simulated printer is already unreachable")
            self.gateway_down = action == "gateway_drop"
            self.set_online(False)
        elif action in ("reconnect", "gateway_restore"):
            need(self.powered, "Restore the power first")
            need(not self.online, "The simulated printer is already connected")
            self.gateway_down = False
            self.set_online(True)
        elif action == "power_cut":
            need(self.powered, "The power is already off")
            self.powered = False
            self.set_online(False)
            with self._lock:
                if printing:
                    self._interrupted_job = {**copy.deepcopy(data), "elapsed": self._elapsed}
                self._end("IDLE")
                data.update(subtask_name="", gcode_file="", mc_percent=0, layer_num=0, total_layer_num=0, home_flag=0)
                self._nozzle = self._bed = AMBIENT
                data.update(nozzle_temper=AMBIENT, bed_temper=AMBIENT)
        elif action == "restore_power":
            need(not self.powered, "The power is already on")
            self.powered = True
            self.gateway_down = False
            self.set_online(True)
        elif action == "resume_on_screen":
            need(self.powered and self._interrupted_job is not None, "There is no interrupted job to resume")
            assert self._interrupted_job is not None
            with self._lock:
                job = dict(self._interrupted_job)
                self._elapsed = job.pop("elapsed")
                data.update(job)
                data.update(gcode_state="PREPARE", stg_cur=2)
                self._interrupted_job = None
        elif action in ("filament_runout", "nozzle_clog"):
            need(data["gcode_state"] == "RUNNING", "Start a print first")
            stage, code = (6, 0x07008011) if action == "filament_runout" else (35, 0x03008014)
            with self._lock:
                data.update(gcode_state="PAUSE", stg_cur=stage, print_error=code)
        elif action == "fail":
            need(printing, "Start a print first")
            self.inject_error()
        elif action == "finish":
            need(data["gcode_state"] in ("RUNNING", "PAUSE"), "Start a print first")
            with self._lock:
                self._end("FINISH")
                data.update(mc_percent=100, layer_num=data["total_layer_num"], print_error=0)
        elif action == "swap_spools":
            need(not printing, "Stop the print first")
            trays = data["ams"]["ams"][0]["tray"]
            colours = [tray["tray_color"] for tray in trays]
            for tray, colour in zip(trays, colours[1:] + colours[:1]):
                tray["tray_color"] = colour
        elif action == "empty_slot":
            need(not printing, "Stop the print first")
            data["ams"]["ams"][0]["tray"][3].update(tray_type="", tray_color="", remain=-1)
        elif action == "weak_wifi":
            data["wifi_signal"] = "-86dBm"
        elif action == "remove_sd":
            data["sdcard"] = not data["sdcard"]
        elif action == "clear_errors":
            with self._lock:
                data.update(print_error=0, hms=[])
        else:
            raise Refused("Unknown scenario")
        if self.online:
            self._push()

    def set_online(self, online: bool) -> None:
        self.online = online
        self._on_status(online, None if online else "Simulated connection lost")

    def publish(self, payload: dict) -> bool:
        if not self.online:
            return False
        payload = copy.deepcopy(payload)
        self.received.append(payload)
        if self.silent:
            return True
        section, body = next(iter(payload.items()))
        with self._lock:
            error = self.reject_with or self._handle(body)
        if section == "info":
            self._on_message({"info": {**body, "module": [{"name": "ota", "sw_ver": "01.09.00.00-sim"}]}})
        elif section == "pushing":
            self._push()
        else:
            reply = {**body, "result": "fail" if error else "success"}
            if error:
                reply["reason"] = error
            self._on_message({section: reply})
            self._push()
        return True

    # -- behaviour -----------------------------------------------------------
    def _push(self) -> None:
        with self._lock:
            report = copy.deepcopy(self.data)
        self._on_message({"print": {"command": "push_status", **report}})

    def _handle(self, body: dict) -> str | None:
        command = body.get("command")
        data = self.data
        active = data["gcode_state"] in ("PREPARE", "RUNNING", "PAUSE")
        if command == "gcode_line":
            for line in str(body.get("param", "")).splitlines():
                self._gcode(line.split(";")[0].strip().upper())
        elif command == "pause":
            if data["gcode_state"] != "RUNNING":
                return "not printing"
            data.update(gcode_state="PAUSE", stg_cur=16)
        elif command == "resume":
            if data["gcode_state"] != "PAUSE":
                return "not paused"
            data.update(gcode_state="RUNNING", stg_cur=0, print_error=0)
        elif command == "stop":
            if not active:
                return "not printing"
            self._end("FAILED")
        elif command == "print_speed":
            level = int(body["param"])
            data.update(spd_lvl=level, spd_mag=SPEED_LEVELS[level][1])
        elif command == "ledctrl":
            data["lights_report"] = [{"node": "chamber_light", "mode": body["led_mode"]}]
        elif command == "skip_objects":
            data["s_obj"] = sorted(set(data["s_obj"]) | set(body["obj_list"]))
        elif command == "clean_print_error":
            data.update(print_error=0, hms=[])
        elif command == "ams_filament_setting":
            if body["ams_id"] == 255:
                tray = data["vt_tray"]
            else:
                tray = data["ams"]["ams"][body["ams_id"]]["tray"][body["slot_id"]]
            tray.update(tray_type=body["tray_type"], tray_color=body["tray_color"],
                        nozzle_temp_min=str(body["nozzle_temp_min"]), nozzle_temp_max=str(body["nozzle_temp_max"]))
        elif command == "ams_change_filament":
            data["ams"]["tray_now"] = str(body["target"])
        elif command == "project_file":
            if active:
                return "printer busy"
            name = str(body.get("url", "")).removeprefix("file:///sdcard/")
            if not self.storage.has(name):
                return "file not found"
            self._elapsed = 0.0
            self._interrupted_job = None
            layers = 100
            if self.file_times:
                layers = self._read_file(name, str(body.get("param", ""))) or layers
            mapping = [slot for slot in body.get("ams_mapping") or [] if slot >= 0]
            data["ams"]["tray_now"] = str(mapping[0] if body.get("use_ams") and mapping else 254)
            data.update(
                gcode_state="PREPARE", stg_cur=2, mc_percent=0, layer_num=0, total_layer_num=layers,
                subtask_name=body.get("subtask_name", name), gcode_file=name, s_obj=[],
                nozzle_target_temper=220, bed_target_temper=60, print_error=0,
                mc_remaining_time=int(self.print_seconds / 60),
            )
        return None

    def _read_file(self, name: str, gcode: str) -> int | None:
        """Duration and layer count of the plate being "printed"."""
        # Imported here: gateways run this module without the server's 3MF parser.
        from .. import threemf

        try:
            for plate in threemf.parse(self.storage.root / name)["plates"]:
                if plate["gcode"] == gcode:
                    self.print_seconds = float(plate["print_seconds"] or self.print_seconds)
                    return plate["layers"]
        except (OSError, ValueError):
            pass
        return None

    def _gcode(self, line: str) -> None:
        data = self.data
        words = line.split()
        if not words:
            return
        code = words[0]
        args = {w[0]: w[1:] for w in words[1:] if re.fullmatch(r"[A-Z](-?\d+(\.\d+)?)?", w)}
        if code == "M140" and "S" in args:
            data["bed_target_temper"] = float(args["S"])
        elif code == "M104" and "S" in args:
            data["nozzle_target_temper"] = float(args["S"])
        elif code == "M106" and args.get("P", "1") == "1":
            data["cooling_fan_speed"] = str(round(float(args.get("S", 255)) / 255 * 15))
        elif code == "M220" and "S" in args:
            data["spd_mag"] = int(float(args["S"]))
        elif code == "G28":
            axes = [a for a in "XYZ" if a in args] or list("XYZ")
            for axis in axes:
                data["home_flag"] |= 1 << "XYZ".index(axis)

    def _end(self, state: str) -> None:
        self.data.update(
            gcode_state=state, stg_cur=-1, mc_remaining_time=0, nozzle_target_temper=0,
            bed_target_temper=0, cooling_fan_speed="0",
        )

    def step(self, seconds: float) -> None:
        """Advance simulated time."""
        with self._lock:
            data = self.data
            for name, attr, rate in (("nozzle", "_nozzle", 6.0), ("bed", "_bed", 2.0)):
                current = getattr(self, attr)
                goal = max(data[f"{name}_target_temper"], AMBIENT)
                change = rate * seconds
                current += max(-change / 2, min(change, goal - current))
                setattr(self, attr, current)
                data[f"{name}_temper"] = round(current, 1)
            data["heatbreak_fan_speed"] = "15" if self._nozzle > 50 else "0"
            state = data["gcode_state"]
            if state == "PREPARE" and self._nozzle > 215 and self._bed > 55:
                data.update(gcode_state="RUNNING", stg_cur=0, home_flag=7)
            elif state == "RUNNING":
                self._elapsed += seconds * SPEED_LEVELS[data["spd_lvl"]][1] / 100
                fraction = min(1.0, self._elapsed / self.print_seconds)
                data.update(
                    mc_percent=int(fraction * 100), layer_num=max(1, int(fraction * data["total_layer_num"])),
                    mc_remaining_time=int((self.print_seconds - self._elapsed) / 60),
                    cooling_fan_speed="15",
                )
                if fraction >= 1.0:
                    self._end("FINISH")
                    data["mc_percent"] = 100
        if self.online:
            self._push()

    def inject_error(self, attr: int = 0x07008000, code: int = 0x00020001, fail: bool = True) -> None:
        with self._lock:
            self.data["hms"] = [{"attr": attr, "code": code}]
            self.data["print_error"] = 0x07008001
            if fail:
                self._end("FAILED")
        self._push()

    def _loop(self) -> None:
        while not self._stop.wait(self.tick_seconds):
            self.step(self.tick_seconds * self.speed if self.data["gcode_state"] == "RUNNING"
                      else self.tick_seconds * 3)
