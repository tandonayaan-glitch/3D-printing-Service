from a1studio.printer.state import PrinterState, format_hms


def test_partial_reports_merge_and_unknowns_stay_none():
    s = PrinterState()
    assert s.snapshot()["nozzle_temp"] is None and s.snapshot()["homed"] is None
    s.apply({"print": {"command": "push_status", "nozzle_temper": 25, "gcode_state": "IDLE",
                       "ams": {"tray_now": "254"}, "home_flag": 5, "cooling_fan_speed": "15"}})
    s.apply({"print": {"command": "push_status", "bed_temper": 60, "ams": {"version": 2}}})
    snap = s.snapshot()
    assert snap["nozzle_temp"] == 25 and snap["bed_temp"] == 60 and snap["active_tray"] == 254
    assert snap["homed"] == {"x": True, "y": False, "z": True} and snap["part_fan"] == 100


def test_command_replies_do_not_pollute_telemetry():
    s = PrinterState()
    assert not s.apply({"print": {"command": "gcode_line", "param": "x", "result": "success"}})
    assert s.raw == {}


def test_developer_mode_and_errors():
    s = PrinterState()
    s.apply({"print": {"fun": "3EC1AFFF9CFF"}})
    assert s.developer_mode() is False
    s.apply({"print": {"fun": "3EC18FFF9CFF", "hms": [{"attr": 0x07008000, "code": 0x00020001}]}})
    assert s.developer_mode() is True
    assert format_hms(0x07008000, 0x00020001) == "0700-8000-0002-0001"
