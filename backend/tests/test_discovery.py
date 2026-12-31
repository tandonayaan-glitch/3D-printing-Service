import socket
import threading
import time

import pytest

from a1studio import discovery, selftest


def packet(serial="03919A000000001", host="192.168.1.50", kind=discovery.PRINTER_TYPE):
    return (f"NOTIFY * HTTP/1.1\r\nHost: 239.255.255.250:1990\r\nNT: {kind}\r\nUSN: {serial}\r\n"
            f"Location: {host}\r\nDevModel.bambu.com: N2S\r\nDevName.bambu.com: Workshop\r\n\r\n").encode()


def test_reads_an_announcement():
    assert discovery.parse(packet()) == {
        "serial": "03919A000000001", "host": "192.168.1.50", "name": "Workshop", "model": "A1"}


@pytest.mark.parametrize("bad", [
    b"", b"GET / HTTP/1.1", packet(host="8.8.8.8"), packet(host="printer.example.com"),
    packet(serial="<script>"), packet(kind="urn:other"),
])
def test_ignores_anything_else(bad):
    assert discovery.parse(bad) is None


def test_listens_on_the_network():
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
        probe.bind(("", 0))
        port = probe.getsockname()[1]

    def announce():
        time.sleep(0.2)
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as out:
            out.sendto(packet(), ("127.0.0.1", port))

    threading.Thread(target=announce).start()
    assert [p["serial"] for p in discovery.discover(1.0, port)] == ["03919A000000001"]


def test_self_test_passes_and_leaves_the_app_alone(authed, services):
    response = authed.post("/api/sim/selftest")
    assert response.status_code == 200, response.text
    results = response.json()["results"]
    assert len(results) > 15
    assert [r for r in results if not r["ok"]] == []
    assert not services.manager.configured
    assert selftest.run()["results"]


def test_discover_needs_sign_in(client):
    assert client.post("/api/printer/discover").status_code == 401


def test_new_scenarios_and_remaining_filament(services, sim):
    assert services.manager.status()["telemetry"]["trays"][1]["remain"] == 80
    sim.scenario("empty_slot")
    assert services.manager.status()["telemetry"]["trays"][3]["color"] is None
    sim.scenario("remove_sd")
    assert services.manager.status()["telemetry"]["sdcard"] is False


def test_analytics_extras(authed):
    body = authed.get("/api/analytics").json()
    assert body["weekdays"] == [0] * 7 and body["problems"] == []
