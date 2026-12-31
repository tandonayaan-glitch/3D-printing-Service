"""Nozzles, filament spools, maintenance and saved presets."""
from __future__ import annotations

import sqlite3
import time
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request

from ..printer import model
from .deps import Body, require_auth, services

router = APIRouter(prefix="/api", tags=["inventory"], dependencies=[Depends(require_auth)])


class Nozzle(Body):
    diameter: float
    material: Literal["stainless_steel", "hardened_steel"]
    label: str = ""
    installed_at: float | None = None
    notes: str = ""


class Spool(Body):
    name: str
    material: str
    color: str = "#888888"
    total_g: float
    used_g: float = 0
    cost: float | None = None
    notes: str = ""


class Task(Body):
    task: str
    interval_hours: float | None = None
    interval_days: float | None = None
    interval_prints: int | None = None
    notes: str = ""


class Preset(Body):
    kind: Literal["nozzle", "bed", "fan", "speed", "extrude", "jog"]
    name: str
    value: float


def _db(request: Request):
    return services(request).db


def _exists(request: Request, table: str, row_id: int) -> None:
    if not _db(request).one(f"SELECT 1 FROM {table} WHERE id=?", (row_id,)):
        raise HTTPException(404, "Not found")


def _check_nozzle(body: Nozzle) -> None:
    if body.diameter not in model.NOZZLE_DIAMETERS:
        raise ValueError("Nozzle diameter must be 0.2, 0.4, 0.6 or 0.8 mm")


def _check_spool(body: Spool) -> None:
    if not body.name.strip() or not body.material.strip():
        raise ValueError("Name and material are required")
    if not 0 < body.total_g <= 100000 or not 0 <= body.used_g <= 100000:
        raise ValueError("Weights are out of range")


@router.get("/nozzles")
def nozzles(request: Request):
    s = services(request)
    telemetry = s.manager.status()["telemetry"]
    return {
        "items": s.db.all("SELECT * FROM nozzles WHERE retired=0 ORDER BY active DESC, id"),
        "reported": {"diameter": telemetry["nozzle_diameter"], "material": telemetry["nozzle_type"]},
    }


@router.post("/nozzles")
def add_nozzle(body: Nozzle, request: Request):
    _check_nozzle(body)
    return {"id": _db(request).insert("nozzles", **body.model_dump())}


@router.put("/nozzles/{row_id}")
def edit_nozzle(row_id: int, body: Nozzle, request: Request):
    _exists(request, "nozzles", row_id)
    _check_nozzle(body)
    _db(request).update("nozzles", row_id, **body.model_dump())
    return {"ok": True}


@router.post("/nozzles/{row_id}/activate")
def activate_nozzle(row_id: int, request: Request):
    """Records that the user physically fitted this nozzle. Sends nothing to the printer."""
    _exists(request, "nozzles", row_id)
    db = _db(request)
    with db.transaction():
        db.execute("UPDATE nozzles SET active=0")
        db.update("nozzles", row_id, active=1, installed_at=time.time())
    db.event("nozzle", "info", "Nozzle change recorded")
    return {"ok": True}


@router.delete("/nozzles/{row_id}")
def retire_nozzle(row_id: int, request: Request):
    _exists(request, "nozzles", row_id)
    _db(request).update("nozzles", row_id, retired=1, active=0)
    return {"ok": True}


@router.get("/spools")
def spools(request: Request):
    return _db(request).all("SELECT * FROM spools ORDER BY active DESC, id")


@router.post("/spools")
def add_spool(body: Spool, request: Request):
    _check_spool(body)
    return {"id": _db(request).insert("spools", **body.model_dump())}


@router.put("/spools/{row_id}")
def edit_spool(row_id: int, body: Spool, request: Request):
    _exists(request, "spools", row_id)
    _check_spool(body)
    _db(request).update("spools", row_id, **body.model_dump())
    return {"ok": True}


@router.post("/spools/{row_id}/activate")
def activate_spool(row_id: int, request: Request):
    _exists(request, "spools", row_id)
    db = _db(request)
    with db.transaction():
        db.execute("UPDATE spools SET active=0")
        db.update("spools", row_id, active=1)
    return {"ok": True}


@router.delete("/spools/{row_id}")
def delete_spool(row_id: int, request: Request):
    _db(request).execute("DELETE FROM spools WHERE id=?", (row_id,))
    return {"ok": True}


@router.get("/maintenance")
def maintenance(request: Request):
    s = services(request)
    return {"print_hours": round(s.monitor.print_hours(), 1), "items": s.monitor.maintenance()}


@router.post("/maintenance")
def add_task(body: Task, request: Request):
    s = services(request)
    return {"id": s.db.insert("maintenance", **body.model_dump(), last_done_at=time.time(),
                              last_done_hours=s.monitor.print_hours(),
                              last_done_prints=s.monitor.print_count())}


@router.post("/maintenance/{row_id}/done")
def task_done(row_id: int, request: Request):
    _exists(request, "maintenance", row_id)
    s = services(request)
    s.db.update("maintenance", row_id, last_done_at=time.time(),
                last_done_hours=s.monitor.print_hours(), last_done_prints=s.monitor.print_count())
    s.db.event("maintenance", "info", "Maintenance task completed")
    return {"ok": True}


@router.delete("/maintenance/{row_id}")
def delete_task(row_id: int, request: Request):
    _db(request).execute("DELETE FROM maintenance WHERE id=?", (row_id,))
    return {"ok": True}


@router.get("/presets")
def presets(request: Request):
    return _db(request).all("SELECT * FROM presets ORDER BY kind, value")


@router.post("/presets")
def add_preset(body: Preset, request: Request):
    if not body.name.strip():
        raise ValueError("Name the preset")
    try:
        return {"id": _db(request).insert("presets", **body.model_dump())}
    except sqlite3.IntegrityError:
        raise HTTPException(409, "A preset with that name already exists") from None


@router.delete("/presets/{row_id}")
def delete_preset(row_id: int, request: Request):
    _db(request).execute("DELETE FROM presets WHERE id=?", (row_id,))
    return {"ok": True}
