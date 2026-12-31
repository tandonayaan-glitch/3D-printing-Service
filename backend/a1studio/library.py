"""Permanent store of uploaded sliced files. Originals are never modified."""
from __future__ import annotations

import hashlib
import json
import re
import shutil
import time
from pathlib import Path

from . import threemf
from .db import Database
from .errors import Refused


def clean_name(name: str) -> str:
    name = name.replace("\\", "/").split("/")[-1]
    name = "".join(c for c in name if c.isprintable()).strip().lstrip(".")
    return name[:150] or "upload"


def _remove(path: Path) -> None:
    """Delete a stored file. Windows refuses to unlink one that is read-only."""
    if path.exists():
        path.chmod(0o600)
        path.unlink()


class Library:
    def __init__(self, db: Database, data_dir: Path):
        self.db = db
        self.files_dir = data_dir / "files"
        self.thumbs_dir = data_dir / "thumbs"

    def path_of(self, row: dict) -> Path:
        return self.files_dir / row["stored_name"]

    def remote_name(self, row: dict) -> str:
        """ASCII name used on the printer's card, unique per file content."""
        stem = re.sub(r"(\.gcode)?\.3mf$", "", row["name"], flags=re.I)
        stem = re.sub(r"[^A-Za-z0-9._-]+", "_", stem).strip("_.")[:60] or "job"
        return f"{stem}_{row['sha256'][:8]}.gcode.3mf"

    def thumbnail_path(self, row: dict, plate: int) -> Path:
        return self.thumbs_dir / f"{row['sha256']}_{plate}.png"

    def add(self, temp_path: Path, original_name: str) -> tuple[dict, bool]:
        """Validate and store an upload. Returns (file, already_existed)."""
        name = clean_name(original_name)
        if not name.lower().endswith(".3mf"):
            raise threemf.InvalidArchive("Only sliced .gcode.3mf files are supported")
        sha, md5 = hashlib.sha256(), hashlib.md5()
        with temp_path.open("rb") as handle:
            while chunk := handle.read(1 << 20):
                sha.update(chunk)
                md5.update(chunk)
        digest = sha.hexdigest()
        existing = self.db.one("SELECT * FROM files WHERE sha256=?", (digest,))
        if existing:
            return self.get(existing["id"]), True
        meta = threemf.parse(temp_path)
        stored = f"{digest}.gcode.3mf"
        destination = self.files_dir / stored
        _remove(destination)  # a leftover would be read-only and block the move on Windows
        shutil.move(str(temp_path), destination)
        destination.chmod(0o400)
        for plate in meta["plates"]:
            if plate["thumbnail"]:
                image = threemf.read_thumbnail(destination, plate["thumbnail"])
                if image:
                    (self.thumbs_dir / f"{digest}_{plate['index']}.png").write_bytes(image)
                else:
                    plate["thumbnail"] = None
        row_id = self.db.insert(
            "files", name=name, stored_name=stored, sha256=digest, md5=md5.hexdigest(),
            size=destination.stat().st_size, uploaded_at=time.time(), meta=json.dumps(meta),
        )
        return self.get(row_id), False

    def verify_integrity(self, row: dict) -> None:
        sha = hashlib.sha256()
        try:
            with self.path_of(row).open("rb") as handle:
                while chunk := handle.read(1 << 20):
                    sha.update(chunk)
        except OSError as exc:
            raise Refused(f"The stored file cannot be read: {exc}") from exc
        if sha.hexdigest() != row["sha256"]:
            raise Refused("The stored file has changed on disk since upload")

    def _decorate(self, row: dict) -> dict:
        row["meta"] = json.loads(row["meta"])
        stats = self.db.row(
            "SELECT COUNT(*) AS total, SUM(state='success') AS ok, SUM(state='failed') AS bad, "
            "MAX(started_at) AS last FROM prints WHERE file_id=? AND simulated=0", (row["id"],),
        )
        sim = self.db.row(
            "SELECT SUM(state='success') AS ok, SUM(state='failed') AS bad FROM prints "
            "WHERE file_id=? AND simulated=1", (row["id"],),
        )
        row.update(
            printed_ok=stats["ok"] or 0, printed_failed=stats["bad"] or 0,
            print_count=stats["total"], last_printed=stats["last"],
            simulated_ok=sim["ok"] or 0, simulated_failed=sim["bad"] or 0,
        )
        return row

    def get(self, file_id: int) -> dict:
        row = self.db.one("SELECT * FROM files WHERE id=?", (file_id,))
        if not row:
            raise KeyError("File not found")
        return self._decorate(row)

    def plate(self, row: dict, index: int) -> dict:
        for plate in row["meta"]["plates"]:
            if plate["index"] == index:
                return plate
        raise KeyError(f"Plate {index} is not in this file")

    def list(self) -> list[dict]:
        return [self._decorate(r) for r in self.db.all("SELECT * FROM files ORDER BY uploaded_at DESC")]

    def rename(self, file_id: int, name: str) -> dict:
        self.get(file_id)
        name = clean_name(name)
        if not name.lower().endswith(".3mf"):
            name += ".gcode.3mf"
        self.db.update("files", file_id, name=name)
        return self.get(file_id)

    def move(self, file_id: int, folder_id: int | None) -> dict:
        self.get(file_id)
        if folder_id is not None and not self.db.one("SELECT 1 FROM folders WHERE id=?", (folder_id,)):
            raise KeyError("Folder not found")
        self.db.update("files", file_id, folder_id=folder_id)
        return self.get(file_id)

    def delete(self, file_id: int) -> None:
        row = self.get(file_id)
        if self.db.one("SELECT 1 FROM queue WHERE file_id=? AND state!='done'", (file_id,)):
            raise Refused("Remove this file from the print queue first")
        if self.db.one("SELECT 1 FROM prints WHERE file_id=? AND state IN ('starting','printing')", (file_id,)):
            raise Refused("This file is printing")
        with self.db.transaction():
            self.db.execute("DELETE FROM queue WHERE file_id=?", (file_id,))
            self.db.execute("DELETE FROM files WHERE id=?", (file_id,))
        _remove(self.path_of(row))
        for plate in row["meta"]["plates"]:
            self.thumbnail_path(row, plate["index"]).unlink(missing_ok=True)
