"""Printer connection, hardware control and console endpoints."""
from __future__ import annotations

import asyncio
import os
import tempfile
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, Response, StreamingResponse
from starlette.background import BackgroundTask

from .. import gcode_safety
from .. import toolpath
from ..discovery import discover
from ..errors import Refused
from ..sync import sync_from_printer
from ..printer.camera import FrameSource
from ..printer.filaments import MATERIALS
from .deps import COOKIE, Body, require_auth, services

router = APIRouter(prefix="/api", tags=["printer"], dependencies=[Depends(require_auth)])


class PrinterConfig(Body):
    host: str
    serial: str
    access_code: str | None = None
    verify_tls: bool = True


class Confirmable(Body):
    confirm: bool = False
    request_id: str | None = None


class Temperature(Confirmable):
    value: int


class Percent(Confirmable):
    value: int


class Light(Confirmable):
    on: bool


class SpeedLevel(Confirmable):
    level: int


class Skip(Confirmable):
    ids: list[int]


class Home(Confirmable):
    axes: str = ""


class Jog(Confirmable):
    axis: str
    distance: float
    feed: int | None = None


class Eject(Confirmable):
    height: float = 0
    style: str
    dry_run: bool = False
    skip_cooling: bool = False
    hit: float | None = None
    use_position: bool = False


class EjectAllow(Confirmable):
    allowed: bool


class Move(Confirmable):
    x: float | None = None
    y: float | None = None
    z: float | None = None
    feed_xy: int | None = None
    feed_z: int | None = None


class Extrude(Confirmable):
    distance: float
    feed: int = 180


class FilamentChange(Confirmable):
    load: bool
    tray_id: int = 254
    temperature: int


class Slot(Confirmable):
    tray_id: int
    material: str
    color: str


class Preheat(Confirmable):
    material: str


class Park(Confirmable):
    position: str


class AmsAction(Confirmable):
    action: str


class ReadTag(Confirmable):
    tray_id: int


class AmsSettings(Confirmable):
    on_insert: bool
    on_startup: bool
    remaining: bool


class Calibration(Confirmable):
    bed_level: bool = False
    vibration: bool = False
    motor_noise: bool = False


class Option(Confirmable):
    name: str
    enabled: bool


class Console(Confirmable):
    gcode: str


class Advanced(Body):
    enabled: bool
    password: str | None = None


# -- connection ----------------------------------------------------------------
@router.get("/printer/status")
def status(request: Request):
    return services(request).manager.status()


@router.get("/printer/config")
def get_config(request: Request):
    return services(request).printer_config()


@router.put("/printer/config")
def put_config(body: PrinterConfig, request: Request):
    s = services(request)
    s.save_printer(body.host, body.serial, body.access_code, body.verify_tls)
    s.db.event("config", "info", "Printer configuration saved")
    return s.printer_config()


@router.post("/printer/test")
def test_config(body: PrinterConfig, request: Request):
    return services(request).test_connection(body.host, body.serial, body.access_code, body.verify_tls)


@router.post("/printer/discover")
def find_printers():
    """Listen for printers announcing themselves. Sends nothing to the network."""
    try:
        return {"printers": discover()}
    except OSError as exc:
        raise Refused(f"Cannot listen for printers: {exc}") from None


@router.post("/printer/simulator")
def simulator(request: Request):
    services(request).use_simulator()
    return services(request).printer_config()


@router.post("/printer/reconnect")
def reconnect(request: Request):
    services(request).connect()
    return {"ok": True}


@router.delete("/printer/config")
def forget(request: Request):
    services(request).forget_printer()
    return {"ok": True}


@router.get("/printer/diagnostics")
def diagnostics(request: Request):
    s = services(request)
    status_ = s.manager.status()
    return {
        "connected": status_["connected"],
        "simulated": status_["simulated"],
        "error": status_["error"],
        "firmware": status_["telemetry"]["firmware"],
        "modules": status_["telemetry"]["modules"],
        "developer_mode": status_["telemetry"]["developer_mode"],
        "wifi_signal": status_["telemetry"]["wifi_signal"],
        "sdcard": status_["telemetry"]["sdcard"],
        "last_report": status_["telemetry"]["updated_at"],
        "camera_error": s.manager.camera.error if s.manager.camera else None,
        "log": list(s.manager.connection_log),
    }


