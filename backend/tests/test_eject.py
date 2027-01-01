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
                        assert 0 <= float(word[1:]) <= 256
    assert job["clear_z"] > height > job["push_z"] or height <= 1


def test_tall_clear_parks_the_toolhead_and_hits_near_the_top_with_the_rail():
    job = eject.plan(200, "tall")
    assert (job["hit"], job["push_z"]) == (180, 155)  # the rail is 25 mm above the nozzle
    [block] = job["blocks"]
    lines = [line for line in block.splitlines() if line.startswith("G1")]
    assert lines == ["G1 Z245 F600", "G1 X0 Y255 F4000", "G1 Z155 F600", "G1 Y0 F1200", "G1 Z245 F600"]
    assert eject.plan(200, "tall", hit=150)["push_z"] == 125
    for bad in (20, 199, 260):
        with pytest.raises(Refused, match="between"):
            eject.plan(200, "tall", hit=bad)


@pytest.mark.parametrize("height", [31, 80, 200])
def test_tall_clear_rises_before_moving_sideways(height):
    for dry_run in (False, True):
        lines = [line for line in eject.plan(height, "tall", dry_run=dry_run)["blocks"][0].splitlines() if line.startswith("G1")]
        assert lines[:2] == ["G1 Z245 F600", "G1 X0 Y255 F4000"] and lines[-1] == "G1 Z245 F600"


def g1(block):
    return [line for line in block.splitlines() if line.startswith("G1")]


@pytest.mark.parametrize("height,style", [(1, "short"), (20, "short"), (31, "tall"), (200, "tall"), (0, "unsure")])
def test_every_clear_starts_at_the_same_place_and_never_touches_the_plate(height, style):
    for dry_run in (False, True):
        job = eject.plan(height, style, dry_run=dry_run)
        assert g1(job["blocks"][0])[:2] == ["G1 Z245 F600", "G1 X0 Y255 F4000"]
        zs = [float(w[1:]) for b in job["blocks"] for line in g1(b) for w in line.split() if w[0] == "Z"]
        assert min(zs) >= eject.MIN_NOZZLE_Z


def test_not_sure_sweeps_low_and_slowly_and_crosses_only_up_high():
    job = eject.plan(0, "unsure")
    assert job["push_z"] == 2 and job["lanes"] == list(eject.LANES)
    for block in job["blocks"]:
        lines = g1(block)
        assert "G1 Y0 F600" in lines and lines[-1] == "G1 Z245 F600"
        height = 245
        for line in lines:
            words = line.split()
            if words[1].startswith("Z"):
                height = float(words[1][1:])
            elif words[1].startswith("X"):
                assert height == 245


def test_cooling_can_be_skipped_but_is_said_out_loud(services, sim):
    ready(sim, bed_temper=55)
    with pytest.raises(Refused, match="cool"):
        services.control.eject(0, "unsure", confirm=True)
    with pytest.raises(NeedsConfirmation, match="Cooling is skipped"):
        services.control.eject(0, "unsure", skip_cooling=True)
    count = len(moves(sim))
    services.control.eject(0, "unsure", confirm=True, skip_cooling=True)
    assert len(moves(sim)) == count + len(eject.LANES)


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


def test_the_last_successful_print_gives_the_height(authed, services, sim, add_file):
    assert authed.get("/api/motion/eject").json()["last_print"] is None
    record = add_file("vase.gcode.3mf")
    row = dict(file_id=record["id"], plate=1, name="vase", source="studio", simulated=1, started_at=1.0)
    services.db.insert("prints", state="success", **row)
    assert authed.get("/api/motion/eject").json()["last_print"] ["height"] == 24.0
    services.db.insert("prints", state="failed", **{**row, "started_at": 2.0})
    assert authed.get("/api/motion/eject").json()["last_print"] is None


def test_short_clear_goes_to_where_the_part_is():
    centre = {"x_from": 118, "x_to": 138, "y_from": 110, "y_to": 146}
    job = eject.plan(10, "short", area=centre)
    assert job["lanes"] == [128]
    assert "G1 X128 Y255" in job["blocks"][0] and "G1 Y0 " in job["blocks"][0]
    assert eject.plan(10, "short", area={**centre, "x_from": 20, "x_to": 120})["lanes"] == [36.7, 70, 103.3]
    with pytest.raises(Refused, match="back edge"):
        eject.plan(10, "short", area={**centre, "y_to": 250})
    with pytest.raises(Refused, match="rail only reaches"):
        eject.plan(100, "tall", area={**centre, "y_to": 40})


def test_the_part_position_is_read_from_the_sliced_file(tmp_path):
    from a1studio import sample, toolpath
    target = tmp_path / sample.NAME
    sample.write(target)
    area = toolpath.bounds(target, "Metadata/plate_1.gcode")
    assert 60 < area["x_from"] < 128 < area["x_to"] < 200


def test_history_has_one_row_per_run(services, sim):
    ready(sim)
    services.control.eject(0, "unsure", confirm=True)
    runs = services.control.eject_history()
    assert [r["action"] for r in runs] == ["unsure bed clear"]
