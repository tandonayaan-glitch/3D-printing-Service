"""Regressions for the interlock review."""
import pytest

from a1studio.errors import NeedsConfirmation, Refused
from test_control import sent_gcode
from test_jobs import projects


def report(sim, **data):
    sim.data.update(data)
    sim.publish({"pushing": {"command": "pushall"}})


def start_without_reply(services, sim, file_id, monkeypatch):
    """Submit a print that the printer has not yet reported in any way."""
    real = services.manager.send
    monkeypatch.setattr(services.manager, "send", lambda p, timeout=5.0: real(p, timeout=0.05))
    sim.silent = True
    services.jobs.start(file_id, 1, {}, plate_confirmed=True)
    sim.silent = False


def test_console_refuses_mode_changes_during_a_print(services, sim):
    report(sim, gcode_state="RUNNING")
    for line in ("G91", "M83", "G92 X0", "M106 S0"):
        with pytest.raises(Refused, match="only accepts M400"):
            services.control.console_gcode(line, confirm=True)
    services.control.console_gcode("M400")


def test_console_motion_needs_homing_and_is_guarded(services, sim):
    with pytest.raises(Refused, match="Home all"):
        services.control.console_gcode("G1 Z-100", confirm=True)
    report(sim, home_flag=7)
    services.control.console_gcode("G1 Z5", confirm=True)
    assert sent_gcode(sim)[-1] == "M211 S\nM211 X1 Y1 Z1\nG1 Z5\nM211 R\n"


def test_no_stale_telemetry_after_reconnect(services, sim):
    services.control.set_plate_clear(True)
    sim.silent = True
    sim.set_online(False)
    sim.set_online(True)
    assert not services.control.plate_clear
    with pytest.raises(Refused, match="first telemetry"):
        services.control.home("X", confirm=True)


def test_manual_actions_blocked_while_a_print_starts(services, sim, add_file, monkeypatch):
    start_without_reply(services, sim, add_file()["id"], monkeypatch)
    for call in (lambda: services.control.jog("z", 1, confirm=True),
                 lambda: services.control.change_filament(False, 254, 220, True)):
        with pytest.raises(Refused, match="being started"):
            call()


def test_every_home_checks_the_plate_and_warnings_are_combined(services, sim):
    with pytest.raises(NeedsConfirmation, match="plate"):
        services.control.home("X")
    with pytest.raises(NeedsConfirmation) as caught:
        services.control.jog("x", 5)
    assert "not homed" in str(caught.value) and "plate" in str(caught.value)


def test_stale_job_name_does_not_orphan_our_print(services, sim, add_file, monkeypatch):
    report(sim, subtask_name="previous_job")
    start_without_reply(services, sim, add_file()["id"], monkeypatch)
    name = services.db.one("SELECT name FROM prints")["name"]
    report(sim, gcode_state="PREPARE", subtask_name="previous_job")
    report(sim, gcode_state="RUNNING", subtask_name=name)
    rows = services.db.all("SELECT source, state FROM prints")
    assert rows == [{"source": "studio", "state": "printing"}]


@pytest.mark.parametrize("change", ["pause", "remove", "plate"])
def test_changes_during_upload_abort_the_start(services, sim, add_file, monkeypatch, change):
    item = services.jobs.add(add_file()["id"], 1)
    services.jobs.set_paused(False)
    services.jobs.confirm_plate_clear()
    upload = services.manager.storage.upload

    def slow_upload(local, name, progress=None):
        upload(local, name, progress)
        if change == "pause":
            services.jobs.set_paused(True, "Paused by you")
        elif change == "plate":
            services.control.set_plate_clear(False)
        else:
            with pytest.raises(Refused):
                services.jobs.remove(item)
            services.db.execute("DELETE FROM queue")

    monkeypatch.setattr(services.manager.storage, "upload", slow_upload)
    services.jobs.tick()
    assert not projects(sim)


def test_unauthenticated_upload_rejected_before_parsing(client):
    r = client.post("/api/files", files={"file": ("a.3mf", b"x" * 200_000)})
    assert r.status_code == 401


def test_calibration_is_not_recorded_as_a_print(services, sim):
    services.control.set_plate_clear(True)
    services.control.calibrate(True, False, False, confirm=True)
    report(sim, gcode_state="RUNNING")
    report(sim, gcode_state="FINISH")
    assert services.db.all("SELECT * FROM prints") == []
    report(sim, gcode_state="RUNNING", subtask_name="from_phone")
    assert len(services.db.all("SELECT * FROM prints")) == 1
