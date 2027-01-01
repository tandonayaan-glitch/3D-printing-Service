"""Starting the next copy unchecked, for files whose own G-code clears the bed."""
import pytest

from a1studio.errors import NeedsConfirmation
from test_jobs import clear_and_tick, finish, projects


def queued(services, add_file, copies=2):
    item = services.jobs.add(add_file()["id"], 1, copies)
    services.jobs.set_paused(False)
    return item


def test_ticking_it_needs_the_risk_to_be_accepted(services, sim, add_file):
    item = queued(services, add_file)
    with pytest.raises(NeedsConfirmation, match="damage"):
        services.jobs.update(item, {"auto_next": True})
    services.jobs.update(item, {"auto_next": True, "confirm": True})
    assert services.jobs.overview()["items"][0]["options"]["auto_next"] is True


def test_the_next_copy_starts_by_itself(services, sim, add_file):
    item = queued(services, add_file)
    services.jobs.update(item, {"auto_next": True, "confirm": True})
    clear_and_tick(services)
    finish(services, sim)
    services.jobs.tick()
    assert len(projects(sim)) == 2


def test_without_the_tick_it_still_waits(services, sim, add_file):
    queued(services, add_file)
    clear_and_tick(services)
    finish(services, sim)
    services.jobs.tick()
    assert len(projects(sim)) == 1 and not services.control.plate_clear


def test_a_failed_copy_still_stops_everything(services, sim, add_file):
    item = queued(services, add_file)
    services.jobs.update(item, {"auto_next": True, "confirm": True})
    clear_and_tick(services)
    sim.step(30)
    services.control.stop(confirm=True)
    services.jobs.tick()
    assert len(projects(sim)) == 1 and services.jobs.paused and not services.control.plate_clear


def test_the_first_copy_starts_without_anyone(services, sim, add_file):
    item = queued(services, add_file)
    services.jobs.tick()
    assert not projects(sim)  # not ticked: still waits for the plate
    services.jobs.update(item, {"auto_next": True, "confirm": True})
    services.jobs.tick()
    assert len(projects(sim)) == 1


def test_a_known_leftover_part_still_blocks_the_start(services, sim, add_file):
    item = queued(services, add_file)
    services.jobs.update(item, {"auto_next": True, "confirm": True})
    services.jobs.tick()
    sim.step(30)
    services.control.stop(confirm=True)
    services.jobs.set_paused(False)  # resumed without clearing the plate
    services.jobs.tick()
    assert len(projects(sim)) == 1
    services.jobs.confirm_plate_clear()
    services.jobs.tick()
    assert len(projects(sim)) == 2
