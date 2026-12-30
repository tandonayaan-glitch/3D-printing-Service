import pytest

from a1studio import sample, threemf
from a1studio.printer.simulator import SimulatedPrinter


@pytest.fixture
def sim_on(authed, services):
    assert authed.post("/api/printer/simulator").status_code == 200
    link = services.manager.link
    assert isinstance(link, SimulatedPrinter)
    return link


def act(client, action):
    return client.post("/api/sim/action", json={"action": action})


def run_to_running(link):
    for _ in range(40):
        link.step(3)
        if link.data["gcode_state"] == "RUNNING":
            return
    raise AssertionError(link.data["gcode_state"])


def test_sample_file_is_valid_and_stable(tmp_path):
    sample.write(tmp_path / "a.3mf")
    sample.write(tmp_path / "b.3mf")
    assert (tmp_path / "a.3mf").read_bytes() == (tmp_path / "b.3mf").read_bytes()
    plate = threemf.parse(tmp_path / "a.3mf")["plates"][0]
    assert plate["sample"] and not plate["errors"] and not plate["warnings"]
    assert (plate["layers"], plate["print_seconds"]) == (150, 2880)


def test_start_sample_print_uses_the_file(authed, services, sim_on):
    assert authed.post("/api/sim/print").status_code == 200
    run_to_running(sim_on)
    telemetry = services.manager.status()["telemetry"]
    assert telemetry["total_layers"] == 150 and sim_on.print_seconds == 2880 and telemetry["active_tray"] == 0
    assert services.monitor.open_print()["simulated"] == 1


@pytest.mark.parametrize("action,stage", [("filament_runout", "Filament runout"), ("nozzle_clog", "Nozzle clog")])
def test_faults_pause_and_are_reported(authed, services, sim_on, action, stage):
    authed.post("/api/sim/print")
    run_to_running(sim_on)
    assert act(authed, action).status_code == 200
    telemetry = services.manager.status()["telemetry"]
    assert telemetry["gcode_state"] == "PAUSE" and telemetry["errors"]
    assert authed.get("/api/recovery").json()["state"] in ("WAITING_FOR_CONFIRMATION", "HARDWARE_ERROR")


def test_power_cut_then_resume_on_the_printer_screen(authed, services, sim_on):
    authed.post("/api/sim/print")
    run_to_running(sim_on)
    sim_on.step(20)
    assert act(authed, "power_cut").status_code == 200
    assert not services.manager.status()["connected"]
    assert act(authed, "reconnect").status_code == 409  # no power yet
    assert act(authed, "restore_power").status_code == 200
    assert authed.get("/api/recovery").json()["state"] == "WAITING_FOR_CONFIRMATION"
    assert act(authed, "resume_on_screen").status_code == 200
    run_to_running(sim_on)
    assert authed.get("/api/recovery").json()["state"] in ("RECOVERED", "PRINTING")
    assert services.monitor.open_print() is not None


def test_network_and_gateway_drops(authed, services, sim_on):
    act(authed, "gateway_drop")
    status = services.manager.status()
    assert not status["connected"] and status["via"]["type"] == "gateway"
    act(authed, "gateway_restore")
    assert services.manager.status()["connected"]
    act(authed, "disconnect")
    act(authed, "reconnect")
    assert services.manager.status()["connected"]


def test_scenarios_refused_when_they_make_no_sense(authed, sim_on):
    for action in ("finish", "fail", "nozzle_clog", "restore_power", "resume_on_screen", "reconnect"):
        assert act(authed, action).status_code == 409, action
    assert act(authed, "explode").status_code == 422


def test_scenarios_never_touch_another_link(authed, services, sim):
    sim_like = services.manager.link
    services.manager.link = object()  # stands in for a real printer link
    try:
        for path, body in (("action", {"action": "fail"}), ("speed", {"speed": 1}), ("sample", None), ("print", None)):
            assert authed.post(f"/api/sim/{path}", json=body).status_code == 409
        assert authed.get("/api/sim").json() == {"active": False}
    finally:
        services.manager.link = sim_like


def test_sample_can_never_go_to_a_real_printer(authed, services, sim_on):
    record = authed.post("/api/sim/sample").json()["file"]
    sim_on.simulated = False  # pretend this link is hardware
    errors = services.jobs.preflight(record["id"], 1, {})["errors"]
    assert any("never be sent" in e for e in errors)
