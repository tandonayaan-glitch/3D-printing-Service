import pytest

from a1studio import gcode_safety
from a1studio.errors import NeedsConfirmation, Refused


def sent_gcode(sim):
    return [m["print"]["param"] for m in sim.received if m.get("print", {}).get("command") == "gcode_line"]


def test_disconnected_shows_no_telemetry_and_refuses(services, sim):
    sim.set_online(False)
    status = services.manager.status()
    assert not status["connected"] and status["telemetry"]["nozzle_temp"] is None
    with pytest.raises(Refused, match="not connected"):
        services.control.set_bed(60)


def test_temperatures(services, sim):
    c = services.control
    assert c.set_bed(64)["status"] == "acked" and sent_gcode(sim)[-1] == "M140 S64\n"
    assert c.set_nozzle(218)["status"] == "acked"
    for call, value in ((c.set_bed, 101), (c.set_bed, -1), (c.set_nozzle, 301)):
        with pytest.raises(Refused):
            call(value)
    with pytest.raises(NeedsConfirmation):
        c.set_nozzle(260)      # above the loaded PLA's maximum
    c.set_nozzle(260, confirm=True)
    sim.step(1)
    telemetry = services.manager.status()["telemetry"]
    assert telemetry["nozzle_target"] == 260 and telemetry["nozzle_temp"] < 260


def test_fan_and_light_and_rejection(services, sim):
    services.control.set_fan(89)
    assert sent_gcode(sim)[-1] == "M106 P1 S227\n"
    services.control.set_light(False)
    assert services.manager.status()["telemetry"]["light_on"] is False
    sim.reject_with = "mqtt message verify failed"
    with pytest.raises(Refused, match="Developer Mode"):
        services.control.set_light(True)


def test_unconfirmed_when_printer_silent(services, sim):
    sim.silent = True
    result = services.manager.send({"system": {"command": "ledctrl"}}, timeout=0.05)
    assert result.status == "unconfirmed"


def test_unhomed_motion_limits(services, sim):
    c = services.control
    with pytest.raises(NeedsConfirmation):
        c.jog("x", 5)
    with pytest.raises(Refused, match="not homed"):
        c.jog("x", 25, confirm=True)
    with pytest.raises(Refused, match="Home Z"):
        c.jog("z", -1, confirm=True)
    with pytest.raises(Refused, match="Home all"):
        c.move_absolute({"x": 10}, confirm=True)


@pytest.mark.parametrize("axis,distance,line", [
    ("x", 10.5, "G1 X10.5 F3000"), ("y", -5.25, "G1 Y-5.25 F3000"), ("z", 0.2, "G1 Z0.2 F600"),
])
def test_jog_gcode(services, sim, axis, distance, line):
    sim.data["home_flag"] = 7
    sim.publish({"pushing": {"command": "pushall"}})
    services.control.set_plate_clear(True)
    services.control.jog(axis, distance)
    lines = sent_gcode(sim)[-1].strip().splitlines()
    assert lines == ["M211 S", "M211 X1 Y1 Z1", "M1002 push_ref_mode", "G91", line,
                     "M1002 pop_ref_mode", "M211 R"]


def test_motion_bounds_and_busy(services, sim):
    c = services.control
    c.set_plate_clear(True)
    c.home()
    with pytest.raises(Refused, match="still running"):
        c.jog("x", 1)
    c._busy_until = 0
    for distance in (0, 0.01, 256.5, 1.234):
        with pytest.raises(Refused):
            c.jog("x", distance)
    for target in ({"x": 257}, {"y": -1}, {"z": 0.1}):
        with pytest.raises(Refused):
            c.move_absolute(target, confirm=True)
    c.move_absolute({"x": 120.5, "y": 85.25, "z": 30}, confirm=True)
    body = sent_gcode(sim)[-1]
    assert body.index("G1 Z30") < body.index("G1 X120.5 Y85.25") and "G90" in body


def test_plate_not_clear_needs_confirmation(services, sim):
    with pytest.raises(NeedsConfirmation, match="plate"):
        services.control.home()


def test_active_print_interlocks(services, sim):
    sim.data["gcode_state"] = "RUNNING"
    sim.publish({"pushing": {"command": "pushall"}})
    c = services.control
    for call in (lambda: c.jog("x", 1, confirm=True), lambda: c.home(confirm=True),
                 lambda: c.extrude(10), lambda: c.calibrate(True, False, False, True),
                 lambda: c.change_filament(False, 254, 220, True),
                 lambda: c.console_gcode("G28", confirm=True)):
        with pytest.raises(Refused):
            call()
    with pytest.raises(NeedsConfirmation):
        c.stop()
    with pytest.raises(NeedsConfirmation):
        c.set_bed(70)


def test_cold_extrusion_blocked(services, sim):
    with pytest.raises(Refused, match="Cold extrusion"):
        services.control.extrude(10)
    services.control.set_nozzle(220)
    with pytest.raises(Refused, match="Cold extrusion"):
        services.control.extrude(10)     # target set but not yet hot
    sim.step(60)
    services.control.extrude(15.5)
    assert sent_gcode(sim)[-1] == "M83\nG1 E15.5 F180\n"


def test_request_id_prevents_duplicates(authed, services, sim):
    body = {"value": 55, "request_id": "abc"}
    authed.post("/api/control/bed", json=body)
    authed.post("/api/control/bed", json=body)
    assert sent_gcode(sim) == ["M140 S55\n"]


@pytest.mark.parametrize("line,risk", [
    ("G28", "motion"), ("G1 X10 F3000", "motion"), ("G1 E5", "extrude"), ("M106 P1 S255", "caution"),
    ("M104 S220", "caution"), ("M104 S400", "blocked"), ("M140 S120", "blocked"),
    ("M302 S0", "blocked"), ("M302", "blocked"), ("M211 S0", "blocked"), ("M211 X0 Y0 Z0", "blocked"),
    ("M211 S", "safe"), ("M500", "blocked"), ("M17 X1.2", "blocked"), ("G1 X9999", "blocked"),
    ("RM -RF /", "blocked"), ("G380 S2 Z40", "blocked"), ("M1002 push_ref_mode", "safe"),
    ("G1 X1; M302", "motion"),
])
def test_gcode_classification(line, risk):
    assert gcode_safety.classify(line)["risk"] == risk


def test_console_strips_comments_and_is_gated(authed, sim):
    assert authed.post("/api/console/gcode", json={"gcode": "M400"}).status_code == 403
    assert authed.put("/api/console/state", json={"enabled": True, "password": "no"}).status_code == 403
    authed.put("/api/console/state", json={"enabled": True, "password": "correct-horse-battery"})
    assert authed.post("/api/console/gcode", json={"gcode": "M400 ; M302"}).status_code == 200
    assert sent_gcode(sim)[-1] == "M400\n"


def test_access_code_encrypted_and_never_returned(authed, services, monkeypatch):
    monkeypatch.setattr(services, "connect", lambda: None)
    r = authed.put("/api/printer/config", json={
        "host": "192.168.1.20", "serial": "03900A000000000", "access_code": "12345678"})
    assert r.status_code == 200 and "12345678" not in r.text
    assert "12345678" not in str(services.db.all("SELECT * FROM settings"))
    public = authed.put("/api/printer/config", json={
        "host": "8.8.8.8", "serial": "03900A000000000", "access_code": "12345678"})
    assert public.status_code == 422
    moved = authed.put("/api/printer/config", json={"host": "192.168.1.99", "serial": "03900A000000000"})
    assert moved.status_code == 422   # the stored code is not replayed to a new address
