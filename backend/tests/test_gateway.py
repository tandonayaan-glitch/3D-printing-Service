"""A real server and a real gateway agent, with the printer simulated in the gateway."""
import asyncio
import socket
import threading
import time

import httpx
import pytest
import uvicorn

from a1gateway import config as gateway_config
from a1gateway.__main__ import pair
from a1gateway.agent import Agent
from a1gateway.discovery import parse
from a1studio.app import create_app
from a1studio.errors import Refused
from a1studio.printer import commands, protocol
from conftest import make_3mf
from test_transports import wait_for

CREDS = {"username": "admin", "password": "correct-horse-battery"}


@pytest.fixture
def server(services):
    sock = socket.create_server(("127.0.0.1", 0))
    port = sock.getsockname()[1]
    app = create_app(services, background=False)
    instance = uvicorn.Server(uvicorn.Config(app, log_level="warning"))
    thread = threading.Thread(target=instance.run, kwargs={"sockets": [sock]}, daemon=True)
    thread.start()
    wait_for(lambda: instance.started)
    url = f"http://127.0.0.1:{port}"
    with httpx.Client(base_url=url) as client:
        client.headers["X-CSRF-Token"] = client.post("/api/auth/setup", json=CREDS).json()["csrf"]
        yield url, client
    instance.should_exit = True
    thread.join(10)


class Running:
    def __init__(self, settings):
        self.agent = Agent(settings)
        self.loop = asyncio.new_event_loop()
        self.thread = threading.Thread(target=self.loop.run_until_complete, args=(self.agent.run(),),
                                       daemon=True)
        self.thread.start()

    @property
    def sim(self):
        return self.agent.link

    def stop(self):
        if self.thread.is_alive():
            self.loop.call_soon_threadsafe(self.agent.stopping.set)
            self.thread.join(10)


@pytest.fixture
def paired(server, tmp_path, monkeypatch, services):
    url, client = server
    monkeypatch.setenv("A1GW_HOME", str(tmp_path / "gw"))
    code = client.post("/api/gateways/pairing-code").json()["code"]
    settings = pair({}, url, code, "Test Pi", None)
    settings.update(simulate=True, sim_auto=False)
    running = Running(settings)
    gateway_id = settings["gateway_id"]
    wait_for(lambda: services.sessions.online(gateway_id))
    assert client.post(f"/api/gateways/{gateway_id}/select").status_code == 200
    wait_for(lambda: services.manager.connected and services.manager.state.gcode_state == "IDLE")
    wait_for(lambda: services.manager.capabilities()["camera"]["available"])
    yield running, client, gateway_id, code, url
    running.stop()


def test_pairing_is_single_use_and_token_hashed(paired, services):
    _, client, gateway_id, code, url = paired
    again = httpx.post(f"{url}/api/gateway/v1/pair", json={"code": code, "info": {}})
    assert again.status_code == 403
    row = services.db.one("SELECT * FROM gateways")
    assert len(row["token_hash"]) == 64 and gateway_config.load()["token"] not in str(row)
    listing = client.get("/api/gateways").json()
    item = listing["items"][0]
    assert item["online"] and item["selected"] and item["name"] == "Test Pi" and item["simulated"]
    assert "token_hash" not in item and listing["selected"] == gateway_id


def test_control_and_telemetry_through_gateway(paired, services):
    running, client, *_ = paired
    status = client.get("/api/printer/status").json()
    assert status["via"]["type"] == "gateway" and status["simulated"]
    assert client.post("/api/control/bed", json={"value": 55}).json()["status"] == "acked"
    assert running.sim.data["bed_target_temper"] == 55
    wait_for(lambda: services.manager.state.snapshot()["bed_target"] == 55)


def test_print_through_gateway(paired, services, tmp_path):
    running, client, *_ = paired
    source = make_3mf(tmp_path / "g.3mf")
    file_id = client.post("/api/files", files={"file": ("g.gcode.3mf", source.read_bytes())}).json()["file"]["id"]
    r = client.post("/api/print/start", json={"file_id": file_id, "plate": 1, "plate_confirmed": True}, timeout=30)
    assert r.status_code == 200, r.text
    stored = list(running.agent.storage.root.iterdir())
    assert stored[0].read_bytes() == source.read_bytes()
    assert sum("project_file" in str(m) for m in running.sim.received) == 1
    for _ in range(400):
        running.sim.step(30)
        if running.sim.data["gcode_state"] == "FINISH":
            break
    wait_for(lambda: services.db.one("SELECT state FROM prints")["state"] == "success")


