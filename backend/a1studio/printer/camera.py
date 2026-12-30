"""A1 camera: JPEG frames over TLS on port 6000.

The connection is opened only while somebody is watching and runs in its own
thread so it can never stall telemetry.
"""
from __future__ import annotations

import logging
import socket
import struct
import threading
import time

from .tls import check_serial, printer_context

log = logging.getLogger(__name__)

MAX_FRAME = 8 * 1024 * 1024


def auth_packet(access_code: str, user: str = "bblp") -> bytes:
    return struct.pack("<IIII32s32s", 0x40, 0x3000, 0, 0, user.encode(), access_code.encode())


def _read_exact(sock, length: int) -> bytes:
    buffer = bytearray()
    while len(buffer) < length:
        chunk = sock.recv(length - len(buffer))
        if not chunk:
            raise ConnectionError("Camera closed the connection (wrong access code or busy)")
        buffer += chunk
    return bytes(buffer)


def read_frame(sock) -> bytes:
    size = struct.unpack("<I", _read_exact(sock, 16)[:4])[0]
    if not 0 < size <= MAX_FRAME:
        raise ConnectionError(f"Implausible camera frame size {size}")
    frame = _read_exact(sock, size)
    if not frame.startswith(b"\xff\xd8") or not frame.endswith(b"\xff\xd9"):
        raise ConnectionError("Camera frame is not a JPEG")
    return frame


class FrameSource:
    """Shares the newest frame between any number of viewers."""

    IDLE_STOP_SECONDS = 15

    def __init__(self) -> None:
        self._condition = threading.Condition()
        self._frame: bytes | None = None
        self._counter = 0
        self._last_wanted = 0.0
        self._thread: threading.Thread | None = None
        self._closed = threading.Event()
        self.error: str | None = None

    def _wanted(self) -> bool:
        return not self._closed.is_set() and time.monotonic() - self._last_wanted < self.IDLE_STOP_SECONDS

    def _publish(self, frame: bytes) -> None:
        with self._condition:
            self._frame, self._counter, self.error = frame, self._counter + 1, None
            self._condition.notify_all()

    def _ensure_running(self) -> None:
        with self._condition:
            self._last_wanted = time.monotonic()
            if (self._thread is None or not self._thread.is_alive()) and not self._closed.is_set():
                self._frame = None
                self._thread = threading.Thread(target=self._run, daemon=True, name="a1-camera")
                self._thread.start()

    def next_frame(self, after: int = 0, timeout: float = 10.0) -> tuple[int, bytes | None]:
        self._ensure_running()
        with self._condition:
            self._condition.wait_for(lambda: self._counter > after and self._frame, timeout)
            if self._frame is None or self._counter <= after:
                return after, None
            return self._counter, self._frame

    def close(self) -> None:
        self._closed.set()

    def _run(self) -> None:
        raise NotImplementedError


class CameraClient(FrameSource):
    def __init__(self, host: str, serial: str, access_code: str, *, port: int = 6000,
                 verify_tls: bool = True):
        super().__init__()
        self.host, self.serial, self._code = host, serial, access_code
        self.port, self.verify_tls = port, verify_tls

    def _run(self) -> None:
        delay = 1.0
        while self._wanted():
            try:
                with socket.create_connection((self.host, self.port), timeout=10) as raw:
                    with printer_context(self.verify_tls).wrap_socket(
                        raw, server_hostname=self.serial
                    ) as sock:
                        check_serial(sock, self.serial)
                        sock.sendall(auth_packet(self._code))
                        while self._wanted():
                            self._publish(read_frame(sock))
                            delay = 1.0
            except (OSError, ValueError) as exc:
                self.error = str(exc)
                log.info("Camera: %s", exc)
                self._closed.wait(delay)
                delay = min(delay * 2, 20)
