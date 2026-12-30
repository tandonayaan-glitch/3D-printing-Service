"""Gateway settings, stored in one owner-only JSON file."""
from __future__ import annotations

import ipaddress
import json
import os
import socket
from pathlib import Path
from urllib.parse import urlsplit


def home() -> Path:
    return Path(os.environ.get("A1GW_HOME", Path.home() / ".a1studio-gateway"))


def load() -> dict:
    try:
        return json.loads((home() / "config.json").read_text())
    except FileNotFoundError:
        return {}


def save(config: dict) -> None:
    directory = home()
    directory.mkdir(parents=True, exist_ok=True)
    os.chmod(directory, 0o700)
    temp = directory / "config.json.new"
    descriptor = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(descriptor, "w") as handle:
        json.dump(config, handle, indent=2)
    os.replace(temp, directory / "config.json")


def is_local_address(host: str) -> bool:
    try:
        addresses = {str(info[4][0]).split("%")[0] for info in socket.getaddrinfo(host, None)}
    except OSError:
        return False
    return all((a := ipaddress.ip_address(text)).is_private or a.is_link_local for text in addresses)


def check_server_url(url: str) -> str:
    """HTTPS is required unless A1 Studio is on the local network."""
    url = url.strip().rstrip("/")
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise ValueError("The server address must look like http://192.168.1.10:8000 or https://...")
    if parts.scheme == "http" and not is_local_address(parts.hostname):
        raise ValueError("Plain http is only allowed to a local address; use https")
    return url


def check_printer_host(host: str) -> str:
    host = host.strip()
    if not is_local_address(host):
        raise ValueError(f"{host!r} is not a local network address")
    return host
