import pytest

from a1studio.errors import NeedsConfirmation
from a1studio.position import Position, end_of_gcode


def test_end_of_file_follows_relative_moves():
    end = end_of_gcode(["G90", "G1 X100 Y50 Z10", "G91", "G1 Z5", "G90", "G1 Y200 ; present the plate"])
    assert end == {"x": 100.0, "y": 200.0, "z": 15.0}


def test_homing_in_a_file_makes_axes_unknown():
    assert end_of_gcode(["G1 X1 Y2 Z3", "G28 X"]) == {"x": None, "y": 2.0, "z": 3.0}
    assert end_of_gcode(["G1 X1 Y2 Z3", "G28"]) == {"x": None, "y": None, "z": None}


def test_impossible_coordinates_are_not_shown():
    position = Position()
    position.set({"x": -3, "y": 128, "z": 999})
    assert position.get() == {"x": None, "y": 128, "z": None}


def test_home_then_jog_is_followed_and_other_actions_forget(services, sim):
    control = services.control
    with pytest.raises(NeedsConfirmation, match="plate"):
        control.home_to_centre()
    control.home_to_centre(confirm=True)
    assert control.position.get() == {"x": 128.0, "y": 128.0, "z": 100.0}
    control._busy_until = 0
    for _ in range(3):
        sim.step(30)
    control.jog("x", 10, confirm=True)
    assert control.position.get()["x"] == 138.0
    control.set_light(True)
    assert control.position.get()["x"] == 138.0
    control._busy_until = 0
    control.home("", confirm=True)
    assert control.position.get() == {"x": None, "y": None, "z": None}


def test_reconnecting_forgets(services, sim):
    services.control.position.set({"x": 1, "y": 2, "z": 3})
    services.connect()
    assert services.control.position.get()["x"] is None
