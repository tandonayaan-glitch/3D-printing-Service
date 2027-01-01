"""SQLite access. One connection, serialized by a lock; WAL mode."""
from __future__ import annotations

import json
import sqlite3
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator

MIGRATIONS: list[str] = [
    """
    CREATE TABLE users (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        username TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        created_at REAL NOT NULL
    );
    CREATE TABLE sessions (
        token_hash TEXT PRIMARY KEY,
        csrf TEXT NOT NULL,
        created_at REAL NOT NULL,
        last_seen REAL NOT NULL,
        expires_at REAL NOT NULL
    );
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE folders (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
    CREATE TABLE files (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        stored_name TEXT NOT NULL,
        sha256 TEXT NOT NULL UNIQUE,
        md5 TEXT NOT NULL,
        size INTEGER NOT NULL,
        folder_id INTEGER REFERENCES folders(id) ON DELETE SET NULL,
        uploaded_at REAL NOT NULL,
        meta TEXT NOT NULL
    );
    CREATE TABLE queue (
        id INTEGER PRIMARY KEY,
        file_id INTEGER NOT NULL REFERENCES files(id),
        plate INTEGER NOT NULL,
        position INTEGER NOT NULL,
        priority INTEGER NOT NULL DEFAULT 0,
        copies INTEGER,               -- NULL means repeat forever
        completed INTEGER NOT NULL DEFAULT 0,
        failed INTEGER NOT NULL DEFAULT 0,
        state TEXT NOT NULL DEFAULT 'pending',  -- pending|active|held|done
        options TEXT NOT NULL DEFAULT '{}',
        created_at REAL NOT NULL
    );
    CREATE TABLE prints (
        id INTEGER PRIMARY KEY,
        file_id INTEGER REFERENCES files(id) ON DELETE SET NULL,
        plate INTEGER,
        queue_id INTEGER,
        name TEXT NOT NULL,
        state TEXT NOT NULL,          -- starting|printing|success|failed|cancelled|unknown
        source TEXT NOT NULL,         -- studio|external
        simulated INTEGER NOT NULL DEFAULT 0,
        started_at REAL NOT NULL,
        ended_at REAL,
        duration_s REAL,
        filament_g REAL,
        nozzle_id INTEGER,
        error TEXT
    );
    CREATE TABLE temps (
        ts REAL NOT NULL, nozzle REAL, nozzle_target REAL,
        bed REAL, bed_target REAL, fan INTEGER, simulated INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX temps_ts ON temps(ts);
    CREATE TABLE events (
        id INTEGER PRIMARY KEY, ts REAL NOT NULL, kind TEXT NOT NULL,
        level TEXT NOT NULL, message TEXT NOT NULL, data TEXT
    );
    CREATE INDEX events_ts ON events(ts);
    CREATE TABLE commands (
        id INTEGER PRIMARY KEY, ts REAL NOT NULL, action TEXT NOT NULL,
        payload TEXT NOT NULL, status TEXT NOT NULL, detail TEXT
    );
    CREATE TABLE nozzles (
        id INTEGER PRIMARY KEY, diameter REAL NOT NULL, material TEXT NOT NULL,
        label TEXT NOT NULL DEFAULT '', installed_at REAL, active INTEGER NOT NULL DEFAULT 0,
        print_seconds REAL NOT NULL DEFAULT 0, filament_g REAL NOT NULL DEFAULT 0,
        notes TEXT NOT NULL DEFAULT '', retired INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE spools (
        id INTEGER PRIMARY KEY, name TEXT NOT NULL, material TEXT NOT NULL,
        color TEXT NOT NULL DEFAULT '#888888', total_g REAL NOT NULL,
        used_g REAL NOT NULL DEFAULT 0, cost REAL, active INTEGER NOT NULL DEFAULT 0,
        notes TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE maintenance (
        id INTEGER PRIMARY KEY, task TEXT NOT NULL, interval_hours REAL,
        interval_days REAL, last_done_at REAL, last_done_hours REAL NOT NULL DEFAULT 0,
        notes TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE presets (
        id INTEGER PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, value REAL NOT NULL,
        UNIQUE(kind, name)
    );
    """,
    """
    CREATE TABLE gateways (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,
        created_at REAL NOT NULL, last_seen REAL, address TEXT, info TEXT NOT NULL
    );
    """,
    """
    CREATE TABLE recovery_sessions (
        print_id INTEGER PRIMARY KEY, state TEXT NOT NULL, printer_serial TEXT, gateway_id TEXT,
        file_sha256 TEXT, last TEXT NOT NULL DEFAULT '{}', gap INTEGER NOT NULL DEFAULT 0,
        interrupted_at REAL, interruption TEXT, attempts INTEGER NOT NULL DEFAULT 0,
        result TEXT, updated_at REAL NOT NULL, closed_at REAL
    );
    CREATE TABLE recovery_events (
        id INTEGER PRIMARY KEY, print_id INTEGER NOT NULL, ts REAL NOT NULL,
        state TEXT NOT NULL, message TEXT NOT NULL
    );
    """,
    """
    ALTER TABLE queue ADD COLUMN simulated INTEGER NOT NULL DEFAULT 0;
    """,
    """
    CREATE TABLE login_attempts (
        id INTEGER PRIMARY KEY, ts REAL NOT NULL, ip TEXT NOT NULL, account TEXT NOT NULL,
        method TEXT NOT NULL, success INTEGER NOT NULL, agent TEXT NOT NULL
    );
    """,
    """
    ALTER TABLE maintenance ADD COLUMN interval_prints INTEGER;
    ALTER TABLE maintenance ADD COLUMN last_done_prints INTEGER NOT NULL DEFAULT 0;
    UPDATE maintenance SET task='Wash build plate with dish soap', interval_prints=10, interval_hours=NULL
        WHERE task='Clean build plate';
    """,
    """
    ALTER TABLE sessions ADD COLUMN account TEXT NOT NULL DEFAULT ''
    """,
]


