"""Controls for the built-in simulator. They refuse to act on any other link."""
from __future__ import annotations

import os
import tempfile
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, Request

from .. import sample, selftest
from ..errors import Refused
from ..printer.simulator import SimulatedPrinter
from .deps import Body, require_auth, services

router = APIRouter(prefix="/api/sim", tags=["simulator"], dependencies=[Depends(require_auth)])

Action = Literal["disconnect", "reconnect", "power_cut", "restore_power", "resume_on_screen", "filament_runout",
                 "nozzle_clog", "fail", "finish", "clear_errors", "gateway_drop", "gateway_restore",
                 "swap_spools", "empty_slot", "weak_wifi", "remove_sd",
                 "heat_fault", "bed_fault", "first_layer", "skipped_step", "ams_lost", "fan_low", "cover_fell"]


class Scenario(Body):
    action: Action


class Options(Body):
    realistic: bool
    random_faults: bool


class Speed(Body):
    speed: Literal[1, 10, 60, 600]


def _simulator(request: Request) -> SimulatedPrinter:
    link = services(request).manager.link
    if not isinstance(link, SimulatedPrinter):
        raise Refused("The simulator is not the current connection")
    return link


@router.get("")
def state(request: Request):
    link = services(request).manager.link
    return {"active": True, **link.scenario_state()} if isinstance(link, SimulatedPrinter) else {"active": False}


@router.post("/action")
def action(body: Scenario, request: Request):
    link = _simulator(request)
    link.scenario(body.action)
    services(request).db.event("simulator", "info", f"Simulated: {body.action.replace('_', ' ')}")
    return {"active": True, **link.scenario_state()}


@router.post("/options")
def options(body: Options, request: Request):
    link = _simulator(request)
    link.realistic, link.random_faults = body.realistic, body.random_faults
    return {"active": True, **link.scenario_state()}


@router.post("/speed")
def speed(body: Speed, request: Request):
    link = _simulator(request)
    link.speed = body.speed
    return {"active": True, **link.scenario_state()}


def _sample_file(request: Request) -> dict:
    s = services(request)
    handle, name = tempfile.mkstemp(dir=s.settings.data_dir, suffix=".upload")
    os.close(handle)
    target = Path(name)
    try:
        sample.write(target)
        record, _ = s.library.add(target, sample.NAME)
    finally:
        target.unlink(missing_ok=True)
    return record


@router.post("/sample")
def add_sample(request: Request):
    _simulator(request)
    return {"file": _sample_file(request)}


@router.post("/print")
def start_sample(request: Request):
    """Start the sample through the same checks and pipeline as any print."""
    _simulator(request)
    record = _sample_file(request)
    print_id = services(request).jobs.start(
        record["id"], 1, {"use_ams": True, "ams_mapping": [0, 1]}, plate_confirmed=True, accept_warnings=True)
    return {"print_id": print_id}


@router.post("/selftest")
def self_test():
    """Exercise every control on a private simulated printer. Touches nothing else."""
    return selftest.run()
