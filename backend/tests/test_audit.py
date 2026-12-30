"""Regressions for the problems found in the pre-hardware audit."""
import zipfile

import pytest

from a1studio import gcode_safety, threemf
from a1studio.checks import resolve_mapping
from a1studio.errors import NeedsConfirmation, Refused
from a1studio.toolpath import extract

from conftest import make_3mf


def report(sim, **values):
    sim.data.update(values)
    sim.publish({"pushing": {"command": "pushall"}})


@pytest.mark.parametrize("line", ["G92 Z100", "G92 X0 Y0", "G92", "G92 E0 Z50"])
def test_coordinates_cannot_be_redefined(line):
    assert gcode_safety.classify(line)["risk"] == "blocked"


def test_extruder_reset_is_still_allowed():
    assert gcode_safety.classify("G92 E0")["risk"] == "caution"


@pytest.mark.parametrize("block", ["G28\nG1 E5", "G1 X10 E1", "M83\nG1 E2\nG1 Z-5"])
def test_motion_mixed_with_extrusion_keeps_motion_interlocks(services, sim, block):
    report(sim, nozzle_temper=220, nozzle_target_temper=220, home_flag=0)
    if "G1 X" in block or "G1 Z" in block:
        with pytest.raises(Refused, match="Home all axes"):
            services.control.console_gcode(block, confirm=True)
    else:
        with pytest.raises(NeedsConfirmation, match="plate"):
            services.control.console_gcode(block)


def test_resume_with_a_reported_fault_needs_confirmation(services, sim):
    report(sim, gcode_state="PAUSE", print_error=0x03008000)
    with pytest.raises(NeedsConfirmation, match="0300-8000"):
        services.control.resume()


def test_plate_cannot_be_confirmed_while_disconnected(services, sim):
    services.manager._on_status(False, "gone")
    with pytest.raises(Refused, match="Connect"):
        services.jobs.confirm_plate_clear()


def test_unused_mapping_positions_are_blanked():
    plate = {"filaments": [{"id": 2}]}
    assert resolve_mapping(plate, {}, {"use_ams": True, "ams_mapping": [999, 1, 7]}) == (True, [-1, 1])


def test_absurd_filament_number_is_refused(tmp_path):
    source = make_3mf(tmp_path / "a.3mf")
    target = tmp_path / "b.3mf"
    with zipfile.ZipFile(source) as old, zipfile.ZipFile(target, "w") as new:
        for item in old.infolist():
            data = old.read(item)
            if item.filename.endswith("slice_info.config"):
                data = data.replace(b'<filament id="1"', b'<filament id="1000000000"')
            new.writestr(item.filename, data)
    with pytest.raises(threemf.InvalidArchive):
        threemf.parse(target)


def test_toolpath_ignores_absurd_numbers(tmp_path):
    path = tmp_path / "p.3mf"
    huge = "9" * 400
    with zipfile.ZipFile(path, "w") as archive:
        archive.writestr("g", f"; CHANGE_LAYER\nM83\nG2 X10 Y10 I{huge} J0 E1\nG1 X{huge} E1\n")
    assert all(abs(v) < 1000 for points in extract(path, "g")["tools"].values() for v in points)


def test_console_password_guessing_is_limited(authed):
    codes = [authed.put("/api/console/state", json={"enabled": True, "password": "wrong-password"}).status_code
             for _ in range(7)]
    assert codes[0] == 403 and codes[-1] == 429


def test_chunked_request_without_length_is_refused(client):
    reply = client.post("/api/auth/login", content=iter([b"{}"]), headers={"Content-Type": "application/json"})
    assert reply.status_code == 411


def test_no_heater_alarm_after_an_outage(services, sim):
    report(sim, nozzle_temper=220, nozzle_target_temper=220)
    services.manager._on_status(False, "power cut")
    sim.data.update(nozzle_temper=40)  # it cooled while out of sight
    services.manager._on_status(True, None)
    report(sim, nozzle_temper=40, nozzle_target_temper=220)
    assert not [e for e in services.db.all("SELECT * FROM events") if e["kind"] == "temperature"]


def test_simulator_queue_never_reaches_a_printer(services, sim, add_file):
    record = add_file()
    services.jobs.add(record["id"], 1, copies=3)
    services.jobs.set_paused(False)
    assert services.jobs.next_item()
    sim.simulated = False  # pretend this link is hardware
    services.control.set_plate_clear(True)
    services.jobs.tick()
    assert services.jobs.next_item() is None
    assert not any("project_file" in str(sent) for sent in sim.received)


def test_changing_connection_pauses_the_queue_and_closes_the_print(services, sim, add_file):
    record = add_file()
    item = services.jobs.add(record["id"], 1, copies=2)
    services.jobs.set_paused(False)
    services.control.set_plate_clear(True)
    services.jobs.tick()
    assert services.monitor.open_print()
    services.save_printer("127.0.0.1", "A" * 15, "12345678", False)
    assert services.jobs.paused and not services.monitor.open_print()
    assert services.db.one("SELECT state FROM queue WHERE id=?", (item,))["state"] == "pending"
    services.jobs.remove(item)