# -- controls ------------------------------------------------------------------
def _run(request: Request, body: Confirmable, action):
    control = services(request).control
    return control.once(body.request_id, lambda: action(control))


@router.post("/control/bed")
def bed(body: Temperature, request: Request):
    return _run(request, body, lambda c: c.set_bed(body.value, body.confirm))


@router.post("/control/nozzle")
def nozzle(body: Temperature, request: Request):
    return _run(request, body, lambda c: c.set_nozzle(body.value, body.confirm))


@router.post("/control/fan")
def fan(body: Percent, request: Request):
    return _run(request, body, lambda c: c.set_fan(body.value, body.confirm))


@router.post("/control/light")
def light(body: Light, request: Request):
    return _run(request, body, lambda c: c.set_light(body.on))


@router.post("/control/speed-level")
def speed_level(body: SpeedLevel, request: Request):
    return _run(request, body, lambda c: c.set_speed_level(body.level))


@router.post("/control/feed-rate")
def feed_rate(body: Percent, request: Request):
    return _run(request, body, lambda c: c.set_feed_rate(body.value, body.confirm))


@router.post("/control/flow-rate")
def flow_rate(body: Percent, request: Request):
    return _run(request, body, lambda c: c.set_flow_rate(body.value, body.confirm))


@router.post("/control/pause")
def pause(body: Confirmable, request: Request):
    return _run(request, body, lambda c: c.pause())


@router.post("/control/resume")
def resume(body: Confirmable, request: Request):
    return _run(request, body, lambda c: c.resume(body.confirm))


@router.post("/control/stop")
def stop(body: Confirmable, request: Request):
    return _run(request, body, lambda c: c.stop(body.confirm))


@router.post("/control/clear-error")
def clear_error(body: Confirmable, request: Request):
    return _run(request, body, lambda c: c.clear_error())


@router.post("/control/skip-objects")
def skip(body: Skip, request: Request):
    return _run(request, body, lambda c: c.skip_objects(body.ids, body.confirm))


@router.post("/control/calibrate")
def calibrate(body: Calibration, request: Request):
    return _run(request, body, lambda c: c.calibrate(body.bed_level, body.vibration,
                                                      body.motor_noise, body.confirm))


@router.post("/control/option")
def option(body: Option, request: Request):
    return _run(request, body, lambda c: c.set_option(body.name, body.enabled))


@router.post("/motion/home")
def home(body: Home, request: Request):
    return _run(request, body, lambda c: c.home(body.axes, body.confirm))


@router.post("/motion/home-centre")
def home_centre(body: Confirmable, request: Request):
    return _run(request, body, lambda c: c.home_to_centre(body.confirm))


@router.post("/motion/jog")
def jog(body: Jog, request: Request):
    return _run(request, body, lambda c: c.jog(body.axis, body.distance, body.feed, body.confirm))


@router.post("/motion/move")
def move(body: Move, request: Request):
    return _run(request, body, lambda c: c.move_absolute(
        {"x": body.x, "y": body.y, "z": body.z}, body.feed_xy, body.feed_z, body.confirm))


@router.get("/motion/history")
def motion_history(request: Request):
    s = services(request)
    return {
        "busy_seconds": s.control.motion_busy_for(),
        "position": s.control.position.get(),
        "items": s.db.all(
            "SELECT id, ts, action, status, detail FROM commands WHERE action LIKE 'Jog %' "
            "OR action LIKE 'Home %' OR action LIKE 'Move %' ORDER BY id DESC LIMIT 30"),
    }


@router.post("/filament/extrude")
def extrude(body: Extrude, request: Request):
    return _run(request, body, lambda c: c.extrude(body.distance, body.feed))


@router.post("/filament/change")
def change(body: FilamentChange, request: Request):
    return _run(request, body, lambda c: c.change_filament(
        body.load, body.tray_id, body.temperature, body.confirm))


