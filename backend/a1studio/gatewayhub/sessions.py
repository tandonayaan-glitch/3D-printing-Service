"""Live gateway connections and the adapters that make one look like a printer.

The adapters implement the same interface as the direct MQTT, FTPS and camera
classes, so nothing above PrinterManager knows a gateway is involved. Nothing is
ever queued or retried: if the gateway is away, the request fails.
"""
from __future__ import annotations

import asyncio
import logging
import secrets
import threading
import time
from pathlib import Path

from ..printer import protocol
from ..printer.camera import MAX_FRAME, FrameSource
from ..printer.ftps import StorageError

log = logging.getLogger(__name__)

STALE_SECONDS = 45
TRANSFER_TIMEOUT = 900


class GatewaySession:
    """One authenticated websocket from a gateway."""

    def __init__(self, gateway_id: str, socket, loop: asyncio.AbstractEventLoop, address: str):
        self.gateway_id, self.socket, self.loop, self.address = gateway_id, socket, loop, address
        self.info: dict = {}
        self.capabilities: dict = {}
        self.printer: dict = {"connected": False, "error": "Waiting for the gateway", "serial": None}
        self.simulated = False
        self.uptime = 0.0
        self.heartbeat = time.time()
        self.frames: "GatewayCamera | None" = None
        self._pending: dict[str, tuple[threading.Event, dict]] = {}
        self.closed = False

    def send(self, message: dict) -> bool:
        """Thread-safe, non-blocking."""
        if self.closed or self.loop.is_closed():
            return False
        asyncio.run_coroutine_threadsafe(self._send(message), self.loop)
        return True

    async def _send(self, message: dict) -> None:
        try:
            await self.socket.send_json(message)
        except Exception:  # the receive loop notices and cleans up
            self.closed = True

    def request(self, message: dict, timeout: float) -> dict:
        """Send and block for the matching result. Never call from the event loop."""
        request_id = secrets.token_hex(8)
        event, result = threading.Event(), dict[str, object]()
        self._pending[request_id] = (event, result)
        try:
            if not self.send({**message, "id": request_id}):
                raise StorageError("The gateway is not connected")
            if not event.wait(timeout):
                raise StorageError("The gateway did not answer in time")
        finally:
            self._pending.pop(request_id, None)
        if not result.get("ok"):
            raise StorageError(str(result.get("error") or "The gateway reported a failure")[:300])
        return result

    def resolve(self, message: dict) -> None:
        entry = self._pending.get(str(message.get("id")))
        if entry:
            entry[1].update(message)
            entry[0].set()

    def close(self) -> None:
        self.closed = True
        for event, result in list(self._pending.values()):
            result.update(ok=False, error="The gateway disconnected")
            event.set()


class SessionHub:
    def __init__(self) -> None:
        self.sessions: dict[str, GatewaySession] = {}
        self.links: dict[str, "GatewayLink"] = {}
        self.tickets: dict[str, dict] = {}

    def add(self, session: GatewaySession) -> GatewaySession | None:
        previous = self.sessions.get(session.gateway_id)
        if previous:
            previous.close()
            del self.sessions[session.gateway_id]
            link = self.links.get(session.gateway_id)
            if link:
                # Drop cached telemetry: the old socket may have missed changes.
                link.gateway_gone()
        self.sessions[session.gateway_id] = session
        return previous

    def remove(self, session: GatewaySession) -> None:
        session.close()
        if self.sessions.get(session.gateway_id) is session:
            del self.sessions[session.gateway_id]
            link = self.links.get(session.gateway_id)
            if link:
                link.gateway_gone()

    def online(self, gateway_id: str) -> GatewaySession | None:
        session = self.sessions.get(gateway_id)
        if session and not session.closed and time.time() - session.heartbeat < STALE_SECONDS:
            return session
        return None

    # -- file tickets: single-purpose, short-lived transfer permissions ------
    def ticket(self, gateway_id: str, path: Path, mode: str) -> str:
        ticket = secrets.token_urlsafe(24)
        self.tickets[ticket] = {"gateway": gateway_id, "path": path, "mode": mode,
                                "expires": time.time() + TRANSFER_TIMEOUT}
        return ticket

    def redeem(self, ticket: str, gateway_id: str, mode: str) -> Path | None:
        entry = self.tickets.get(ticket)
        if (not entry or entry["gateway"] != gateway_id or entry["mode"] != mode
                or entry["expires"] < time.time()):
            return None
        return entry["path"]