def test_storage_camera_logs_ping(paired, services):
    running, client, gateway_id, *_ = paired
    (running.agent.storage.root / "old.gcode.3mf").write_bytes(b"abc" * 1000)
    assert client.get("/api/storage").json()["entries"][0]["name"] == "old.gcode.3mf"
    assert client.get("/api/storage/download", params={"path": "/old.gcode.3mf"}).content == b"abc" * 1000
    assert client.delete("/api/storage", params={"path": "/old.gcode.3mf", "confirm": True}).status_code == 200
    assert client.get("/api/camera/snapshot").content.startswith(b"\xff\xd8")
    assert client.post(f"/api/gateways/{gateway_id}/test").json()["round_trip_ms"] >= 0
    assert client.get(f"/api/gateways/{gateway_id}/logs").json()["lines"]


def test_disconnect_reconnect_without_replay_then_revoke(paired, services):
    running, client, gateway_id, *_ = paired
    client.post("/api/control/bed", json={"value": 40})
    client.post(f"/api/gateways/{gateway_id}/disconnect")
    wait_for(lambda: not services.manager.connected)
    r = client.post("/api/control/bed", json={"value": 70})
    assert r.status_code == 409
    wait_for(lambda: services.manager.connected and services.manager.state.gcode_state, 15)
    assert [m["print"]["param"] for m in running.sim.received
            if m.get("print", {}).get("command") == "gcode_line"] == ["M140 S40\n"]
    token = gateway_config.load()["token"]
    assert client.delete(f"/api/gateways/{gateway_id}").status_code == 200
    assert client.get("/api/gateways").json()["items"] == []
    assert services.sessions.online(gateway_id) is None
    r = httpx.get(f"{paired[4]}/api/gateway/v1/files/x", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 401


def test_capabilities_are_enforced_and_explained(paired, services):
    running, client, *_ = paired
    running.agent.ftps_problem = "no card"
    running.agent.camera_problem = "busy"
    running.agent._queue(running.agent._hello("capabilities"))
    wait_for(lambda: not services.manager.capabilities()["print_start"]["available"])
    assert "no card" in services.manager.capabilities()["file_upload"]["reason"]
    assert client.get("/api/storage").status_code == 502
    running.sim.data["fun"] = "3EC1AFFF9CFF"
    running.sim.publish({"pushing": {"command": "pushall"}})
    wait_for(lambda: not services.manager.capabilities()["light_control"]["available"])
    with pytest.raises(Refused, match="Developer Mode"):
        services.control.set_light(True)


def test_gateway_refuses_duplicates_and_disallowed_requests(paired):
    agent = paired[0].agent
    message = {"id": "one", "payload": commands.light(True)}
    assert agent.check_publish(message) is None
    assert "Duplicate" in agent.check_publish(message)
    for payload in (commands.gcode("M302 S0"), {"upgrade": {"command": "start"}},
                    {"system": {"command": "get_access_code"}}):
        assert "allowlist" in agent.check_publish({"id": str(payload), "payload": payload})


@pytest.mark.parametrize("payload,needs", [
    (commands.jog("x", 1, 3000), {"xyz_movement"}), (commands.home(), {"xyz_movement"}),
    (commands.move_absolute({"x": 1, "z": 2}, 3000, 600, False), {"xyz_movement"}),
    (commands.extrude(5, 180), {"extruder"}), (commands.bed_temp(60), {"temperature_control"}),
    (commands.part_fan(50), {"fan_control"}), (commands.push_all(), {"telemetry"}),
    (commands.project_file("a.gcode.3mf", 1, "x", "a", bed_levelling=True, flow_cali=False,
                           vibration_cali=False, timelapse=False, use_ams=False, ams_mapping=[]),
     {"print_start"}),
])
def test_capability_mapping(payload, needs):
    assert protocol.required_capabilities(payload) == needs


def test_server_url_and_discovery_rules():
    assert gateway_config.check_server_url("http://192.168.1.4:8000/")
    with pytest.raises(ValueError):
        gateway_config.check_server_url("http://8.8.8.8")
    with pytest.raises(ValueError):
        gateway_config.check_printer_host("8.8.8.8")
    packet = (b"NOTIFY * HTTP/1.1\r\nLocation: 192.168.1.9\r\nNT: urn:bambulab-com:device:3dprinter:1\r\n"
              b"USN: 03900A000000001\r\nDevModel.bambu.com: N2S\r\n\r\n")
    assert parse(packet, "192.168.1.9")["serial"] == "03900A000000001"
    assert parse(b"NOTIFY * HTTP/1.1\r\nNT: other\r\n", "1.2.3.4") is None


def test_replaced_session_drops_cached_telemetry(services):
    from a1studio.gatewayhub.sessions import GatewayLink, GatewaySession

    class Loop:
        def is_closed(self):
            return True

    seen = []
    link = GatewayLink(services.sessions, "gw-x", "X")
    services.sessions.add(GatewaySession("gw-x", None, Loop(), ""))
    link.start(lambda _: None, lambda connected, error: seen.append(connected))
    seen.clear()
    services.sessions.add(GatewaySession("gw-x", None, Loop(), ""))
    assert seen == [False]
