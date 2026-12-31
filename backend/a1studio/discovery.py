"""Find Bambu printers on the local network.

A printer in LAN mode broadcasts an SSDP NOTIFY to UDP port 2021 every few
seconds with its serial number (USN) and address (Location). This only listens;
it sends nothing. Format as read by the Home Assistant Bambu integration; not
yet tried with a real A1.
"""
from __future__ import annotations

import ipaddress
import socket
import time

PORT = 2021
PRINTER_TYPE = "urn:bambulab-com:device:3dprinter:1"
MODELS = {"N2S": "A1", "N1": "A1 mini"}


def parse(packet: bytes) -> dict | None:
    lines = packet[:2048].decode("utf-8", errors="replace").split("\r\n")
    if not lines[0].startswith("NOTIFY "):
        return None
    headers = {}
    for line in lines[1:]:
        name, separator, value = line.partition(":")
        if separator:
            headers[name.strip().lower()] = value.strip()
    serial, host = headers.get("usn", ""), headers.get("location", "")
    if headers.get("nt") != PRINTER_TYPE or not (serial.isalnum() and 8 <= len(serial) <= 32):
        return None
    try:
        address = ipaddress.IPv4Address(host)
    except ValueError:
        return None
    if not address.is_private:  # never point the app at a public address
        return None
    model = headers.get("devmodel.bambu.com", "")[:16]
    name = "".join(c for c in headers.get("devname.bambu.com", "")[:64] if c.isprintable())
    return {"serial": serial, "host": host, "name": name, "model": MODELS.get(model, model)}


def discover(seconds: float = 8.0, port: int = PORT) -> list[dict]:
    found: dict[str, dict] = {}
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        # Bambu Studio listens on the same port.
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        if hasattr(socket, "SO_REUSEPORT"):
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEPORT, 1)
        sock.bind(("", port))
        deadline = time.monotonic() + seconds
        while (left := deadline - time.monotonic()) > 0 and len(found) < 20:
            sock.settimeout(left)
            try:
                packet = sock.recv(2048)
            except TimeoutError:
                break
            except OSError:
                continue
            printer = parse(packet)
            if printer:
                found[printer["serial"]] = printer
    return list(found.values())
