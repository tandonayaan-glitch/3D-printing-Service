"""File library, printing, queue and history endpoints."""
from __future__ import annotations

import os
import sqlite3
import tempfile
import time
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse

from .. import toolpath
from .deps import Body, require_auth, services

router = APIRouter(prefix="/api", tags=["library"], dependencies=[Depends(require_auth)])


class FilePatch(Body):
    name: str | None = None
    folder_id: int | None = None


class Folder(Body):
    name: str


class Options(Body):
    bed_levelling: bool = True
    flow_cali: bool = False
    vibration_cali: bool = False
    timelapse: bool = False
    use_ams: bool = False
    ams_mapping: list[int] = []
    accept_warnings: bool = False


class PrintRequest(Body):
    file_id: int
    plate: int
    options: Options = Options()
    plate_confirmed: bool = False
    accept_warnings: bool = False


class QueueAdd(Body):
    file_id: int
    plate: int
    copies: int | None = 1
    priority: int = 0
    options: Options = Options()


class ClearFailed(Body):
    enabled: bool
    confirm: bool = False


class QueuePatch(Body):
    copies: int | None = None
    priority: int | None = None
    held: bool | None = None
    auto_next: bool | None = None
    confirm: bool = False


class Order(Body):
    ids: list[int]


# -- files ---------------------------------------------------------------------
@router.get("/files")
def files(request: Request):
    s = services(request)
    return {"files": s.library.list(), "folders": s.db.all("SELECT * FROM folders ORDER BY name")}


@router.post("/files")
def upload(request: Request, file: UploadFile = File(...)):
    s = services(request)
    limit = s.settings.max_upload_mb * 1024 * 1024
    handle, temp_name = tempfile.mkstemp(dir=s.settings.data_dir, suffix=".upload")
    temp = Path(temp_name)
    try:
        written = 0
        with os.fdopen(handle, "wb") as out:
            while chunk := file.file.read(1 << 20):
                written += len(chunk)
                if written > limit:
                    raise HTTPException(413, f"Files are limited to {s.settings.max_upload_mb} MB")
                out.write(chunk)
        record, duplicate = s.library.add(temp, file.filename or "upload.gcode.3mf")
    finally:
        temp.unlink(missing_ok=True)
    return {"file": record, "duplicate": duplicate}


@router.get("/files/{file_id}")
def get_file(file_id: int, request: Request):
    s = services(request)
    record = s.library.get(file_id)
    record["history"] = s.db.all(
        "SELECT * FROM prints WHERE file_id=? ORDER BY id DESC LIMIT 50", (file_id,))
    return record


@router.patch("/files/{file_id}")
def patch_file(file_id: int, body: FilePatch, request: Request):
    library = services(request).library
    if body.name is not None:
        library.rename(file_id, body.name)
    if "folder_id" in body.model_fields_set:
        library.move(file_id, body.folder_id)
    return library.get(file_id)


@router.delete("/files/{file_id}")
def delete_file(file_id: int, request: Request):
    services(request).library.delete(file_id)
    return {"ok": True}


@router.get("/files/{file_id}/download")
def download(file_id: int, request: Request):
    library = services(request).library
    record = library.get(file_id)
    return FileResponse(library.path_of(record), filename=record["name"],
                        media_type="application/octet-stream")


@router.get("/files/{file_id}/plates/{plate}/thumbnail")
def thumbnail(file_id: int, plate: int, request: Request):
    library = services(request).library
    path = library.thumbnail_path(library.get(file_id), plate)
    if not path.is_file():
        raise HTTPException(404, "No thumbnail")
    return FileResponse(path, media_type="image/png")


@router.get("/files/{file_id}/plates/{plate}/toolpath")
def plate_toolpath(file_id: int, plate: int, request: Request):
    library = services(request).library
    record = library.get(file_id)
    meta = library.plate(record, plate)
    return toolpath.extract(library.path_of(record), meta["gcode"])


@router.post("/folders")
def add_folder(body: Folder, request: Request):
    name = body.name.strip()
    if not 1 <= len(name) <= 80:
        raise ValueError("Folder names are 1-80 characters")
    try:
        return {"id": services(request).db.insert("folders", name=name)}
    except sqlite3.IntegrityError:
        raise HTTPException(409, "That folder already exists") from None


@router.delete("/folders/{folder_id}")
def delete_folder(folder_id: int, request: Request):
    services(request).db.execute("DELETE FROM folders WHERE id=?", (folder_id,))
    return {"ok": True}


# -- printing and queue --------------------------------------------------------
@router.post("/print/preflight")
def preflight(body: PrintRequest, request: Request):
    return services(request).jobs.preflight(body.file_id, body.plate, body.options.model_dump())


@router.post("/print/start")
def start(body: PrintRequest, request: Request):
    print_id = services(request).jobs.start(
        body.file_id, body.plate, body.options.model_dump(),
        plate_confirmed=body.plate_confirmed, accept_warnings=body.accept_warnings,
    )
    return {"print_id": print_id}


@router.get("/queue")
def queue(request: Request):
    return services(request).jobs.overview()


@router.post("/queue")
def queue_add(body: QueueAdd, request: Request):
    item = services(request).jobs.add(body.file_id, body.plate, body.copies, body.priority,
                                      body.options.model_dump())
    return {"id": item}


@router.patch("/queue/{item_id}")
def queue_patch(item_id: int, body: QueuePatch, request: Request):
    services(request).jobs.update(item_id, body.model_dump(include=body.model_fields_set | {"confirm"}))
    return {"ok": True}


@router.delete("/queue/{item_id}")
def queue_remove(item_id: int, request: Request):
    services(request).jobs.remove(item_id)
    return {"ok": True}