class GatewayLink:
    def __init__(self, hub: SessionHub, gateway_id: str, name: str):
        self.hub, self.gateway_id, self.name = hub, gateway_id, name
        self._on_message = lambda _: None
        self._on_status = lambda *_: None

    @property
    def session(self) -> GatewaySession | None:
        return self.hub.online(self.gateway_id)

    @property
    def via(self) -> dict:
        session = self.session
        return {
            "type": "gateway", "gateway_id": self.gateway_id, "name": self.name,
            "online": bool(session),
            "hardware": session.info.get("hardware_type") if session else None,
        }

    @property
    def simulated(self) -> bool:
        session = self.hub.sessions.get(self.gateway_id)
        return bool(session and session.simulated)

    def capabilities(self) -> dict:
        session = self.session
        reported = session.capabilities if session else {}
        result = {}
        for name, label in protocol.CAPABILITIES.items():
            state = reported.get(name)
            if not session:
                result[name] = {"available": False, "reason": f"Gateway {self.name} is offline"}
            elif not state:
                result[name] = {"available": False, "reason": f"{self.name} does not support: {label}"}
            else:
                reason = None if state.get("available") else str(
                    state.get("reason") or f"{self.name} does not support: {label}")[:200]
                result[name] = {"available": bool(state.get("available")), "reason": reason}
        return result

    def start(self, on_message, on_status) -> None:
        self._on_message, self._on_status = on_message, on_status
        self.hub.links[self.gateway_id] = self
        self.refresh()

    def stop(self) -> None:
        self._on_message = lambda _: None
        self._on_status = lambda *_: None
        if self.hub.links.get(self.gateway_id) is self:
            del self.hub.links[self.gateway_id]
        if self.session:
            self.session.send({"type": "camera", "on": False})

    def refresh(self) -> None:
        session = self.session
        if session:
            self._on_status(bool(session.printer.get("connected")), session.printer.get("error"))
            if session.printer.get("connected"):
                session.send({"type": "refresh"})
        else:
            self._on_status(False, f"Gateway {self.name} is offline")

    def printer_status(self, connected: bool, error: str | None) -> None:
        self._on_status(connected, error)

    def report(self, payload: dict) -> None:
        self._on_message(payload)

    def gateway_gone(self) -> None:
        self._on_status(False, f"Gateway {self.name} disconnected")

    def publish(self, payload: dict) -> bool:
        session = self.session
        if not session:
            return False
        return session.send({"type": "publish", "id": secrets.token_hex(8), "payload": payload})

    def rejected(self, payload: dict, error: str) -> None:
        """Turn a gateway refusal into a printer-style failure reply."""
        section, body = next(iter(payload.items()))
        self._on_message({section: {**body, "result": "fail", "reason": f"Gateway: {error}"}})


class GatewayStorage:
    def __init__(self, hub: SessionHub, link: GatewayLink, work_dir: Path):
        self.hub, self.link, self.work_dir = hub, link, work_dir

    def _session(self, capability: str) -> GatewaySession:
        state = self.link.capabilities()[capability]
        session = self.link.session
        if not state["available"] or session is None:
            raise StorageError(state["reason"] or "The gateway disconnected")
        return session

    def upload(self, local: Path, name: str, progress=None) -> None:
        session = self._session("file_upload")
        ticket = self.hub.ticket(self.link.gateway_id, local, "read")
        size = local.stat().st_size
        try:
            if progress:
                progress(0, size)
            session.request({"type": "storage", "op": "upload", "name": name, "ticket": ticket,
                             "size": size}, TRANSFER_TIMEOUT)
            if progress:
                progress(size, size)
        finally:
            self.hub.tickets.pop(ticket, None)

    def list(self, path: str = "/") -> list[dict]:
        reply = self._session("file_storage").request(
            {"type": "storage", "op": "list", "path": path}, 40)
        return [e for e in reply.get("data", []) if isinstance(e, dict) and "name" in e]

    def delete(self, path: str) -> None:
        self._session("file_storage").request({"type": "storage", "op": "delete", "path": path}, 40)

    def download(self, path: str, destination: Path, max_bytes: int = 1 << 30) -> None:
        session = self._session("file_storage")
        ticket = self.hub.ticket(self.link.gateway_id, destination, "write")
        try:
            session.request({"type": "storage", "op": "download", "path": path, "ticket": ticket},
                            TRANSFER_TIMEOUT)
        finally:
            self.hub.tickets.pop(ticket, None)


class GatewayCamera(FrameSource):
    def __init__(self, link: GatewayLink):
        super().__init__()
        self.link = link

    def feed(self, frame: bytes) -> None:
        if len(frame) <= MAX_FRAME and frame.startswith(b"\xff\xd8"):
            self._publish(frame)

    def _run(self) -> None:
        while self._wanted():
            session = self.link.session
            if not session or not self.link.capabilities()["camera"]["available"]:
                self.error = self.link.capabilities()["camera"]["reason"]
            else:
                session.frames = self
                session.send({"type": "camera", "on": True})
            self._closed.wait(5.0)
        if self.link.session:
            self.link.session.send({"type": "camera", "on": False})
