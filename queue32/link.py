"""A very small MQTT client for the printer's local broker (TLS, QoS 0)."""
import json
import socket
import ssl
import struct
import time

KEEPALIVE = 30
MAX_MESSAGE = 48 * 1024  # larger reports are skipped so a small board cannot run out of memory


def context(ca_pem, serial):
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    if hasattr(ctx, "check_hostname"):   # CPython: the name is checked after the handshake
        ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_REQUIRED
    ctx.load_verify_locations(cadata=ca_pem)
    if hasattr(ctx, "verify_flags"):     # Bambu's CA lacks a field newer Pythons demand
        ctx.verify_flags &= ~ssl.VERIFY_X509_STRICT
    return ctx


def _text(value):
    raw = value.encode()
    return struct.pack(">H", len(raw)) + raw


def _packet(kind, body):
    length, out = len(body), bytearray([kind])
    while True:
        byte, length = length % 128, length // 128
        out.append(byte | (128 if length else 0))
        if not length:
            return bytes(out) + body


class Link:
    def __init__(self, host, serial, code, ca_pem, port=8883, on_report=None):
        self.host, self.port, self.serial, self.code = host, port, serial, code
        self.ca_pem, self.on_report = ca_pem, on_report
        self.sock = None
        self.buffer = bytearray()
        self.skip = 0
        self.last_in = self.last_out = 0

    def connect(self):
        raw = socket.socket()
        raw.settimeout(10)
        raw.connect(socket.getaddrinfo(self.host, self.port)[0][-1])
        # On MicroPython server_hostname makes the TLS library check the certificate's name.
        sock = context(self.ca_pem, self.serial).wrap_socket(raw, server_hostname=self.serial)
        if hasattr(sock, "getpeercert") and hasattr(sock, "cipher"):
            names = [v for rdn in sock.getpeercert().get("subject", ()) for k, v in rdn if k == "commonName"]
            if not names or names[0].upper() != self.serial.upper():
                sock.close()
                raise OSError("The certificate belongs to a different printer")
        self.sock, self.buffer, self.skip = sock, bytearray(), 0
        client = "queue32-%d" % (int(time.time()) % 100000)
        body = _text("MQTT") + bytes([4, 0xC2]) + struct.pack(">H", KEEPALIVE) \
            + _text(client) + _text("bblp") + _text(self.code)
        sock.write(_packet(0x10, body))
        reply = sock.read(4)
        if not reply or len(reply) < 4 or reply[0] != 0x20 or reply[3] != 0:
            self.close()
            raise OSError("The printer refused the connection (check the access code)")
        sock.write(_packet(0x82, struct.pack(">H", 1) + _text("device/%s/report" % self.serial) + b"\x00"))
        sock.setblocking(False)
        self.last_in = self.last_out = time.time()

    def close(self):
        if self.sock:
            try:
                self.sock.close()
            except OSError:
                pass
        self.sock = None

    def _send(self, data):
        self.sock.setblocking(True)
        try:
            self.sock.write(data)
        finally:
            self.sock.setblocking(False)
        self.last_out = time.time()

    def publish(self, payload):
        if not self.sock:
            return False
        try:
            self._send(_packet(0x30, _text("device/%s/request" % self.serial) + json.dumps(payload).encode()))
            return True
        except OSError:
            self.close()
            return False

    def _read(self):
        """Whatever has arrived, without waiting. Raises OSError when the link is gone."""
        try:
            data = self.sock.read(1024)
        except OSError as exc:
            if type(exc).__name__ == "SSLWantReadError" or exc.args[0] == 11:
                return b""
            raise
        if data is None:
            return b""
        if not data:
            raise OSError("The printer closed the connection")
        return data

    def poll(self):
        """Handle what has arrived and keep the connection alive."""
        if not self.sock:
            raise OSError("Not connected")
        for _ in range(64):
            data = self._read()
            if not data:
                break
            self.last_in = time.time()
            if self.skip:
                used = min(self.skip, len(data))
                self.skip -= used
                data = data[used:]
            self.buffer.extend(data)
            self._packets()
        now = time.time()
        if now - self.last_in > KEEPALIVE * 2:
            raise OSError("The printer stopped answering")
        if now - self.last_out > KEEPALIVE // 2:
            self._send(b"\xc0\x00")

    def _packets(self):
        while len(self.buffer) >= 2:
            length, shift, start = 0, 0, 1
            while True:
                if start >= len(self.buffer):
                    return
                byte = self.buffer[start]
                length |= (byte & 0x7F) << shift
                shift += 7
                start += 1
                if not byte & 0x80:
                    break
            if length > MAX_MESSAGE:
                self.skip = length - (len(self.buffer) - start)
                if self.skip < 0:
                    self.buffer = self.buffer[start + length:]
                    self.skip = 0
                    continue
                self.buffer = bytearray()
                return
            if len(self.buffer) < start + length:
                return
            kind, body = self.buffer[0] >> 4, bytes(self.buffer[start:start + length])
            self.buffer = self.buffer[start + length:]
            if kind == 3 and self.on_report:
                topic = struct.unpack(">H", body[:2])[0]
                try:
                    report = json.loads(body[2 + topic:])
                except ValueError:
                    continue
                if isinstance(report, dict):
                    self.on_report(report)
