import pytest

from a1studio import eject, gcode_safety
from a1studio.errors import NeedsConfirmation, Refused


def ready(sim, **values):
    sim.data.update({"home_flag": 7, "bed_temper": 22, "gcode_state": "FINISH", **values})
    sim.publish({"pushing": {"command": "pushall"}})


def moves(sim):
    return [m["print"]["param"] for m in sim.received if m.get("print", {}).get("command") == "gcode_line"]


@pytest.mark.parametrize("height,style", [(10, "short"), (30, "short"), (31, "tall"), (200, "tall")])
def test_every_line_is_inside_the_printer_and_allowed(height, style):
    job = eject.plan(height, style)
    for block in job["blocks"]:
        assert gcode_safety.classify(block)["risk"] != "blocked"
        for line in block.splitlines():
            if line.startswith("G1"):
                for word in line.split()[1:]:
                    if word[0] in "XYZ":
                        assert 0 < float(word[1:]) <= 256
    assert job["clear_z"] > height > job["push_z"] or height <= 1


def test_dry_run_never_goes_below_the_top_of_the_part():
    for block in eject.plan(80, "tall", dry_run=True)["blocks"]:
        assert all(float(w[1:]) > 80 for line in block.splitlines() if line.startswith("G1") for w in line.split() if w[0] == "Z")


@pytest.mark.parametrize("height,style", [(0, "short"), (201, "tall"), (50, "short"), (10, "tall"), (10, "medium")])
def test_wrong_sizes_are_refused(height, style):
    with pytest.raises(Refused):
        eject.plan(height, style)


def test_clearing_needs_confirmation_and_leaves_the_plate_unconfirmed(services, sim):
    ready(sim)
    services.control.set_plate_clear(True)
    count = len(moves(sim))
    with pytest.raises(NeedsConfirmation, match="hand near the power switch"):
        services.control.eject(12, "short")
    assert len(moves(sim)) == count
    services.control.eject(12, "short", confirm=True)
    assert len(moves(sim)) == count + len(eject.LANES)
    assert not services.control.plate_clear


@pytest.mark.parametrize("state,why", [
    ({"bed_temper": 45}, "cool"), ({"home_flag": 0}, "not homed"), ({"gcode_state": "RUNNING"}, "print"),
])
def test_clearing_is_refused(services, sim, state, why):
    ready(sim, **state)
    count = len(moves(sim))
    with pytest.raises(Refused, match=why):
        services.control.eject(12, "short", confirm=True)
    assert len(moves(sim)) == count


def test_a_real_printer_stays_locked_until_a_dry_run(services, sim):
    ready(sim)
    sim.simulated = False  # pretend this link is hardware
    with pytest.raises(Refused, match="locked"):
        services.control.eject(12, "short", confirm=True)
    with pytest.raises(Refused, match="dry run"):
        services.control.allow_eject(True)
    services.control.eject(12, "short", dry_run=True, confirm=True)
    assert not services.control.eject_status()["allowed"]  # a dry run alone does not unlock
    services.control.allow_eject(True)
    services.control._busy_until = 0
    services.control.eject(12, "short", confirm=True)


def test_a_simulated_dry_run_does_not_count(services, sim):
    ready(sim)
    services.control.eject(12, "short", dry_run=True, confirm=True)
    assert not services.control.eject_status()["dry_run_done"]


def test_long_jogs_work_but_stay_inside_the_travel(services, sim):
    ready(sim, gcode_state="IDLE")
    services.control.position.set({"x": 10.0, "y": 10.0, "z": 50.0})
    services.control.jog("x", 200, confirm=True)
    services.control._busy_until = 0
    with pytest.raises(Refused, match="leave the printer"):
        services.control.jog("y", 255, confirm=True)


def test_nothing_is_sent_while_another_move_is_running(services, sim):
    ready(sim)
    services.control.home(confirm=True)
    count = len(moves(sim))
    with pytest.raises(Refused, match="still running"):
        services.control.eject(12, "short", confirm=True)
    assert len(moves(sim)) == count
