"""A localhost stand-in for the printer's three TLS services, for transport tests."""
from __future__ import annotations

import datetime as dt
import json
import socket
import ssl
import struct
import threading
import time

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID

SERIAL = "03900A000000001"
CODE = "12345678"


def make_certs(directory):
    def key():
        return rsa.generate_private_key(public_exponent=65537, key_size=2048)

    def name(cn):
        return x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, cn)])

    now = dt.datetime.now(dt.timezone.utc)

    def build(subject, issuer, public, signer, ca):
        return (x509.CertificateBuilder().subject_name(name(subject)).issuer_name(name(issuer))
                .public_key(public).serial_number(x509.random_serial_number())
                .not_valid_before(now - dt.timedelta(days=1)).not_valid_after(now + dt.timedelta(days=30))
                .add_extension(x509.BasicConstraints(ca=ca, path_length=None), critical=True)
                .sign(signer, hashes.SHA256()))

    ca_key, leaf_key = key(), key()
    ca = build("Test CA", "Test CA", ca_key.public_key(), ca_key, True)
    leaf = build(SERIAL, "Test CA", leaf_key.public_key(), ca_key, False)
    pem = serialization.Encoding.PEM
    (directory / "ca.pem").write_bytes(ca.public_bytes(pem))
    (directory / "leaf.pem").write_bytes(leaf.public_bytes(pem))
    (directory / "leaf.key").write_bytes(leaf_key.private_bytes(
        pem, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(directory / "leaf.pem", directory / "leaf.key")
    return directory / "ca.pem", context


class Server:
    def __init__(self, context, handler):
        self.context, self.handler = context, handler
        self.sock = socket.create_server(("127.0.0.1", 0))
        self.port = self.sock.getsockname()[1]
        self.connections: list = []
        threading.Thread(target=self._accept, daemon=True).start()

    def _accept(self):
        while True:
            try:
                raw, _ = self.sock.accept()
            except OSError:
                return
            threading.Thread(target=self._serve, args=(raw,), daemon=True).start()

    def _serve(self, raw):
        try:
            with self.context.wrap_socket(raw, server_side=True) as conn:
                self.connections.append(conn)
                self.handler(conn)
        except (OSError, ssl.SSLError, EOFError):
            pass

    def drop_all(self):
        for conn in self.connections:
            try:
                conn.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
        self.connections.clear()

    def close(self):
        self.sock.close()
        self.drop_all()


def _exact(conn, n):
    data = b""
    while len(data) < n:
        chunk = conn.recv(n - len(data))
        if not chunk:
            raise EOFError
        data += chunk
    return data


def _packet(kind, body):
    length, encoded = len(body), bytearray()
    while True:
        byte, length = length % 128, length // 128
        encoded.append(byte | (0x80 if length else 0))
        if not length:
            break
    return bytes([kind]) + bytes(encoded) + body


class MqttBroker:
    """Just enough MQTT 3.1.1 for one client."""

    def __init__(self):
        self.requests: list[dict] = []

    def publish(self, conn, payload: dict):
        topic = f"device/{SERIAL}/report".encode()
        conn.sendall(_packet(0x30, struct.pack(">H", len(topic)) + topic + json.dumps(payload).encode()))

    def __call__(self, conn):
        while True:
            first = _exact(conn, 1)[0]
            length, shift = 0, 0
            while True:
                byte = _exact(conn, 1)[0]
                length |= (byte & 0x7F) << shift
                shift += 7
                if not byte & 0x80:
                    break
            body = _exact(conn, length)
            kind = first >> 4
            if kind == 1:  # CONNECT
                ok = body.endswith(struct.pack(">H", len(CODE)) + CODE.encode())
                conn.sendall(_packet(0x20, bytes([0, 0 if ok else 5])))
                if not ok:
                    time.sleep(0.2)
                    return
            elif kind == 8:  # SUBSCRIBE
                conn.sendall(_packet(0x90, body[:2] + b"\x00"))
            elif kind == 12:
                conn.sendall(_packet(0xD0, b""))
            elif kind == 3:
                size = struct.unpack(">H", body[:2])[0]
                message = json.loads(body[2 + size:])
                self.requests.append(message)
                section, content = next(iter(message.items()))
                if section == "pushing":
                    self.publish(conn, {"print": {"command": "push_status", "nozzle_temper": 31.5,
                                                  "gcode_state": "IDLE"}})
                elif section != "info":
                    self.publish(conn, {section: {**content, "result": "success"}})
            elif kind == 14:
                return


def camera_handler(conn):
    auth = _exact(conn, 80)
    if auth[48:56] != CODE.encode():
        return
    frame = b"\xff\xd8\xff\xe0fake-jpeg\xff\xd9"
    while True:
        conn.sendall(struct.pack("<IIII", len(frame), 0, 1, 0) + frame)
        time.sleep(0.05)
