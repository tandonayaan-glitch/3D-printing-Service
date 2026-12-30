"""Paired gateways: pairing codes, revocable tokens and last known details."""
from __future__ import annotations

import hashlib
import json
import secrets
import threading
import time

from ..db import Database
from ..security import RateLimiter

PAIRING_SECONDS = 600
_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
INFO_KEYS = ("hardware_type", "hardware_model", "os", "version", "name")


def _digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def clean_info(info: object) -> dict:
    """Keep only short strings from what a gateway says about itself."""
    info = info if isinstance(info, dict) else {}
    return {k: str(info.get(k, ""))[:100] for k in INFO_KEYS}


class GatewayRegistry:
    def __init__(self, db: Database):
        self.db = db
        self._codes: dict[str, float] = {}
        self._lock = threading.Lock()
        self.limiter = RateLimiter(free_attempts=5, base_delay=60)

    def new_code(self) -> str:
        code = "".join(secrets.choice(_ALPHABET) for _ in range(10))
        with self._lock:
            self._codes = {c: t for c, t in self._codes.items() if t > time.time()}
            self._codes[code] = time.time() + PAIRING_SECONDS
        return code

    def pair(self, code: str, info: dict) -> tuple[str, str]:
        """Exchange a one-time code for a long-lived token."""
        code = code.strip().upper().replace("-", "")
        with self._lock:
            expires = self._codes.pop(code, 0)
        if expires < time.time():
            raise PermissionError("Pairing code is wrong or has expired")
        info = clean_info(info)
        gateway_id, token = "gw-" + secrets.token_hex(6), secrets.token_urlsafe(32)
        self.db.insert(
            "gateways", id=gateway_id, name=info["name"] or info["hardware_model"] or "Gateway",
            token_hash=_digest(token), created_at=time.time(), info=json.dumps(info),
        )
        return gateway_id, token

    def authenticate(self, token: str) -> dict | None:
        return self.db.one("SELECT * FROM gateways WHERE token_hash=?", (_digest(token),)) if token else None

    def get(self, gateway_id: str) -> dict:
        row = self.db.one("SELECT * FROM gateways WHERE id=?", (gateway_id,))
        if not row:
            raise KeyError("Gateway not found")
        row.pop("token_hash")
        row["info"] = json.loads(row["info"])
        return row

    def all(self) -> list[dict]:
        return [self.get(r["id"]) for r in self.db.all("SELECT id FROM gateways ORDER BY created_at")]

    def seen(self, gateway_id: str, info: dict | None = None, address: str | None = None) -> None:
        values: dict = {"last_seen": time.time()}
        if info is not None:
            values["info"] = json.dumps(clean_info(info))
        if address:
            values["address"] = address
        sets = ",".join(f"{k}=?" for k in values)
        self.db.execute(f"UPDATE gateways SET {sets} WHERE id=?", (*values.values(), gateway_id))

    def rename(self, gateway_id: str, name: str) -> None:
        self.get(gateway_id)
        name = name.strip()
        if not 1 <= len(name) <= 60:
            raise ValueError("Names are 1-60 characters")
        self.db.execute("UPDATE gateways SET name=? WHERE id=?", (name, gateway_id))

    def remove(self, gateway_id: str) -> None:
        self.get(gateway_id)
        self.db.execute("DELETE FROM gateways WHERE id=?", (gateway_id,))
