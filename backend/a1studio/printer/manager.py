"""Owns the printer connection: telemetry, command dispatch and acknowledgement."""
from __future__ import annotations

import collections
import itertools
import json
import logging
import random
import threading
import time
from dataclasses import asdict, dataclass
from typing import Any, Callable

from . import commands, protocol
from .state import PrinterState

log = logging.getLogger(__name__)

PUSHALL_INTERVAL = 300  # Bambu advises against requesting full reports more often.


@dataclass
class CommandResult:
    status: str          # acked | rejected | unconfirmed | not_sent
    detail: str | None = None

    @property
    def ok(self) -> bool:
        return self.status in ("acked", "unconfirmed")

    def as_dict(self) -> dict:
        return asdict(self)


class PrinterManager:
    def __init__(self) -> None:
        self.state = PrinterState()
        self.link: Any = None
        self.storage: Any = None
        self.camera: Any = None
        self.simulated = False
        self.configured = False
        self.connected = False
        self.last_error: str | None = None
        self.connected_since: float | None = None
        self.messages: collections.deque = collections.deque(maxlen=400)
        self.connection_log: collections.deque = collections.deque(maxlen=200)
        self._listeners: list[Callable[[str, object], None]] = []
        self._lock = threading.RLock()
        self._pending: dict[str, tuple[str, threading.Event, dict]] = {}
        self._sequence = itertools.count(random.randint(30000, 60000))
        self._last_pushall = 0.0

    def subscribe(self, listener: Callable[[str, object], None]) -> None:
        self._listeners.append(listener)

    def _emit(self, kind: str, data: object = None) -> None:
        for listener in list(self._listeners):
            try:
                listener(kind, data)
            except Exception:  # a faulty listener must not stop telemetry
                log.exception("Listener failed")

    @property
    def is_simulated(self) -> bool:
        return bool(getattr(self.link, "simulated", self.simulated))

    def attach(self, link, storage, camera, *, simulated: bool) -> None:
        self.detach()
        with self._lock:
            self.link, self.storage, self.camera = link, storage, camera
            self.simulated, self.configured = simulated, True
        self._log("Connecting" + (" to simulator" if simulated else ""))
        link.start(self._on_message, self._on_status)

    def detach(self) -> None:
        with self._lock:
            link, camera = self.link, self.camera
            self.link = self.storage = self.camera = None
            self.configured = self.connected = self.simulated = False
            self.connected_since = self.last_error = None
            self.state.reset()
            self.messages.clear()
        if camera:
            camera.close()
        if link:
            link.stop()
        self._emit("state")

    def _log(self, message: str) -> None:
        self.connection_log.append({"ts": time.time(), "message": message})

    def _on_status(self, connected: bool, error: str | None) -> None:
        changed = connected != self.connected
        if error != self.last_error or changed:
            self._log("Connected" if connected else (error or "Disconnected"))
        self.connected, self.last_error = connected, error
        if changed and not connected:
            # Old readings must never drive an interlock after a reconnect.
            modules = self.state.modules
            self.state.reset()
            self.state.modules = modules
        if changed:
            self.connected_since = time.time() if connected else None
            if connected:
                self._last_pushall = 0.0
                self.publish(commands.get_version())
                self.request_full_report()
            self._emit("connection", connected)
        self._emit("state")

    def _on_message(self, message: dict) -> None:
        self.messages.append({"ts": time.time(), "dir": "in", "payload": message})
        self._resolve(message)
        if self.state.apply(message):
            self._emit("state")
        self._emit("message", message)

    def _resolve(self, message: dict) -> None:
        for body in message.values():
            if not isinstance(body, dict):
                continue
            entry = self._pending.get(str(body.get("sequence_id")))
            if entry and entry[0] == body.get("command") and "result" in body:
                entry[2].update(body)
                entry[1].set()

    def request_full_report(self) -> bool:
        if time.monotonic() - self._last_pushall < 10:
            return False
        self._last_pushall = time.monotonic()
        return self.publish(commands.push_all())

    def tick(self) -> None:
        """Called periodically to keep partial telemetry complete."""
        if self.connected and time.monotonic() - self._last_pushall > PUSHALL_INTERVAL:
            self.request_full_report()

    def capabilities(self) -> dict:
        """A direct link can do everything; a gateway reports what it can."""
        provider = getattr(self.link, "capabilities", None)
        return provider() if provider else protocol.all_available()

    def unavailable(self, name: str) -> str | None:
        state = self.capabilities().get(name) or {}
        if state.get("available"):
            return None
        return state.get("reason") or f"This connection cannot do: {protocol.CAPABILITIES[name]}"

    def publish(self, payload: dict) -> bool:
        link = self.link
        if link is None or protocol.refusal(payload, self.capabilities()):
            return False
        body = next(iter(payload.values()))
        body["sequence_id"] = str(next(self._sequence))
        self.messages.append({"ts": time.time(), "dir": "out", "payload": json.loads(json.dumps(payload))})
        return link.publish(payload)

    def send(self, payload: dict, timeout: float = 5.0) -> CommandResult:
        """Publish and wait for the printer's response.

        "acked" means the printer accepted the command, not that any physical
        motion has finished.
        """
        if not self.connected or self.link is None:
            return CommandResult("not_sent", "Printer is not connected")
        refused = protocol.refusal(payload, self.capabilities())
        if refused:
            return CommandResult("not_sent", refused)
        body = next(iter(payload.values()))
        body["sequence_id"] = sequence = str(next(self._sequence))
        event, response = threading.Event(), dict[str, Any]()
        self._pending[sequence] = (body["command"], event, response)
        try:
            self.messages.append({"ts": time.time(), "dir": "out", "payload": json.loads(json.dumps(payload))})
            if not self.link.publish(payload):
                return CommandResult("not_sent", "Could not publish to the printer")
            if not event.wait(timeout):
                return CommandResult("unconfirmed", "No response from the printer yet")
        finally:
            self._pending.pop(sequence, None)
        if str(response.get("result", "")).lower() == "success":
            return CommandResult("acked")
        reason = str(response.get("reason") or "Printer rejected the command")
        if "verify" in reason.lower() or response.get("err_code") in (84024, 84033):
            reason += " - enable LAN Only Mode and Developer Mode on the printer"
        return CommandResult("rejected", reason)

    def status(self) -> dict:
        snapshot = self.state.snapshot()
        if not self.connected:
            # Never present old readings as live values.
            snapshot = {**PrinterState().snapshot(), "firmware": snapshot["firmware"]}
        return {
            "configured": self.configured,
            "connected": self.connected,
            "simulated": bool(getattr(self.link, "simulated", self.simulated)),
            "via": getattr(self.link, "via", {"type": "direct", "name": "Direct LAN"}),
            "capabilities": self.capabilities(),
            "error": self.last_error,
            "connected_since": self.connected_since,
            "telemetry": snapshot,
        }
