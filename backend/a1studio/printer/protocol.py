"""Which gateway capability each printer request needs.

Shared by A1 Studio and the gateways so both refuse the same things. A request
that maps to nothing is not allowed through at all.
"""
from __future__ import annotations

from .. import gcode_safety

PROTOCOL_VERSION = 1

CAPABILITIES = {
    "telemetry": "Live status and temperatures",
    "temperature_control": "Set bed and nozzle temperatures",
    "fan_control": "Set the part cooling fan",
    "light_control": "Toolhead LED",
    "speed_control": "Speed modes and overrides",
    "print_control": "Pause, resume, stop, skip objects",
    "xyz_movement": "Jog, home and position the axes",
    "extruder": "Extrude and retract",
    "filament_change": "Load and unload filament",
    "calibration": "Run calibrations",
    "print_options": "Timelapse, recording, sounds, auto recovery",
    "console_gcode": "Other allowlisted console G-code",
    "print_start": "Start a print from a file",
    "file_upload": "Upload sliced files to the printer",
    "file_storage": "List, download and delete files on the printer",
    "camera": "Live camera",
}

_PRINT_COMMANDS = {
    "pause": "print_control", "resume": "print_control", "stop": "print_control",
    "clean_print_error": "print_control", "skip_objects": "print_control",
    "print_speed": "speed_control", "ams_change_filament": "filament_change",
    "ams_filament_setting": "filament_change",
    "ams_control": "filament_change", "ams_get_rfid": "filament_change", "ams_user_setting": "print_options",
    "calibration": "calibration", "project_file": "print_start", "print_option": "print_options",
}


def _gcode_needs(text: str) -> set[str] | None:
    verdict = gcode_safety.classify(text)
    if verdict["risk"] == "blocked":
        return None
    needs = set()
    for item in verdict["lines"]:
        line = item["line"].split(";")[0].strip().upper()
        if not line:
            continue
        code = line.split()[0]
        if code in ("G0", "G1", "G28"):
            if item["risk"] == "extrude":
                needs.add("extruder")
            if code == "G28" or any(w[0] in "XYZ" for w in line.split()[1:]):
                needs.add("xyz_movement")
        elif code in ("M104", "M140"):
            needs.add("temperature_control")
        elif code in ("M106", "M107"):
            needs.add("fan_control")
        elif code in ("M220", "M221"):
            needs.add("speed_control")
        elif code not in ("M211", "M1002", "G90", "G91", "M82", "M83"):
            needs.add("console_gcode")
    return needs or {"console_gcode"}


def required_capabilities(payload: dict) -> set[str] | None:
    """Capabilities needed to send `payload`, or None if it must never be sent."""
    if not isinstance(payload, dict) or len(payload) != 1:
        return None
    section, body = next(iter(payload.items()))
    if not isinstance(body, dict):
        return None
    command = body.get("command")
    if (section, command) in (("info", "get_version"), ("pushing", "pushall")):
        return {"telemetry"}
    if (section, command) == ("system", "ledctrl"):
        return {"light_control"}
    if section == "camera" and command in ("ipcam_timelapse", "ipcam_record_set"):
        return {"print_options"}
    if section == "print":
        if command == "gcode_line":
            return _gcode_needs(str(body.get("param", "")))
        if command in _PRINT_COMMANDS:
            return {_PRINT_COMMANDS[command]}
    return None


def all_available() -> dict:
    return {name: {"available": True, "reason": None} for name in CAPABILITIES}


def refusal(payload: dict, capabilities: dict) -> str | None:
    """Why `payload` cannot be sent through a link with these capabilities."""
    needs = required_capabilities(payload)
    if needs is None:
        return "This request is not on the allowlist"
    for name in sorted(needs):
        state = capabilities.get(name) or {}
        if not state.get("available"):
            return state.get("reason") or f"This connection cannot do: {CAPABILITIES[name]}"
    return None
