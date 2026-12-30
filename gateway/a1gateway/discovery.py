"""Find Bambu printers from the SSDP-style announcements they broadcast.

The port and header names come from community implementations and have not been
verified on a real A1 by this project; manual IP entry always works.
"""
from __future__ import annotations

import socket
import time

PORT = 2021


def parse(packet: bytes, sender: str) -> dict | None:
    headers = {}
    for line in packet.decode("utf-8", "replace").splitlines()[1:]:
        key, separator, value = line.partition(":")
        if separator:
            headers[key.strip().lower()] = value.strip()
    if "bambulab" not in headers.get("nt", "").lower():
        return None
    return {"ip": headers.get("location") or sender, "serial": headers.get("usn", ""),
            "model": headers.get("devmodel.bambu.com", ""), "name": headers.get("devname.bambu.com", "")}


def discover(seconds: float = 8.0, port: int = PORT) -> list[dict]:
    found: dict[str, dict] = {}
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind(("", port))
        end = time.monotonic() + seconds
        while (left := end - time.monotonic()) > 0:
            sock.settimeout(left)
            try:
                packet, (sender, _) = sock.recvfrom(4096)
            except TimeoutError:
                break
            if printer := parse(packet, sender):
                found[printer["serial"] or printer["ip"]] = printer
    return list(found.values())
