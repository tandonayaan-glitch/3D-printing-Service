"""The ESP32 queue (queue32/), run here against a stand-in printer."""
import base64
import json
import sys
import time
from pathlib import Path

import pytest

from fake_printer import CODE, SERIAL, MqttBroker, Server, make_certs

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "queue32"))

import engine as q  # noqa: E402
import link  # noqa: E402
import web  # noqa: E402


class Printer:
    def __init__(self):
        self.sent, self.up = [], True

    def publish(self, payload):
        if self.up:
            self.sent.append(payload)
        return self.up

    def projects(self):
        return [m["print"] for m in self.sent if m.get("print", {}).get("command") == "project_file"]


def report(engine, state, job=None):
    data = {"command": "push_status", "gcode_state": state}
    if job:
        data["subtask_name"] = job
    engine.on_report({"print": data})


@pytest.fixture
def setup(tmp_path):
    printer, now = Printer(), [1000.0]
    engine = q.Engine(str(tmp_path / "queue.json"), printer.publish, clock=lambda: now[0])
    engine.on_connect()
    report(engine, "IDLE")
    return engine, printer, now


def run_copy(engine, printer, end="FINISH"):
    engine.tick()
    job = printer.projects()[-1]["subtask_name"]
    report(engine, "RUNNING", job)
    report(engine, end, job)


def test_nothing_starts_until_resumed_and_the_plate_is_clear(setup):
    engine, printer, _ = setup
    engine.add("cube.gcode.3mf")
    engine.tick()
    engine.resume()
    engine.tick()
    assert not printer.projects()
    engine.confirm_clear()
    engine.tick()
    assert printer.projects()[0]["url"] == "file:///sdcard/cube.gcode.3mf"


def test_ticked_items_loop_and_plain_ones_wait(setup):
    engine, printer, _ = setup
    engine.add("a.gcode.3mf", copies=2, auto=True)
    engine.add("b.gcode.3mf", copies=2)
    engine.resume()
    run_copy(engine, printer)
    run_copy(engine, printer)
    run_copy(engine, printer)  # a's own G-code left the plate clear, so b's first copy may start
    engine.tick()
    assert len(printer.projects()) == 3  # b is not ticked: its second copy waits for a person
    assert [i["done"] for i in engine.data["items"]] == [2, 1]


def test_a_failed_print_pauses_and_blocks_until_cleared(setup):
    engine, printer, _ = setup
    engine.add("a.gcode.3mf", copies=3, auto=True)
    engine.resume()
    run_copy(engine, printer, end="FAILED")
    engine.resume()
    engine.tick()
    assert len(printer.projects()) == 1
    engine.confirm_clear()
    engine.tick()
    assert len(printer.projects()) == 2


def test_silence_is_never_resent(setup):
    engine, printer, now = setup
    engine.add("a.gcode.3mf", auto=True)
    engine.resume()
    engine.tick()
    now[0] += q.START_TIMEOUT + 1
    engine.tick()
    engine.resume()
    engine.tick()
    assert len(printer.projects()) == 1 and engine.data["part_on_plate"]


def test_restart_is_paused_and_does_not_resend(setup, tmp_path):
    engine, printer, _ = setup
    engine.add("a.gcode.3mf", auto=True)
    engine.resume()
    engine.tick()
    job = printer.projects()[0]["subtask_name"]
    again = q.Engine(engine.path, printer.publish)
    assert again.paused
    again.on_connect()
    report(again, "RUNNING", job)
    report(again, "FINISH", job)
    again.tick()
    assert len(printer.projects()) == 1 and again.data["part_on_plate"]  # finished unwatched


def test_the_page_needs_the_password_and_a_header(setup):
    engine = setup[0]
    good = {"authorization": "Basic " + base64.b64encode(b"queue:long-password").decode()}
    assert web.handle(engine, "long-password", "GET", "/api/state", {}, "")[0] == 401
    assert web.handle(engine, "long-password", "GET", "/api/state", good, "")[0] == 200
    body = json.dumps({"file": "a.gcode.3mf"})
    assert web.handle(engine, "long-password", "POST", "/api/add", good, body)[0] == 403
    assert web.handle(engine, "long-password", "POST", "/api/add", {**good, "x-queue": "1"}, body)[0] == 200
    assert web.handle(engine, "long-password", "POST", "/api/add", {**good, "x-queue": "1"},
                      '{"file": "../x.3mf"}')[0] == 400


def test_the_page_locks_after_repeated_wrong_passwords(setup, monkeypatch):
    monkeypatch.setattr(web, "_wrong", [0, 0])
    engine = setup[0]
    good = {"authorization": "Basic " + base64.b64encode(b"queue:long-password").decode()}
    wrong = {"authorization": "Basic " + base64.b64encode(b"queue:guess-guess").decode()}
    for _ in range(20):  # no password at all is not counted
        assert web.handle(engine, "long-password", "GET", "/", {}, "")[0] == 401
    for _ in range(web.MAX_WRONG):
        assert web.handle(engine, "long-password", "GET", "/", wrong, "")[0] == 401
    assert web.handle(engine, "long-password", "GET", "/", good, "")[0] == 429


def test_talks_to_a_printer_over_tls(tmp_path):
    ca, context = make_certs(tmp_path)
    broker = MqttBroker()
    server = Server(context, broker)
    got = []
    client = link.Link("127.0.0.1", SERIAL, CODE, ca.read_text(), port=server.port, on_report=got.append)
    client.connect()
    try:
        assert client.publish({"pushing": {"command": "pushall"}})
        for _ in range(100):
            client.poll()
            if got:
                break
            time.sleep(0.02)
        assert got[0]["print"]["gcode_state"] == "IDLE"
    finally:
        client.close()
    with pytest.raises(OSError):
        link.Link("127.0.0.1", "0OTHERSERIAL000", CODE, ca.read_text(), port=server.port).connect()
