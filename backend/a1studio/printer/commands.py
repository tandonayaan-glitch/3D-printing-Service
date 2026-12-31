"""Builders for MQTT request payloads (see RESEARCH.md for provenance).

sequence_id is filled in by the connection manager.
"""
from __future__ import annotations

import time


def _msg(section: str, command: str, **fields) -> dict:
    return {section: {"sequence_id": "0", "command": command, **fields}}


def get_version() -> dict:
    return _msg("info", "get_version")


def push_all() -> dict:
    return _msg("pushing", "pushall", version=1, push_target=1)


def gcode(text: str) -> dict:
    if not text.endswith("\n"):
        text += "\n"
    return _msg("print", "gcode_line", param=text)


def pause() -> dict:
    return _msg("print", "pause", param="")


def resume() -> dict:
    return _msg("print", "resume", param="")


def stop() -> dict:
    return _msg("print", "stop", param="")


def clear_error() -> dict:
    return _msg("print", "clean_print_error")


def print_speed(level: int) -> dict:
    return _msg("print", "print_speed", param=str(level))


def light(on: bool) -> dict:
    return _msg(
        "system", "ledctrl", led_node="chamber_light", led_mode="on" if on else "off",
        led_on_time=500, led_off_time=500, loop_times=0, interval_time=0,
    )


def bed_temp(celsius: int) -> dict:
    return gcode(f"M140 S{celsius}")


def nozzle_temp(celsius: int) -> dict:
    return gcode(f"M104 S{celsius}")


def part_fan(percent: int) -> dict:
    return gcode(f"M106 P1 S{round(percent * 255 / 100)}")


def feed_rate(percent: int) -> dict:
    return gcode(f"M220 S{percent}")


def flow_rate(percent: int) -> dict:
    return gcode(f"M221 S{percent}")


def home(axes: str = "") -> dict:
    """axes: "" homes everything, otherwise e.g. "X" or "Z"."""
    return gcode("G28" + "".join(f" {a}" for a in axes.upper()))


def _fmt(value: float) -> str:
    text = f"{value:.2f}".rstrip("0").rstrip(".")
    return "0" if text in ("-0", "") else text


def _guarded_motion(line: str) -> str:
    """The sequence Bambu Studio uses for manual moves.

    Saves soft-endstop state, forces soft endstops on, saves the positioning
    mode, moves, then restores both.
    """
    return f"M211 S\nM211 X1 Y1 Z1\nM1002 push_ref_mode\n{line}\nM1002 pop_ref_mode\nM211 R"


def jog(axis: str, distance: float, feed: int) -> dict:
    """Relative move in G-code coordinates."""
    return gcode(_guarded_motion(f"G91\nG1 {axis.upper()}{_fmt(distance)} F{feed}"))


def move_absolute(targets: dict[str, float], feed_xy: int, feed_z: int, z_first: bool) -> dict:
    xy = " ".join(f"{a.upper()}{_fmt(targets[a])}" for a in ("x", "y") if a in targets)
    lines = []
    if xy:
        lines.append(f"G1 {xy} F{feed_xy}")
    if "z" in targets:
        z_line = f"G1 Z{_fmt(targets['z'])} F{feed_z}"
        lines.insert(0 if z_first else len(lines), z_line)
    return gcode(_guarded_motion("G90\n" + "\n".join(lines)))


def extrude(distance: float, feed: int) -> dict:
    return gcode(f"M83\nG1 E{_fmt(distance)} F{feed}")


def filament_setting(tray_id: int, info_idx: str, material: str, rgb: str, t_min: int, t_max: int) -> dict:
    """Describe what is in a slot. tray_id 254 is the external spool. Layout as Bambu Studio sends it."""
    if tray_id == 254:
        ams_id, slot, tray = 255, 0, 254
    else:
        ams_id, slot, tray = tray_id // 4, tray_id % 4, tray_id % 4
    return _msg(
        "print", "ams_filament_setting", ams_id=ams_id, slot_id=slot, tray_id=tray,
        tray_info_idx=info_idx, setting_id="", tray_color=f"{rgb.upper()}FF",
        nozzle_temp_min=t_min, nozzle_temp_max=t_max, tray_type=material,
    )


def change_filament(load: bool, tray_id: int, temperature: int) -> dict:
    """tray_id 254 is the external spool, 0-15 are AMS lite / AMS slots."""
    if not load:
        ams_id, slot, target = 255, 255, 255
    elif tray_id == 254:
        ams_id, slot, target = 255, 0, 254
    else:
        ams_id, slot, target = tray_id // 4, tray_id % 4, tray_id
    return _msg(
        "print", "ams_change_filament", ams_id=ams_id, slot_id=slot, target=target,
        curr_temp=temperature, tar_temp=temperature,
    )


def ams_control(action: str) -> dict:
    """"resume" retries a filament change, "done" says the filament is in."""
    return _msg("print", "ams_control", param=action)


def ams_read_tag(tray_id: int) -> dict:
    return _msg("print", "ams_get_rfid", ams_id=tray_id // 4, slot_id=tray_id % 4)


def ams_read_settings(on_insert: bool, on_startup: bool, remaining: bool) -> dict:
    return _msg("print", "ams_user_setting", ams_id=-1, startup_read_option=on_startup,
                tray_read_option=on_insert, calibrate_remain_flag=remaining)


def calibration(bed_level: bool, vibration: bool, motor_noise: bool) -> dict:
    option = (1 << 1 if bed_level else 0) | (1 << 2 if vibration else 0) | (1 << 3 if motor_noise else 0)
    return _msg("print", "calibration", option=option)


def skip_objects(ids: list[int]) -> dict:
    return _msg("print", "skip_objects", obj_list=ids, timestamp=int(time.time()))


def timelapse(enabled: bool) -> dict:
    return _msg("camera", "ipcam_timelapse", control="enable" if enabled else "disable")


def camera_record(enabled: bool) -> dict:
    return _msg("camera", "ipcam_record_set", control="enable" if enabled else "disable")


def print_option(name: str, enabled: bool) -> dict:
    return _msg("print", "print_option", **{name: enabled})


def project_file(
    remote_name: str, plate: int, md5: str, job_name: str, *, bed_levelling: bool,
    flow_cali: bool, vibration_cali: bool, timelapse: bool, use_ams: bool,
    ams_mapping: list[int],
) -> dict:
    return _msg(
        "print", "project_file",
        param=f"Metadata/plate_{plate}.gcode",
        url=f"file:///sdcard/{remote_name}",
        file=remote_name,
        md5=md5,
        subtask_name=job_name,
        project_id="0", profile_id="0", task_id="0", subtask_id="0",
        bed_type="auto",
        bed_leveling=bed_levelling,
        auto_bed_leveling=1 if bed_levelling else 0,
        flow_cali=flow_cali,
        extrude_cali_flag=1 if flow_cali else 0,
        vibration_cali=vibration_cali,
        layer_inspect=False,
        timelapse=timelapse,
        use_ams=use_ams,
        ams_mapping=ams_mapping if use_ams else [],
    )
