"""Bridges one printer to A1 Studio over an outbound, authenticated websocket.

Rules: nothing is queued while either side is away, nothing is retried, each
command id runs once, and only allowlisted requests reach the printer.
"""
from __future__ import annotations

import asyncio
import collections
import contextlib
import json
import logging
import os
import random
import ssl
import tempfile
import threading
import time
import urllib.request
from pathlib import Path

import websockets
from websockets.asyncio.client import connect

from a1studio.printer import commands, protocol
from a1studio.printer.state import MQTT_SIGNATURE_REQUIRED_BIT

from . import config as configuration
from . import hardware

log = logging.getLogger("a1gateway")
log.setLevel(logging.INFO)

HEARTBEAT_SECONDS = 15
MAX_COMMANDS_PER_SECOND = 20
STORAGE_PATHS = ("/", "/cache", "/timelapse", "/model")
_CONTROL = ("temperature_control", "fan_control", "light_control", "speed_control", "print_control",
            "xyz_movement", "extruder", "filament_change", "calibration", "print_options",
            "console_gcode", "print_start")


class LogBuffer(logging.Handler):
    def __init__(self) -> None:
        super().__init__()
        self.lines: collections.deque[str] = collections.deque(maxlen=300)
        self.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))

    def emit(self, record: logging.LogRecord) -> None:
        self.lines.append(self.format(record))


def build_drivers(settings: dict):
    """Return (link, storage, camera, simulated) for the configured printer."""
    printer = settings.get("printer") or {}
    if settings.get("simulate"):
        from a1studio.printer.simulator import SimulatedCamera, SimulatedPrinter, SimulatedStorage

        storage = SimulatedStorage(configuration.home() / "simulated_sd")
        return SimulatedPrinter(storage, auto=settings.get("sim_auto", True)), storage, SimulatedCamera(), True
    from a1studio.printer.camera import CameraClient
    from a1studio.printer.ftps import FtpsStorage
    from a1studio.printer.mqtt import MqttLink

    args = (configuration.check_printer_host(printer["host"]), printer["serial"], printer["access_code"])
    verify = printer.get("verify_tls", True)
    return (MqttLink(*args, verify_tls=verify), FtpsStorage(*args, verify_tls=verify),
            CameraClient(*args, verify_tls=verify), False)