@router.get("/filament/materials")
def materials():
    return [{"name": name, "nozzle_min": low, "nozzle_max": high} for name, (_, low, high) in MATERIALS.items()]


@router.post("/filament/slot")
def slot(body: Slot, request: Request):
    return _run(request, body, lambda c: c.set_slot(body.tray_id, body.material, body.color))


@router.post("/control/preheat")
def preheat(body: Preheat, request: Request):
    return _run(request, body, lambda c: c.preheat(body.material, body.confirm))


@router.post("/control/cooldown")
def cooldown(body: Confirmable, request: Request):
    return _run(request, body, lambda c: c.cooldown())


@router.get("/motion/eject")
def eject_status(request: Request):
    s = services(request)
    return {**s.control.eject_status(), "last_print": _last_print_height(s)}


def _last_print_height(s) -> dict | None:
    """The height of what is probably on the bed: the latest print, if it succeeded."""
    row = s.db.one("SELECT file_id, plate, name, state FROM prints WHERE simulated=? ORDER BY started_at DESC LIMIT 1",
                   (int(s.manager.is_simulated),))
    if not row or row["state"] != "success" or not row["file_id"]:
        return None
    try:
        record = s.library.get(row["file_id"])
        plate = s.library.plate(record, row["plate"] or 1)
        height = plate.get("max_z")
        area = toolpath.bounds(s.library.path_of(record), plate["gcode"])
    except (KeyError, OSError, Refused):
        return None
    return {"name": row["name"], "height": height, "area": area} if height else None


@router.put("/motion/eject")
def eject_allow(body: EjectAllow, request: Request):
    s = services(request)
    result = s.control.allow_eject(body.allowed)
    s.db.event("config", "warning", f"Bed clearing on the real printer {'allowed' if body.allowed else 'locked'}")
    return result


@router.post("/motion/eject")
def eject_bed(body: Eject, request: Request):
    area = None
    if body.use_position:
        last = _last_print_height(services(request))
        area = last and last["area"]
        if not area:
            raise Refused("The position of the last print is not known")
    return _run(request, body, lambda c: c.eject(body.height, body.style, body.dry_run, body.confirm, body.hit, area, body.skip_cooling))


@router.get("/motion/eject/history")
def eject_history(request: Request):
    return services(request).control.eject_history()


@router.post("/motion/park")
def park(body: Park, request: Request):
    return _run(request, body, lambda c: c.park(body.position, body.confirm))


@router.post("/filament/ams-action")
def ams_action(body: AmsAction, request: Request):
    return _run(request, body, lambda c: c.ams_action(body.action, body.confirm))


@router.post("/filament/read-tag")
def read_tag(body: ReadTag, request: Request):
    return _run(request, body, lambda c: c.read_tag(body.tray_id, body.confirm))


@router.post("/filament/ams-settings")
def ams_settings(body: AmsSettings, request: Request):
    return _run(request, body, lambda c: c.ams_settings(body.on_insert, body.on_startup, body.remaining))


@router.post("/printer/sync")
def sync(request: Request):
    return sync_from_printer(services(request))


# -- printer storage -----------------------------------------------------------
def _storage(request: Request):
    storage = services(request).manager.storage
    if storage is None:
        raise Refused("Printer is not connected")
    return storage


@router.get("/storage")
def storage_list(request: Request, path: Literal["/", "/cache", "/timelapse", "/model"] = "/"):
    return {"path": path, "entries": _storage(request).list(path)}


@router.delete("/storage")
def storage_delete(request: Request, path: str, confirm: bool = False):
    if ".." in path or not path.startswith("/") or any(ord(c) < 32 for c in path):
        raise Refused("Invalid path")
    if not path.lower().endswith((".3mf", ".gcode", ".mp4", ".avi", ".jpg")):
        raise Refused("Only print files and recordings can be deleted here")
    if not confirm:
        raise HTTPException(409, {"code": "confirm", "message": f"Delete {path} from the printer?"})
    if services(request).manager.state.is_busy:
        raise Refused("Files cannot be deleted during a print")
    _storage(request).delete(path)
    services(request).db.event("storage", "info", f"Deleted {path} from the printer")
    return {"ok": True}


