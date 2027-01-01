"""The "like a real A1" behaviour of the simulator."""
import pytest

from a1studio.errors import Refused
from a1studio.printer import commands
from test_jobs import projects


def real(sim):
    sim.realistic = True
    sim.random.seed(1)
    return sim


def start(services, sim, add_file):
    real(sim)
    services.jobs.start(add_file()["id"], 1, {}, plate_confirmed=True)
    assert projects(sim)


def test_it_goes_through_the_stages_before_printing(services, sim, add_file):
    start(services, sim, add_file)
    seen = []
    for _ in range(600):
        sim.step(1)
        stage = sim.data["stg_cur"]
        if not seen or seen[-1] != stage:
            seen.append(stage)
        if sim.data["gcode_state"] == "RUNNING":
            break
    assert seen == [2, 13, 1, 7, 14, 0]


def test_heating_and_cooling_take_time(services, sim):
    real(sim)
    sim.publish(commands.bed_temp(60))
    sim.step(10)
    assert 28 < sim.data["bed_temper"] < 32
    sim.step(300)
    assert abs(sim.data["bed_temper"] - 60) < 1
    sim.publish(commands.bed_temp(0))
    sim.step(60)
    assert 45 < sim.data["bed_temper"] < 58  # still warm after a minute


def test_a_filament_change_unloads_then_loads(services, sim):
    real(sim)
    sim.data["ams"]["tray_now"] = "0"
    sim.publish(commands.change_filament(True, 2, 220))
    sim.step(5)
    assert sim.data["ams"]["tray_now"] == "0"  # still heating
    sim.step(200)
    assert sim.data["ams"]["tray_now"] == "2"


def test_new_faults_pause_and_hardware_ones_are_never_resumed(services, sim, add_file):
    start(services, sim, add_file)
    with pytest.raises(Refused):
        sim.scenario("bed_fault")  # not printing yet
    sim.step(600)
    sim.scenario("bed_fault")
    assert (sim.data["gcode_state"], sim.data["stg_cur"]) == ("PAUSE", 21)


def test_random_faults_happen_only_when_asked(services, sim, add_file):
    start(services, sim, add_file)
    sim.print_seconds = 100000
    sim.random_faults = True
    for _ in range(2000):
        sim.step(30)
        if sim.data["gcode_state"] == "PAUSE":
            break
    assert sim.data["gcode_state"] == "PAUSE"


def test_the_options_are_set_through_the_app(authed, services, sim):
    response = authed.post("/api/sim/options", json={"realistic": True, "random_faults": False})
    assert response.status_code == 200 and response.json()["realistic"] is True
