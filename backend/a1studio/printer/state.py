"""Merges partial A1 telemetry reports and exposes a normalised snapshot.

The A1 sends only changed values after the initial full report, so reports are
deep-merged. Anything the printer never reported stays None; nothing is invented.
"""
from __future__ import annotations

import copy
import time
from typing import Any

from .model import SPEED_LEVELS, STAGES

ACTIVE_STATES = {"RUNNING", "PAUSE", "PREPARE", "SLICING"}
MQTT_SIGNATURE_REQUIRED_BIT = 0x20000000
_AXIS_BITS = {"x": 0x1, "y": 0x2, "z": 0x4}


def deep_merge(target: dict, update: dict) -> dict:
    for key, value in update.items():
        if isinstance(value, dict) and isinstance(target.get(key), dict):
            deep_merge(target[key], value)
        else:
            target[key] = value
    return target


def _num(value: Any) -> float | None:
    if value is None or value == "":
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _int(value: Any) -> int | None:
    number = _num(value)
    return None if number is None else int(number)


def _fan_percent(value: Any) -> int | None:
    """Fan speeds are reported as 0-15 steps."""
    raw = _int(value)
    if raw is None:
        return None
    return round(min(max(raw, 0), 15) / 15 * 100)


def format_hms(attr: int, code: int) -> str:
    return "-".join(f"{part:04X}" for part in (attr >> 16, attr & 0xFFFF, code >> 16, code & 0xFFFF))


def _tray(raw: dict, tray_id: int, label: str) -> dict[str, Any]:
    color = str(raw.get("tray_color") or "")
    return {
        "id": tray_id,
        "label": label,
        "material": raw.get("tray_type") or None,
        "name": raw.get("tray_sub_brands") or None,
        "color": f"#{color[:6]}" if len(color) >= 6 else None,
        "nozzle_min": _int(raw.get("nozzle_temp_min")) or None,
        "nozzle_max": _int(raw.get("nozzle_temp_max")) or None,
        # Only spools with a Bambu tag report this; -1 means unknown.
        "remain": remain if (remain := _int(raw.get("remain"))) is not None and 0 <= remain <= 100 else None,
    }


class PrinterState:
    def __init__(self) -> None:
        self.raw: dict = {}
        self.modules: list[dict] = []
        self.updated_at: float | None = None

    def reset(self) -> None:
        self.raw, self.modules, self.updated_at = {}, [], None

    def apply(self, message: dict) -> bool:
        """Apply a report message. Returns True if telemetry changed."""
        info = message.get("info")
        if isinstance(info, dict) and info.get("command") == "get_version":
            self.modules = [m for m in info.get("module", []) if isinstance(m, dict)]
            return True
        report = message.get("print")
        if isinstance(report, dict) and report.get("command") in (None, "push_status"):
            report = {k: v for k, v in report.items() if k not in ("command", "sequence_id")}
            deep_merge(self.raw, copy.deepcopy(report))
            self.updated_at = time.time()
            return True
        return False

    @property
    def firmware(self) -> str | None:
        for module in self.modules:
            if module.get("name") == "ota":
                return module.get("sw_ver")
        return None

    @property
    def gcode_state(self) -> str | None:
        return self.raw.get("gcode_state") or None

    @property
    def is_busy(self) -> bool:
        return self.gcode_state in ACTIVE_STATES

    def homed(self) -> dict[str, bool] | None:
        flag = _int(self.raw.get("home_flag"))
        if flag is None:
            return None
        return {axis: bool(flag & bit) for axis, bit in _AXIS_BITS.items()}

    def developer_mode(self) -> bool | None:
        """Derived from the "fun" capability bitfield; None if not reported."""
        fun = self.raw.get("fun")
        if not fun:
            return None
        try:
            return not int(str(fun), 16) & MQTT_SIGNATURE_REQUIRED_BIT
        except ValueError:
            return None

    def light_on(self) -> bool | None:
        for light in self.raw.get("lights_report") or []:
            if light.get("node") == "chamber_light":
                return light.get("mode") != "off"
        return None

    def trays(self) -> list[dict]:
        trays: list[dict] = []
        for unit in (self.raw.get("ams") or {}).get("ams") or []:
            unit_id = _int(unit.get("id")) or 0
            for tray in unit.get("tray") or []:
                slot = _int(tray.get("id")) or 0
                trays.append(_tray(tray, unit_id * 4 + slot, f"AMS {unit_id + 1} slot {slot + 1}"))
        external = self.raw.get("vt_tray")
        if isinstance(external, dict):
            trays.append(_tray(external, 254, "External spool"))
        return trays

    def active_tray(self) -> int | None:
        return _int((self.raw.get("ams") or {}).get("tray_now"))

    def errors(self) -> list[dict]:
        errors: list[dict[str, Any]] = []
        for item in self.raw.get("hms") or []:
            attr, code = _int(item.get("attr")), _int(item.get("code"))
            if attr is None or code is None:
                continue
            text = format_hms(attr, code)
            errors.append({
                "code": text, "kind": "hms",
                "url": f"https://wiki.bambulab.com/en/hms/home#{text}",
            })
        print_error = _int(self.raw.get("print_error"))
        if print_error:
            text = f"{print_error >> 16:04X}-{print_error & 0xFFFF:04X}"
            errors.append({"code": text, "kind": "print_error", "url": None})
        return errors

    def snapshot(self) -> dict:
        raw = self.raw
        level = _int(raw.get("spd_lvl"))
        stage = _int(raw.get("stg_cur"))
        prepare = _int(raw.get("gcode_file_prepare_percent"))
        return {
            "updated_at": self.updated_at,
            "firmware": self.firmware,
            "modules": [
                {"name": m.get("name"), "sw_ver": m.get("sw_ver"), "hw_ver": m.get("hw_ver")}
                for m in self.modules
            ],
            "gcode_state": self.gcode_state,
            "busy": self.is_busy,
            "stage": STAGES.get(stage) if stage is not None else None,
            "job_name": raw.get("subtask_name") or raw.get("gcode_file") or None,
            "gcode_file": raw.get("gcode_file") or None,
            "subtask_name": raw.get("subtask_name") or None,
            "progress": _int(raw.get("mc_percent")),
            "prepare_percent": prepare,
            "layer": _int(raw.get("layer_num")),
            "total_layers": _int(raw.get("total_layer_num")),
            "remaining_min": _int(raw.get("mc_remaining_time")),
            "nozzle_temp": _num(raw.get("nozzle_temper")),
            "nozzle_target": _num(raw.get("nozzle_target_temper")),
            "bed_temp": _num(raw.get("bed_temper")),
            "bed_target": _num(raw.get("bed_target_temper")),
            "part_fan": _fan_percent(raw.get("cooling_fan_speed")),
            "hotend_fan": _fan_percent(raw.get("heatbreak_fan_speed")),
            "speed_level": level,
            "speed_name": SPEED_LEVELS[level][0] if level in SPEED_LEVELS else None,
            "speed_percent": _int(raw.get("spd_mag")),
            "light_on": self.light_on(),
            "nozzle_diameter": _num(raw.get("nozzle_diameter")),
            "nozzle_type": raw.get("nozzle_type") or None,
            "sdcard": raw.get("sdcard"),
            "wifi_signal": raw.get("wifi_signal"),
            "homed": self.homed(),
            "developer_mode": self.developer_mode(),
            "trays": self.trays(),
            "active_tray": self.active_tray(),
            "skipped_objects": raw.get("s_obj") or [],
            "errors": self.errors(),
        }
