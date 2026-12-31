"""Compile the ESP32 allowlist on the host and compare it with what the server sends.

Needs a C compiler and cJSON: set CJSON_DIR (or IDF_PATH), otherwise skipped.
"""
import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

from a1studio.printer import commands

ESP = Path(__file__).resolve().parents[2] / "gateway" / "esp32"


def cjson_dir():
    for candidate in (os.environ.get("CJSON_DIR"),
                      os.environ.get("IDF_PATH") and f"{os.environ['IDF_PATH']}/components/json/cJSON"):
        if candidate and (Path(candidate) / "cJSON.c").is_file():
            return Path(candidate)
    return None


@pytest.fixture(scope="module")
def policy(tmp_path_factory):
    source = cjson_dir()
    if not source or not shutil.which("gcc"):
        pytest.skip("needs gcc and CJSON_DIR or IDF_PATH")
    binary = tmp_path_factory.mktemp("esp") / "policy"
    subprocess.run(["gcc", "-Wall", "-Werror", "-D_DEFAULT_SOURCE", f"-I{source}", f"-I{ESP / 'main'}",
                    str(ESP / "test" / "policy_cli.c"), str(ESP / "main" / "policy.c"),
                    str(source / "cJSON.c"), "-lm", "-o", str(binary)], check=True)

    def run(payloads):
        text = "".join(json.dumps(p) + "\n" for p in payloads)
        result = subprocess.run([binary], input=text, capture_output=True, text=True, check=True)
        return result.stdout.splitlines()

    return run


def test_accepts_every_control_the_server_builds(policy):
    allowed = [
        commands.push_all(), commands.get_version(), commands.pause(), commands.resume(), commands.stop(),
        commands.light(True), commands.print_speed(3), commands.bed_temp(64), commands.nozzle_temp(218),
        commands.part_fan(89), commands.feed_rate(125), commands.flow_rate(95), commands.home(),
        commands.home("X"), commands.jog("x", -10.5, 3000), commands.jog("z", 0.2, 600),
        commands.move_absolute({"x": 120.5, "y": 85.25, "z": 30}, 3000, 600, True),
        commands.extrude(15.5, 180), commands.extrude(-5, 180), commands.skip_objects([3]),
        commands.change_filament(True, 254, 220), commands.filament_setting(1, "GFL99", "PLA", "FF0000", 190, 240), commands.ams_control("resume"),
        commands.ams_read_tag(1), commands.ams_read_settings(True, True, False), commands.calibration(True, False, False),
    ]
    assert policy(allowed) == ["ok"] * len(allowed)


def test_refuses_everything_dangerous(policy):
    refused = [
        commands.gcode(g) for g in (
            "M302 S0", "M502", "M211 S0", "M104 S400", "M140 S120", "G1 X9999", "G1 X1 ; M302",
            "M17 X1.2", "M106 P2 S10", "G1 F100", "G29", "M997", "G1 X1e9", "G1 Xnan")
    ] + [
        {"upgrade": {"command": "start"}}, {"system": {"command": "get_access_code"}},
        {"print": {"command": "gcode_file", "param": "x"}}, {"print": {"command": "project_file"}},
        {"a": {"command": "x"}, "b": {"command": "y"}}, [1], {"print": {}},
    ]
    results = policy(refused)
    assert len(results) == len(refused) and "ok" not in results