@router.put("/queue/clear-failed")
def queue_clear_failed(body: ClearFailed, request: Request):
    services(request).jobs.set_clear_failed(body.enabled, body.confirm)
    services(request).db.event("config", "warning", f"Clearing failed prints turned {'on' if body.enabled else 'off'}")
    return {"ok": True}


@router.post("/queue/reorder")
def queue_reorder(body: Order, request: Request):
    services(request).jobs.reorder(body.ids)
    return {"ok": True}


@router.post("/queue/pause")
def queue_pause(request: Request):
    services(request).jobs.set_paused(True, "Paused by you")
    return {"ok": True}


@router.post("/queue/resume")
def queue_resume(request: Request):
    services(request).jobs.set_paused(False)
    return {"ok": True}


@router.post("/plate/clear")
def plate_clear(request: Request):
    services(request).jobs.confirm_plate_clear()
    services(request).db.event("plate", "info", "Build plate confirmed clear")
    return {"ok": True}


# -- recovery ------------------------------------------------------------------
class RecoverySettings(Body):
    auto_reconnect: bool | None = None
    auto_resume: bool | None = None
    approved_codes: list[str] | None = None
    max_attempts: int | None = None
    retry_delay_s: int | None = None
    recovery_window_min: int | None = None
    notify: bool | None = None


class Confirm(Body):
    confirm: bool = False


@router.get("/recovery")
def recovery(request: Request):
    return services(request).recovery.overview()


@router.put("/recovery/settings")
def recovery_settings(body: RecoverySettings, request: Request):
    s = services(request)
    saved = s.recovery.save_settings(body.model_dump(exclude_none=True))
    s.db.event("config", "info", "Recovery settings changed")
    return saved


@router.post("/recovery/resume")
def recovery_resume(body: Confirm, request: Request):
    services(request).recovery.resume(body.confirm)
    return {"ok": True}


@router.post("/recovery/abandon")
def recovery_abandon(body: Confirm, request: Request):
    services(request).recovery.abandon(body.confirm)
    return {"ok": True}


# -- history -------------------------------------------------------------------
@router.get("/history")
def history(request: Request, limit: int = 200):
    return services(request).db.all(
        "SELECT * FROM prints ORDER BY id DESC LIMIT ?", (max(1, min(limit, 1000)),))


@router.get("/events")
def events(request: Request, after: int = 0):
    return services(request).db.all(
        "SELECT id, ts, kind, level, message FROM events WHERE id > ? ORDER BY id DESC LIMIT 100",
        (after,))


@router.get("/temperatures")
def temperatures(request: Request, minutes: int = 30):
    since = time.time() - max(1, min(minutes, 1440)) * 60
    s = services(request)
    rows = s.db.all("SELECT * FROM temps WHERE ts > ? AND simulated=? ORDER BY ts",
                    (since, int(s.manager.is_simulated)))
    step = max(1, len(rows) // 360)
    return rows[::step]


@router.get("/analytics")
def analytics(request: Request, simulated: bool = False):
    s = services(request)
    flag = (int(simulated),)
    totals = s.db.row(
        "SELECT COUNT(*) AS total, COALESCE(SUM(state='success'),0) AS success, "
        "COALESCE(SUM(state='failed'),0) AS failed, COALESCE(SUM(state='cancelled'),0) AS cancelled, "
        "COALESCE(SUM(state='unknown'),0) AS unknown, COALESCE(SUM(duration_s),0)/3600.0 AS hours, "
        "COALESCE(SUM(CASE WHEN state='success' THEN filament_g END),0) AS grams "
        "FROM prints WHERE simulated=? AND ended_at IS NOT NULL", flag)
    decided = totals["success"] + totals["failed"]
    totals["success_rate"] = round(100 * totals["success"] / decided, 1) if decided else None
    grouped = {}
    for label, fmt in (("weekly", "%Y-W%W"), ("monthly", "%Y-%m")):
        grouped[label] = s.db.all(
            "SELECT strftime(?, started_at, 'unixepoch', 'localtime') AS period, "
            "COALESCE(SUM(state='success'),0) AS success, COALESCE(SUM(state='failed'),0) AS failed, "
            "COALESCE(SUM(duration_s),0)/3600.0 AS hours FROM prints "
            "WHERE simulated=? AND ended_at IS NOT NULL GROUP BY period ORDER BY period DESC LIMIT 12",
            (fmt, *flag))[::-1]
    top = s.db.all(
        "SELECT COALESCE(f.name, p.name) AS name, COUNT(*) AS count FROM prints p "
        "LEFT JOIN files f ON f.id=p.file_id WHERE p.simulated=? GROUP BY 1 "
        "ORDER BY count DESC, name LIMIT 8", flag)
    lengths = s.db.row(
        "SELECT AVG(duration_s)/3600.0 AS average, MAX(duration_s)/3600.0 AS longest FROM prints "
        "WHERE simulated=? AND state='success'", flag)
    weekday = s.db.all(
        "SELECT CAST(strftime('%w', started_at, 'unixepoch', 'localtime') AS INTEGER) AS day, COUNT(*) AS count "
        "FROM prints WHERE simulated=? GROUP BY day", flag)
    problems = s.db.all(
        "SELECT name, state, error, started_at FROM prints WHERE simulated=? "
        "AND state IN ('failed','unknown','cancelled') ORDER BY started_at DESC LIMIT 6", flag)
    totals["average_hours"], totals["longest_hours"] = lengths["average"], lengths["longest"]
    days = {row["day"]: row["count"] for row in weekday}
    return {"totals": totals, **grouped, "top": top, "problems": problems,
            "weekdays": [days.get(day, 0) for day in range(7)]}
