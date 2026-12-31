import pytest

from a1studio.errors import NeedsConfirmation, Refused
from a1studio.printer import commands, protocol
from a1studio.sync import sync_from_printer


def report(sim, **values):
    sim.data.update(values)
    sim.publish({"pushing": {"command": "pushall"}})


def sent(sim):
    return [m["print"] for m in sim.received if "print" in m]


def test_preheat_needs_confirmation_and_cooldown_turns_all_off(services, sim):
    with pytest.raises(NeedsConfirmation, match="220"):
        services.control.preheat("PLA")
    services.control.preheat("PLA", confirm=True)
    assert [m["param"] for m in sent(sim)[-2:]] == ["M140 S60\n", "M104 S220\n"]
    services.control.cooldown()
    assert [m["param"] for m in sent(sim)[-3:]] == ["M140 S0\n", "M104 S0\n", "M106 P1 S0\n"]


@pytest.mark.parametrize("call", [
    lambda c: c.preheat("PLA", True), lambda c: c.cooldown(), lambda c: c.park("centre", True),
    lambda c: c.ams_action("resume", True), lambda c: c.read_tag(0, True),
])
def test_quick_actions_are_blocked_while_printing(services, sim, call):
    report(sim, gcode_state="RUNNING", home_flag=7)
    count = len(sim.received)
    with pytest.raises(Refused):
        call(services.control)
    assert len(sim.received) == count


def test_park_needs_homed_axes(services, sim):
    report(sim, home_flag=0)
    with pytest.raises(Refused, match="Home all"):
        services.control.park("top", True)
    report(sim, home_flag=7)
    services.control.park("front", True)
    assert "G1 Y250" in sent(sim)[-1]["param"]


def test_ams_commands(services, sim):
    services.control.read_tag(2, True)
    assert (sent(sim)[-1]["command"], sent(sim)[-1]["slot_id"]) == ("ams_get_rfid", 2)
    services.control.ams_settings(True, False, False)
    assert sent(sim)[-1]["tray_read_option"] is True
    services.control.set_option("auto_switch_filament", True)
    assert sent(sim)[-1]["auto_switch_filament"] is True
    with pytest.raises(Refused):
        services.control.read_tag(254, True)
    for payload in (commands.ams_control("done"), commands.ams_read_tag(1), commands.ams_read_settings(True, True, True)):
        assert protocol.required_capabilities(payload)


def test_sync_reads_the_printer_and_records_a_real_nozzle_only(services, sim):
    result = sync_from_printer(services)
    assert (result["nozzle"], result["slots"], result["nozzle_recorded"]) == (0.4, 4, False)
    assert not services.db.all("SELECT * FROM nozzles")
    sim.simulated = False  # pretend this link is hardware
    for _ in range(2):
        assert sync_from_printer(services)["nozzle_recorded"]
    rows = services.db.all("SELECT * FROM nozzles")
    assert [(r["diameter"], r["material"], r["active"]) for r in rows] == [(0.4, "stainless_steel", 1)]


def test_sync_needs_a_printer(authed):
    assert authed.post("/api/printer/sync").status_code == 409
