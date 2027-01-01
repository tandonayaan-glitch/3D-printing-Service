"""Password hashing, sessions, login rate limiting and secret storage."""
from __future__ import annotations

import hashlib
import os
import secrets
import threading
import time
from pathlib import Path

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from cryptography.fernet import Fernet, InvalidToken

from .db import Database

_hasher = PasswordHasher()
_DUMMY_HASH = _hasher.hash("timing-equalisation-only")

MIN_PASSWORD_LENGTH = 10
KEPT_ATTEMPTS = 5000


class SecretBox:
    """Encrypts secrets at rest with a key file kept outside the database (mode 0600).

    This protects a copied or leaked database file. It cannot protect against
    someone who can read the whole data directory.
    """

    def __init__(self, data_dir: Path):
        path = data_dir / "secret.key"
        if not path.exists():
            fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, "wb") as handle:
                handle.write(Fernet.generate_key())
        self._fernet = Fernet(path.read_bytes())

    def encrypt(self, value: str) -> str:
        return self._fernet.encrypt(value.encode()).decode()

    def decrypt(self, token: str) -> str | None:
        try:
            return self._fernet.decrypt(token.encode()).decode()
        except InvalidToken:
            return None


class RateLimiter:
    """Exponential lockout per key after a few failed attempts."""

    def __init__(self, free_attempts: int = 5, base_delay: float = 30.0, max_delay: float = 900.0):
        self.free_attempts = free_attempts
        self.base_delay = base_delay
        self.max_delay = max_delay
        self._failures: dict[str, tuple[int, float]] = {}
        self._lock = threading.Lock()

    def retry_after(self, key: str) -> float:
        with self._lock:
            count, last = self._failures.get(key, (0, 0.0))
        if count < self.free_attempts:
            return 0.0
        delay = min(self.base_delay * 2 ** (count - self.free_attempts), self.max_delay)
        return max(0.0, last + delay - time.monotonic())

    def fail(self, key: str) -> None:
        with self._lock:
            count, _ = self._failures.get(key, (0, 0.0))
            self._failures[key] = (count + 1, time.monotonic())

    def reset(self, key: str) -> None:
        with self._lock:
            self._failures.pop(key, None)