@router.get("/storage/download")
def storage_download(request: Request, path: str):
    if ".." in path or not path.startswith("/") or any(ord(c) < 32 for c in path):
        raise Refused("Invalid path")
    handle, name = tempfile.mkstemp(dir=services(request).settings.data_dir, suffix=".download")
    os.close(handle)
    target = Path(name)
    try:
        _storage(request).download(path, target)
    except BaseException:
        target.unlink(missing_ok=True)
        raise
    return FileResponse(target, filename=path.rsplit("/", 1)[-1],
                        media_type="application/octet-stream",
                        background=BackgroundTask(target.unlink, missing_ok=True))


# -- camera --------------------------------------------------------------------
def _camera(request: Request) -> FrameSource:
    camera = services(request).manager.camera
    if camera is None:
        raise Refused("No printer is configured")
    return camera


@router.get("/camera/snapshot")
async def snapshot(request: Request):
    camera = _camera(request)
    _, frame = await run_in_threadpool(camera.next_frame, 0, 8.0)
    if frame is None:
        raise HTTPException(503, camera.error or "No camera frame available")
    return Response(frame, media_type="image/jpeg", headers={"Cache-Control": "no-store"})


@router.get("/camera/stream")
async def stream(request: Request):
    camera = _camera(request)
    s, token = services(request), request.cookies.get(COOKIE)

    async def frames():
        counter, failures = 0, 0
        while failures < 3 and s.manager.camera is camera:
            if await request.is_disconnected() or not s.auth.get_session(token, touch=False):
                break
            counter, frame = await run_in_threadpool(camera.next_frame, counter, 5.0)
            if frame is None:
                failures += 1
                await asyncio.sleep(1)
                continue
            failures = 0
            yield (b"--frame\r\nContent-Type: image/jpeg\r\nContent-Length: "
                   + str(len(frame)).encode() + b"\r\n\r\n" + frame + b"\r\n")

    return StreamingResponse(frames(), media_type="multipart/x-mixed-replace; boundary=frame",
                             headers={"Cache-Control": "no-store"})


# -- console -------------------------------------------------------------------
def _advanced(request: Request) -> None:
    if not services(request).db.get_setting("advanced_console", False):
        raise HTTPException(403, "Enable the advanced console first")


@router.get("/console/state")
def console_state(request: Request):
    return {"enabled": bool(services(request).db.get_setting("advanced_console", False))}


@router.put("/console/state")
def console_enable(body: Advanced, request: Request):
    s = services(request)
    if body.enabled:
        user = s.db.row("SELECT username FROM users")
        key = f"console:{request.client.host if request.client else 'unknown'}"
        if s.auth.limiter.retry_after(key) > 0:
            raise HTTPException(429, "Too many attempts; try again later")
        if not body.password or not s.auth.verify(user["username"], body.password):
            s.auth.limiter.fail(key)
            raise HTTPException(403, "Enter your password to enable the advanced console")
        s.auth.limiter.reset(key)
    s.db.set_setting("advanced_console", body.enabled)
    s.db.event("console", "warning", f"Advanced console {'enabled' if body.enabled else 'disabled'}")
    return {"enabled": body.enabled}


@router.get("/console/messages", dependencies=[Depends(_advanced)])
def messages(request: Request):
    manager = services(request).manager
    return {"messages": list(manager.messages)[-150:], "raw": manager.state.raw}


@router.get("/console/commands")
def command_log(request: Request):
    return services(request).db.all("SELECT * FROM commands ORDER BY id DESC LIMIT 200")


@router.post("/console/classify")
def classify(body: Console):
    return gcode_safety.classify(body.gcode)


@router.post("/console/gcode", dependencies=[Depends(_advanced)])
def send_gcode(body: Console, request: Request):
    return _run(request, body, lambda c: c.console_gcode(body.gcode, body.confirm))


@router.post("/console/refresh")
def refresh(request: Request):
    manager = services(request).manager
    return {"sent": manager.request_full_report()}
