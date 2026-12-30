import zipfile

import pytest

from a1studio import toolpath
from a1studio.errors import Refused
from a1studio.printer import commands, protocol


def test_slot_colour_is_sent_and_reported(services, sim):
    assert [t["id"] for t in services.manager.status()["telemetry"]["trays"]] == [0, 1, 2, 3, 254]
    services.control.set_slot(2, "PETG", "#ff8800")
    sent = sim.received[-1]["print"]
    assert (sent["ams_id"], sent["slot_id"], sent["tray_color"], sent["tray_info_idx"]) == (0, 2, "FF8800FF", "GFG99")
    tray = services.manager.status()["telemetry"]["trays"][2]
    assert tray["color"] == "#FF8800" and tray["material"] == "PETG"
    services.control.set_slot(254, "PLA", "000000")
    assert sim.received[-1]["print"]["ams_id"] == 255


@pytest.mark.parametrize("tray,material,color", [(9, "PLA", "#000000"), (0, "Wood", "#000000"), (0, "PLA", "red")])
def test_slot_validation(services, sim, tray, material, color):
    with pytest.raises(Refused):
        services.control.set_slot(tray, material, color)


def test_slot_locked_during_print(services, sim):
    sim.data["gcode_state"] = "RUNNING"
    sim.publish({"pushing": {"command": "pushall"}})
    with pytest.raises(Refused, match="during a print"):
        services.control.set_slot(0, "PLA", "#000000")


def test_setting_needs_the_filament_capability():
    payload = commands.filament_setting(0, "GFL99", "PLA", "000000", 190, 240)
    assert protocol.required_capabilities(payload) == {"filament_change"}


def test_toolpath_groups_by_tool_and_skips_start_gcode(tmp_path):
    path = tmp_path / "p.3mf"
    gcode = """M83
G1 X0 Y0
G1 X50 E5
; CHANGE_LAYER
G1 Z0.2
G1 X10 Y10
G1 X20 Y10 E1
T1
G1 X20 Y20 E1
G3 X10 Y20 I-5 J0 E1
G1 X0 Y0
T1000
"""
    with zipfile.ZipFile(path, "w") as archive:
        archive.writestr("Metadata/plate_1.gcode", gcode)
    result = toolpath.extract(path, "Metadata/plate_1.gcode")
    assert result["layers"] == 1 and result["tools"]["0"] == [10, 10, 0.2, 20, 10, 0.2]
    assert len(result["tools"]["1"]) > 12 and len(result["tools"]["1"]) % 6 == 0


def test_toolpath_endpoint(authed, add_file):
    record = add_file()
    assert authed.get(f"/api/files/{record['id']}/plates/1/toolpath").json()["segments"] == 0
    assert authed.get(f"/api/files/{record['id']}/plates/9/toolpath").status_code == 404