def _digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class AuthService:
    def __init__(self, db: Database, session_hours: float, idle_minutes: float):
        self.db = db
        self.session_seconds = session_hours * 3600
        self.idle_seconds = idle_minutes * 60
        self.limiter = RateLimiter()
        # All addresses together: stops guessing spread over many addresses.
        self.total_limiter = RateLimiter(free_attempts=20)

    def retry_after(self, client: str) -> float:
        return max(self.limiter.retry_after(client), self.total_limiter.retry_after("all"))

    def failed(self, client: str) -> None:
        self.limiter.fail(client)
        self.total_limiter.fail("all")

    def succeeded(self, client: str) -> None:
        self.limiter.reset(client)
        self.total_limiter.reset("all")

    def record(self, ip: str, account: str, method: str, success: bool, agent: str) -> None:
        """Log one sign-in attempt. Passwords are never passed in."""
        row_id = self.db.insert(
            "login_attempts", ts=time.time(), ip=ip[:64], account=account.strip()[:80],
            method=method, success=int(success), agent=agent[:200],
        )
        self.db.execute("DELETE FROM login_attempts WHERE id<=?", (row_id - KEPT_ATTEMPTS,))

    def attempts(self, recent: int = 100) -> dict:
        return {
            "devices": self.db.all(
                "SELECT ip, COUNT(*) AS attempts, SUM(1-success) AS failed, MAX(ts) AS last_seen, "
                "GROUP_CONCAT(DISTINCT NULLIF(account,'')) AS accounts FROM login_attempts "
                "GROUP BY ip ORDER BY last_seen DESC"),
            "recent": self.db.all(
                "SELECT ts, ip, account, method, success, agent FROM login_attempts "
                "ORDER BY id DESC LIMIT ?", (recent,)),
        }

    def is_configured(self) -> bool:
        return self.db.one("SELECT id FROM users") is not None

    @staticmethod
    def check_password_policy(password: str) -> None:
        if len(password) < MIN_PASSWORD_LENGTH:
            raise ValueError(f"Password must be at least {MIN_PASSWORD_LENGTH} characters")
        if len(password) > 256:
            raise ValueError("Password is too long")

    def create_admin(self, username: str, password: str) -> None:
        username = username.strip()
        if not 1 <= len(username) <= 64:
            raise ValueError("Username must be 1-64 characters")
        self.check_password_policy(password)
        with self.db.transaction():
            if self.is_configured():
                raise PermissionError("An administrator already exists")
            self.db.insert(
                "users", id=1, username=username,
                password_hash=_hasher.hash(password), created_at=time.time(),
            )

    def set_admin(self, username: str, password: str) -> None:
        """Create or replace the administrator. Only for someone at the server itself."""
        username = username.strip()
        if not 1 <= len(username) <= 64:
            raise ValueError("Username must be 1-64 characters")
        self.check_password_policy(password)
        with self.db.transaction():
            if self.is_configured():
                self.db.execute("UPDATE users SET username=?, password_hash=? WHERE id=1",
                                (username, _hasher.hash(password)))
                self.db.execute("DELETE FROM sessions")
            else:
                self.db.insert("users", id=1, username=username,
                               password_hash=_hasher.hash(password), created_at=time.time())

    def verify(self, username: str, password: str) -> bool:
        user = self.db.one("SELECT * FROM users WHERE id=1")
        stored = user["password_hash"] if user else _DUMMY_HASH
        try:
            _hasher.verify(stored, password)
        except (VerifyMismatchError, VerificationError, InvalidHashError):
            return False
        return user is not None and secrets.compare_digest(
            user["username"].encode(), username.strip().encode()
        )

    def create_session(self, account: str = "") -> tuple[str, str]:
        token, csrf, now = secrets.token_urlsafe(32), secrets.token_urlsafe(32), time.time()
        self.db.execute("DELETE FROM sessions WHERE expires_at < ?", (now,))
        self.db.execute(
            "INSERT INTO sessions(token_hash,csrf,created_at,last_seen,expires_at,account) VALUES(?,?,?,?,?,?)",
            (_digest(token), csrf, now, now, now + self.session_seconds, account),
        )
        return token, csrf

    def get_session(self, token: str | None, touch: bool = True) -> dict | None:
        if not token:
            return None
        key, now = _digest(token), time.time()
        row = self.db.one("SELECT * FROM sessions WHERE token_hash=?", (key,))
        if not row:
            return None
        if now > row["expires_at"] or now - row["last_seen"] > self.idle_seconds:
            self.db.execute("DELETE FROM sessions WHERE token_hash=?", (key,))
            return None
        if touch and now - row["last_seen"] > 30:
            self.db.execute("UPDATE sessions SET last_seen=? WHERE token_hash=?", (now, key))
        return row

    def sessions(self, token: str) -> list[dict]:
        """Who is signed in now, without anything that could be used to sign in."""
        rows = self.db.all(
            "SELECT token_hash, created_at, last_seen, account FROM sessions "
            "WHERE expires_at >= ? AND last_seen >= ? ORDER BY last_seen DESC",
            (time.time(), time.time() - self.idle_seconds))
        mine = _digest(token)
        return [{"created_at": r["created_at"], "last_seen": r["last_seen"],
                 "account": r["account"], "current": r["token_hash"] == mine} for r in rows]

    def end_other_sessions(self, token: str) -> None:
        self.db.execute("DELETE FROM sessions WHERE token_hash != ?", (_digest(token),))

    def end_session(self, token: str | None) -> None:
        if token:
            self.db.execute("DELETE FROM sessions WHERE token_hash=?", (_digest(token),))

    def change_password(self, current: str, new: str) -> None:
        user = self.db.one("SELECT username FROM users WHERE id=1")
        if not user or not self.verify(user["username"], current):
            raise PermissionError("Current password is incorrect")
        self.check_password_policy(new)
        self.db.execute("UPDATE users SET password_hash=? WHERE id=1", (_hasher.hash(new),))
        self.db.execute("DELETE FROM sessions")
