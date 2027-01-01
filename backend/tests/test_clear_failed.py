"""Pushing off a failed print and carrying on with the queue."""
import time

import pytest

from a1studio.errors import NeedsConfirmation
from test_jobs import projects


def failing(services, sim, add_file, **options):
    item = services.jobs.add(add_file()["id"], 1, 3)
    services.jobs.update(item, {"auto_next": True, "confirm": True})
    services.jobs.set_clear_failed(True, confirm=True)
    services.jobs.set_paused(False)
    services.jobs.tick()
    sim.step(30)
    fail(services, sim)
    return item


def fail(services, sim, bed=60.0):
    sim._bed = bed
    sim.data.update(gcode_state="FAILED", layer_num=50, bed_temper=bed, bed_target_temper=bed, home_flag=7)
    sim._push()


def cool(sim):
    sim._bed = 25.0
    sim.data.update(bed_temper=25.0, bed_target_temper=0)
    sim._push()


def moves(sim):
    return [m["print"]["param"] for m in sim.received
            if m.get("print", {}).get("command") == "gcode_line" and "G1 Z245" in m["print"]["param"]]


def finish_clear(services):
    """Pretend the estimated time of the pushes has passed."""
    pending = services.db.get_setting("failed_clear")
    services.db.set_setting("failed_clear", {**pending, "done_at": time.time() - 1})
    services.control._busy_until = 0
    services.jobs.tick()


def test_turning_it_on_needs_the_risk_to_be_accepted(services, sim):
    with pytest.raises(NeedsConfirmation, match="nobody"):
        services.jobs.set_clear_failed(True)
    assert not services.jobs.overview()["clear_failed"]


def test_a_failed_print_is_cooled_pushed_off_and_the_queue_goes_on(services, sim, add_file):
    failing(services, sim, add_file)
    assert not services.jobs.paused
    services.jobs.tick()
    assert not moves(sim)  # still warm: the heater is switched off first
    assert sim.data["bed_target_temper"] == 0
    cool(sim)
    services.jobs.tick()
    assert moves(sim) and not services.control.plate_clear
    services.jobs.tick()
    assert len(projects(sim)) == 1  # the moves are not over yet
    finish_clear(services)
    assert services.control.plate_clear
    services.jobs.tick()
    assert len(projects(sim)) == 2


def test_a_second_failure_in_a_row_stops(services, sim, add_file):
    failing(services, sim, add_file)
    cool(sim)
    services.jobs.tick()
    finish_clear(services)
    services.jobs.tick()
    sim.step(30)
    count = len(moves(sim))
    fail(services, sim, bed=25.0)
    services.jobs.tick()
    assert services.jobs.paused and len(moves(sim)) == count


def test_an_unhomed_printer_is_left_alone(services, sim, add_file):
    failing(services, sim, add_file)
    cool(sim)
    sim.data["home_flag"] = 0
    sim._push()
    services.jobs.tick()
    assert services.jobs.paused and not moves(sim) and not services.control.plate_clear


def test_off_by_default_a_failure_still_pauses(services, sim, add_file):
    item = services.jobs.add(add_file()["id"], 1, 2)
    services.jobs.update(item, {"auto_next": True, "confirm": True})
    services.jobs.tick()
    sim.step(30)
    fail(services, sim)
    assert services.jobs.paused and services.db.get_setting("failed_clear") is None
