"""Runtime configuration. Everything is overridable through A1STUDIO_* variables."""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path


PROJECT_ROOT = Path(__file__).resolve().parents[2]


def _env(name: str, default: str) -> str:
    return os.environ.get(f"A1STUDIO_{name}", default)


@dataclass
class Settings:
    data_dir: Path = field(default_factory=lambda: Path(_env("DATA_DIR", str(PROJECT_ROOT / "data"))).resolve())
    host: str = field(default_factory=lambda: _env("HOST", "127.0.0.1"))
    port: int = field(default_factory=lambda: int(_env("PORT", "8000")))
    # Extra hostnames accepted in the Host header (DNS-rebinding protection).
    allowed_hosts: str = field(default_factory=lambda: _env("ALLOWED_HOSTS", ""))
    session_hours: float = field(default_factory=lambda: float(_env("SESSION_HOURS", "168")))
    idle_minutes: float = field(default_factory=lambda: float(_env("IDLE_MINUTES", "720")))
    secure_cookie: bool = field(default_factory=lambda: _env("SECURE_COOKIE", "0") == "1")
    max_upload_mb: int = field(default_factory=lambda: int(_env("MAX_UPLOAD_MB", "300")))
    frontend_dir: Path = field(
        default_factory=lambda: Path(
            _env("FRONTEND_DIR", str(PROJECT_ROOT / "frontend" / "dist"))
        )
    )

    def __post_init__(self) -> None:
        self.data_dir.mkdir(parents=True, exist_ok=True)
        try:
            os.chmod(self.data_dir, 0o700)
        except OSError:
            pass
        (self.data_dir / "files").mkdir(exist_ok=True)
        (self.data_dir / "thumbs").mkdir(exist_ok=True)