class Database:
    def __init__(self, path: Path | str):
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(str(path), check_same_thread=False, isolation_level=None)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("PRAGMA journal_mode=WAL")
        self._conn.execute("PRAGMA foreign_keys=ON")
        self._conn.execute("PRAGMA busy_timeout=5000")
        self._migrate()

    def _migrate(self) -> None:
        version = self._conn.execute("PRAGMA user_version").fetchone()[0]
        for index, script in enumerate(MIGRATIONS[version:], start=version + 1):
            self._conn.executescript(f"BEGIN;{script};PRAGMA user_version={index};COMMIT;")

    @contextmanager
    def transaction(self) -> Iterator[None]:
        with self._lock:
            self._conn.execute("BEGIN IMMEDIATE")
            try:
                yield
            except BaseException:
                self._conn.execute("ROLLBACK")
                raise
            self._conn.execute("COMMIT")

    def execute(self, sql: str, params: tuple | dict = ()) -> sqlite3.Cursor:
        with self._lock:
            return self._conn.execute(sql, params)

    def all(self, sql: str, params: tuple | dict = ()) -> list[dict]:
        with self._lock:
            return [dict(r) for r in self._conn.execute(sql, params).fetchall()]

    def one(self, sql: str, params: tuple | dict = ()) -> dict | None:
        with self._lock:
            row = self._conn.execute(sql, params).fetchone()
            return dict(row) if row else None

    def row(self, sql: str, params: tuple | dict = ()) -> dict:
        """For queries that must return a row (aggregates, or a row just written)."""
        found = self.one(sql, params)
        if found is None:
            raise KeyError("Record not found")
        return found

    def insert(self, table: str, **values: Any) -> int:
        cols = ",".join(values)
        marks = ",".join("?" for _ in values)
        row_id = self.execute(
            f"INSERT INTO {table}({cols}) VALUES({marks})", tuple(values.values())
        ).lastrowid
        assert row_id is not None  # an INSERT always has one
        return row_id

    def update(self, table: str, row_id: int, **values: Any) -> None:
        sets = ",".join(f"{k}=?" for k in values)
        self.execute(f"UPDATE {table} SET {sets} WHERE id=?", (*values.values(), row_id))

    def get_setting(self, key: str, default: Any = None) -> Any:
        row = self.one("SELECT value FROM settings WHERE key=?", (key,))
        return json.loads(row["value"]) if row else default

    def set_setting(self, key: str, value: Any) -> None:
        self.execute(
            "INSERT INTO settings(key,value) VALUES(?,?) "
            "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            (key, json.dumps(value)),
        )

    def event(self, kind: str, level: str, message: str, data: Any = None) -> dict:
        ts = time.time()
        row_id = self.insert(
            "events", ts=ts, kind=kind, level=level, message=message,
            data=json.dumps(data) if data is not None else None,
        )
        return {"id": row_id, "ts": ts, "kind": kind, "level": level, "message": message}

    def close(self) -> None:
        with self._lock:
            self._conn.close()
