import os
import threading
import time

import pytest
from pyftpdlib.authorizers import DummyAuthorizer
from pyftpdlib.handlers import TLS_DTPHandler, TLS_FTPHandler
from pyftpdlib.servers import ThreadedFTPServer

from a1studio.printer import commands, tls
from a1studio.printer.camera import CameraClient
from a1studio.printer.ftps import FtpsStorage, StorageError
from a1studio.printer.manager import PrinterManager
from a1studio.printer.mqtt import MqttLink
from fake_printer import CODE, SERIAL, MqttBroker, Server, camera_handler, make_certs


@pytest.fixture(scope="module")
def certs(tmp_path_factory):
    directory = tmp_path_factory.mktemp("certs")
    ca, context = make_certs(directory)
    return directory, ca, context


@pytest.fixture(autouse=True)
def trust_test_ca(monkeypatch, certs):
    monkeypatch.setattr(tls, "CA_FILE", certs[1])


def wait_for(condition, timeout=8.0):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if condition():
            return
        time.sleep(0.02)
    raise AssertionError("timed out")


@pytest.fixture
def broker(certs):
    handler = MqttBroker()
    server = Server(certs[2], handler)
    handler.server = server
    yield handler
    server.close()


def attach(broker, serial=SERIAL, code=CODE):
    manager = PrinterManager()
    link = MqttLink("127.0.0.1", serial, code, port=broker.server.port)
    manager.attach(link, None, None, simulated=False)
    return manager


def test_mqtt_connect_telemetry_command_and_reconnect(broker):
    manager = attach(broker)
    try:
        wait_for(lambda: manager.status()["telemetry"]["nozzle_temp"] == 31.5)
        assert manager.send(commands.bed_temp(60)).status == "acked"
        assert any(m.get("print", {}).get("param") == "M140 S60\n" for m in broker.requests)
        broker.server.drop_all()
        wait_for(lambda: not manager.connected)
        assert manager.status()["telemetry"]["nozzle_temp"] is None
        wait_for(lambda: manager.connected)
    finally:
        manager.detach()


def test_mqtt_wrong_access_code(broker):
    manager = attach(broker, code="00000000")
    try:
        wait_for(lambda: manager.last_error and "access code" in manager.last_error)
        assert not manager.connected
    finally:
        manager.detach()


def test_mqtt_rejects_a_different_serial(broker):
    manager = attach(broker, serial="03900A999999999")
    try:
        wait_for(lambda: manager.last_error and "serial" in manager.last_error)
        assert not manager.connected and not broker.requests
    finally:
        manager.detach()


def test_mqtt_rejects_untrusted_certificate(broker, monkeypatch):
    monkeypatch.undo()
    manager = attach(broker)
    try:
        time.sleep(1.5)
        assert not manager.connected and not broker.requests
    finally:
        manager.detach()


class ImplicitHandler(TLS_FTPHandler):
    def handle(self):
        self.secure_connection(self.get_ssl_context())

    def handle_ssl_established(self):
        TLS_FTPHandler.handle(self)


class PrinterLikeDataHandler(TLS_DTPHandler):
    def _do_ssl_shutdown(self):
        # The client skips TLS shutdown, as the printer requires. pyftpdlib only
        # notices that on POSIX and loops forever on Windows.
        if os.name != "nt" or not self.receive:  # downloads and listings unwrap properly
            return super()._do_ssl_shutdown()
        self._ssl_closing = True
        # Close past the TLS layer; the DTP handler then reports the transfer.
        ssl_layer = next(c for c in type(self).__mro__ if c.__name__ == "SSLConnectionMixin")
        super(ssl_layer, self).close()


@pytest.fixture
def ftps_server(certs, tmp_path):
    directory = certs[0]
    root = tmp_path / "sdcard"
    root.mkdir()
    authorizer = DummyAuthorizer()
    authorizer.add_user("bblp", CODE, str(root), perm="elradfmw")
    handler = type("H", (ImplicitHandler,), {
        "authorizer": authorizer, "certfile": str(directory / "leaf.pem"),
        "keyfile": str(directory / "leaf.key"), "tls_data_required": True, "dtp_handler": PrinterLikeDataHandler,
    })
    server = ThreadedFTPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, kwargs={"timeout": 0.05}, daemon=True)
    thread.start()
    yield server.address[1], root
    server.close_all()


def test_ftps_upload_verify_list_download_delete(ftps_server, tmp_path):
    port, root = ftps_server
    source = tmp_path / "job.gcode.3mf"
    source.write_bytes(bytes(range(256)) * 2000)
    storage = FtpsStorage("127.0.0.1", SERIAL, CODE, port=port, timeout=10)
    seen = []
    storage.upload(source, "job.gcode.3mf", lambda sent, total: seen.append((sent, total)))
    assert (root / "job.gcode.3mf").read_bytes() == source.read_bytes() and seen[-1][0] == seen[-1][1]
    assert [e["name"] for e in storage.list("/")] == ["job.gcode.3mf"]
    storage.download("/job.gcode.3mf", tmp_path / "back")
    assert (tmp_path / "back").read_bytes() == source.read_bytes()
    storage.delete("/job.gcode.3mf")
    assert storage.list("/") == []


def test_ftps_bad_password(ftps_server):
    with pytest.raises(StorageError):
        FtpsStorage("127.0.0.1", SERIAL, "nope0000", port=ftps_server[0], timeout=5).list("/")


def test_camera_frames(certs):
    server = Server(certs[2], camera_handler)
    camera = CameraClient("127.0.0.1", SERIAL, CODE, port=server.port)
    try:
        counter, frame = camera.next_frame(timeout=8)
        assert frame.startswith(b"\xff\xd8") and camera.next_frame(counter, timeout=5)[0] > counter
    finally:
        camera.close()
        server.close()


def test_camera_wrong_code_reports_error(certs):
    server = Server(certs[2], camera_handler)
    camera = CameraClient("127.0.0.1", SERIAL, "00000000", port=server.port)
    try:
        assert camera.next_frame(timeout=1.5)[1] is None and camera.error
    finally:
        camera.close()
        server.close()