class Agent:
    def __init__(self, settings: dict, drivers=None):
        self.settings = settings
        self.server = configuration.check_server_url(settings["server"])
        self.link, self.storage, self.camera, self.simulated = drivers or build_drivers(settings)
        self.serial = (settings.get("printer") or {}).get("serial") or ("SIMULATED" if self.simulated else "")
        self.info = hardware.describe(settings.get("name") or "")
        self.started = time.monotonic()
        self.logs = LogBuffer()
        logging.getLogger().addHandler(self.logs)
        self.connected = False
        self.error: str | None = "Connecting to the printer"
        self.ftps_problem: str | None = "Not tested yet"
        self.camera_problem: str | None = "Not tested yet"
        self.developer_mode = True
        self._seen: collections.deque[str] = collections.deque(maxlen=1000)
        self._sent_times: collections.deque[float] = collections.deque(maxlen=MAX_COMMANDS_PER_SECOND)
        self._socket = None
        self._loop: asyncio.AbstractEventLoop | None = None
        self._outbox: asyncio.Queue | None = None
        self._camera_until = 0.0
        self._camera_task: asyncio.Task | None = None
        self._tasks: set[asyncio.Task] = set()
        self.stopping = asyncio.Event()
        self._context = self._tls_context()

    def _tls_context(self) -> ssl.SSLContext | None:
        if not self.server.startswith("https"):
            return None
        return ssl.create_default_context(cafile=self.settings.get("ca_file") or None)

    # -- capabilities ----------------------------------------------------------
    def capabilities(self) -> dict:
        caps = protocol.all_available()

        def off(names, reason):
            for name in names:
                caps[name] = {"available": False, "reason": reason}

        if not self.developer_mode:
            off(_CONTROL, "Developer Mode is off on the printer")
        if self.ftps_problem:
            off(("file_upload", "print_start", "file_storage"), f"FTPS unavailable: {self.ftps_problem}")
        if self.camera_problem:
            off(("camera",), f"Camera unavailable: {self.camera_problem}")
        return caps

    def _hello(self, kind: str = "hello") -> dict:
        return {
            "type": kind, "protocol": protocol.PROTOCOL_VERSION, "info": self.info,
            "simulated": self.simulated, "uptime": round(time.monotonic() - self.started),
            "capabilities": self.capabilities(),
            "printer": {"connected": self.connected, "error": self.error, "serial": self.serial},
        }

    # -- printer side (callbacks arrive on other threads) ------------------------
    def _queue(self, message: dict) -> None:
        def put() -> None:
            if self._outbox is not None and self._outbox.qsize() < 500:
                self._outbox.put_nowait(message)

        if self._loop and not self._loop.is_closed():
            self._loop.call_soon_threadsafe(put)

    def _on_report(self, payload: dict) -> None:
        fun = (payload.get("print") or {}).get("fun")
        if fun:
            with contextlib.suppress(ValueError):
                enabled = not int(str(fun), 16) & MQTT_SIGNATURE_REQUIRED_BIT
                if enabled != self.developer_mode:
                    self.developer_mode = enabled
                    self._queue(self._hello("capabilities"))
        self._queue({"type": "report", "payload": payload})

    def _on_status(self, connected: bool, error: str | None) -> None:
        changed = connected != self.connected
        self.connected, self.error = connected, error
        if changed:
            log.info("Printer %s", "connected" if connected else f"disconnected: {error}")
            if connected:
                threading.Thread(target=self.probe, daemon=True).start()
        self._queue(self._hello("heartbeat"))

    def probe(self) -> None:
        """Check what actually works; the result is what gets advertised."""
        try:
            self.storage.list("/")
            self.ftps_problem = None
        except Exception as exc:
            self.ftps_problem = str(exc)[:150]
        _, frame = self.camera.next_frame(timeout=8)
        self.camera_problem = None if frame else (self.camera.error or "no frame received")[:150]
        log.info("Probe: FTPS %s, camera %s", self.ftps_problem or "ok", self.camera_problem or "ok")
        self._queue(self._hello("capabilities"))

    # -- commands from A1 Studio -----------------------------------------------
    def check_publish(self, message: dict) -> str | None:
        command_id = str(message.get("id") or "")
        if not command_id:
            return "Command has no id"
        if command_id in self._seen:
            return "Duplicate command ignored"
        self._seen.append(command_id)
        payload = message.get("payload")
        refused = protocol.refusal(payload, self.capabilities()) if isinstance(payload, dict) else "Malformed request"
        if refused:
            return refused
        now = time.monotonic()
        if len(self._sent_times) == MAX_COMMANDS_PER_SECOND and now - self._sent_times[0] < 1:
            return "Too many commands"
        self._sent_times.append(now)
        if not self.connected:
            return "The printer is not connected"
        return None

    async def _send(self, socket, message: dict) -> None:
        await socket.send(json.dumps(message))

    async def handle(self, socket, message: dict) -> None:
        kind = message.get("type")
        if kind == "publish":
            error = self.check_publish(message)
            if not error and not self.link.publish(message["payload"]):
                error = "Could not send to the printer"
            log.info("Command %s: %s", next(iter(message.get("payload") or {"?": 0})), error or "sent")
            await self._send(socket, {"type": "ack", "id": message.get("id"), "ok": not error, "error": error})
        elif kind == "refresh" and self.connected:
            self.link.publish(commands.get_version())
            self.link.publish(commands.push_all())
        elif kind == "camera":
            self._camera_until = time.monotonic() + 12 if message.get("on") else 0
            if message.get("on") and (self._camera_task is None or self._camera_task.done()):
                self._camera_task = asyncio.create_task(self._stream(socket))
        elif kind == "ping":
            await self._result(socket, message, {"printer_connected": self.connected,
                                                 "uptime": round(time.monotonic() - self.started)})
        elif kind == "logs":
            await self._result(socket, message, list(self.logs.lines))
        elif kind == "storage":
            task = asyncio.create_task(self._storage(socket, message))
            self._tasks.add(task)
            task.add_done_callback(self._tasks.discard)

    async def _result(self, socket, message: dict, data=None, error: str | None = None) -> None:
        await self._send(socket, {"type": "result", "id": message.get("id"), "ok": not error,
                                  "data": data, "error": error})

    async def _stream(self, socket) -> None:
        counter = 0
        with contextlib.suppress(websockets.ConnectionClosed):
            while time.monotonic() < self._camera_until:
                counter, frame = await asyncio.to_thread(self.camera.next_frame, counter, 5.0)
                if frame:
                    await socket.send(frame)

    async def _storage(self, socket, message: dict) -> None:
        if str(message.get("id")) in self._seen:
            return
        self._seen.append(str(message.get("id")))
        try:
            data = await asyncio.to_thread(self.storage_operation, message)
            await self._result(socket, message, data)
        except Exception as exc:
            log.warning("Storage %s failed: %s", message.get("op"), exc)
            await self._result(socket, message, error=str(exc)[:300])

    def storage_operation(self, message: dict):
        operation = message.get("op")
        needed = {"upload": "file_upload", "list": "file_storage", "delete": "file_storage",
                  "download": "file_storage"}.get(str(operation))
        if not needed:
            raise ValueError("Unknown storage operation")
        state = self.capabilities()[needed]
        if not state["available"]:
            raise ValueError(state["reason"])
        if operation == "list":
            if message.get("path") not in STORAGE_PATHS:
                raise ValueError("Folder not allowed")
            return self.storage.list(message["path"])
        if operation in ("delete", "download"):
            path = str(message.get("path", ""))
            if not path.startswith("/") or ".." in path or any(ord(c) < 32 for c in path):
                raise ValueError("Invalid path")
        with tempfile.TemporaryDirectory(dir=configuration.home()) as directory:
            local = Path(directory) / "transfer"
            if operation == "upload":
                name = str(message.get("name", ""))
                if not name.endswith(".gcode.3mf") or "/" in name or "\\" in name or name.startswith("."):
                    raise ValueError("Only .gcode.3mf files can be uploaded")
                self._fetch(message["ticket"], local)
                if local.stat().st_size != message.get("size"):
                    raise ValueError("The file arrived incomplete")
                self.storage.upload(local, name)
            elif operation == "delete":
                if not path.lower().endswith((".3mf", ".gcode", ".mp4", ".avi", ".jpg")):
                    raise ValueError("Only print files and recordings can be deleted")
                self.storage.delete(path)
            else:
                self.storage.download(path, local)
                self._push(message["ticket"], local)
        return None

    def _request(self, ticket: str, **kwargs) -> urllib.request.Request:
        if not ticket or not all(c.isalnum() or c in "-_" for c in ticket):
            raise ValueError("Bad transfer ticket")
        headers = {"Authorization": f"Bearer {self.settings['token']}", **kwargs.pop("headers", {})}
        return urllib.request.Request(f"{self.server}/api/gateway/v1/files/{ticket}",
                                      headers=headers, **kwargs)

    def _fetch(self, ticket: str, destination: Path) -> None:
        with urllib.request.urlopen(self._request(ticket), context=self._context, timeout=120) as response, \
                destination.open("wb") as handle:
            while chunk := response.read(1 << 16):
                handle.write(chunk)

    def _push(self, ticket: str, source: Path) -> None:
        with source.open("rb") as handle:
            request = self._request(ticket, data=handle, method="PUT",
                                    headers={"Content-Length": str(os.path.getsize(source))})
            urllib.request.urlopen(request, context=self._context, timeout=300).close()

    # -- server connection -------------------------------------------------------
    async def _session(self) -> None:
        url = "ws" + self.server[4:] + "/api/gateway/v1/connect"
        headers = {"Authorization": f"Bearer {self.settings['token']}"}
        async with connect(url, additional_headers=headers, ssl=self._context,
                           max_size=256 * 1024, open_timeout=15) as socket:
            outbox: asyncio.Queue = asyncio.Queue()  # nothing from before this connection is replayed
            self._outbox = outbox
            await self._send(socket, self._hello())
            log.info("Connected to A1 Studio")

            async def pump() -> None:
                while True:
                    await self._send(socket, await outbox.get())

            async def beat() -> None:
                while True:
                    await asyncio.sleep(HEARTBEAT_SECONDS)
                    await self._send(socket, self._hello("heartbeat"))

            helpers = [asyncio.create_task(pump()), asyncio.create_task(beat())]
            try:
                async for raw in socket:
                    message = json.loads(raw)
                    if isinstance(message, dict):
                        await self.handle(socket, message)
            finally:
                for task in helpers:
                    task.cancel()
                await asyncio.gather(*helpers, return_exceptions=True)
                self._outbox = None
                self._camera_until = 0

    async def run(self) -> None:
        self._loop = asyncio.get_running_loop()
        self.link.start(self._on_report, self._on_status)
        delay = 1.0
        try:
            while not self.stopping.is_set():
                started = time.monotonic()
                try:
                    session = asyncio.create_task(self._session())
                    stop = asyncio.create_task(self.stopping.wait())
                    await asyncio.wait({session, stop}, return_when=asyncio.FIRST_COMPLETED)
                    stop.cancel()
                    if not session.done():
                        session.cancel()
                        await asyncio.gather(session, return_exceptions=True)
                        break
                    session.result()
                except websockets.ConnectionClosed as exc:
                    if exc.rcvd and exc.rcvd.code == 4401:
                        log.error("A1 Studio revoked this gateway. Pair it again.")
                        delay = 300
                    else:
                        log.warning("Connection to A1 Studio closed")
                except (OSError, asyncio.TimeoutError, websockets.WebSocketException, ValueError) as exc:
                    log.warning("Cannot reach A1 Studio: %s", exc)
                if time.monotonic() - started > 60:
                    delay = 1.0
                with contextlib.suppress(asyncio.TimeoutError):
                    await asyncio.wait_for(self.stopping.wait(), delay * random.uniform(0.8, 1.2))
                delay = min(delay * 2, 60) if delay < 300 else delay
        finally:
            self.link.stop()
            self.camera.close()
            self._camera_until = 0
            leftovers = [t for t in (self._camera_task, *self._tasks) if t]
            for task in leftovers:
                task.cancel()
            await asyncio.gather(*leftovers, return_exceptions=True)
            logging.getLogger().removeHandler(self.logs)
