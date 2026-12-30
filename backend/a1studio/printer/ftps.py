"""Implicit FTPS (port 990) access to the printer's microSD card."""
from __future__ import annotations

import ftplib
import ssl
from pathlib import Path
from typing import Callable

from .tls import check_serial, printer_context

Progress = Callable[[int, int], None]


class _ImplicitFTPTLS(ftplib.FTP_TLS):
    """FTP_TLS that wraps the control socket immediately and reuses its session."""

    _sock = None

    @property
    def sock(self):
        return self._sock

    @sock.setter
    def sock(self, value):
        if value is not None and not isinstance(value, ssl.SSLSocket):
            value = self.context.wrap_socket(value, server_hostname=self.host)
        self._sock = value

    def ntransfercmd(self, cmd, rest=None):
        conn, size = ftplib.FTP.ntransfercmd(self, cmd, rest)
        if getattr(self, "_prot_p", False):
            conn = self.context.wrap_socket(
                conn, server_hostname=self.host, session=self.sock.session
            )
        return conn, size


class StorageError(Exception):
    pass


class FtpsStorage:
    def __init__(self, host: str, serial: str, access_code: str, *, port: int = 990,
                 verify_tls: bool = True, timeout: float = 30.0):
        self.host, self.serial, self._code = host, serial, access_code
        self.port, self.verify_tls, self.timeout = port, verify_tls, timeout

    def _connect(self) -> _ImplicitFTPTLS:
        ftp = _ImplicitFTPTLS(context=printer_context(self.verify_tls), timeout=self.timeout)
        try:
            ftp.connect(self.host, self.port)
            check_serial(ftp.sock, self.serial)
            ftp.login("bblp", self._code)
            ftp.prot_p()
        except (OSError, ftplib.Error, EOFError) as exc:
            ftp.close()
            raise StorageError(f"FTPS connection failed: {exc}") from exc
        return ftp

    def upload(self, local: Path, name: str, progress: Progress | None = None) -> None:
        """Upload and verify the size the printer reports."""
        total = local.stat().st_size
        sent = 0
        ftp = self._connect()
        try:
            ftp.voidcmd("TYPE I")
            with local.open("rb") as handle:
                conn = ftp.transfercmd(f"STOR /{name}")
                try:
                    while chunk := handle.read(64 * 1024):
                        conn.sendall(chunk)
                        sent += len(chunk)
                        if progress:
                            progress(sent, total)
                    # Deliberately no TLS unwrap: the printer never answers it.
                finally:
                    conn.close()
            ftp.voidresp()
            ftp.voidcmd("TYPE I")
            remote = ftp.size(f"/{name}")
            if remote != total:
                raise StorageError(f"Size mismatch after upload: sent {total}, printer has {remote}")
        except (OSError, ftplib.Error, EOFError) as exc:
            raise StorageError(f"Upload failed: {exc}") from exc
        finally:
            ftp.close()

    def list(self, path: str = "/") -> list[dict]:
        ftp = self._connect()
        lines: list[str] = []
        try:
            ftp.retrlines(f"LIST {path}", lines.append)
        except (OSError, ftplib.Error, EOFError) as exc:
            raise StorageError(f"Listing failed: {exc}") from exc
        finally:
            ftp.close()
        entries = []
        for line in lines:
            parts = line.split(maxsplit=8)
            if len(parts) == 9 and parts[8] not in (".", ".."):
                entries.append({
                    "name": parts[8], "dir": parts[0].startswith("d"),
                    "size": int(parts[4]) if parts[4].isdigit() else 0,
                    "modified": " ".join(parts[5:8]),
                })
        return entries

    def delete(self, path: str) -> None:
        ftp = self._connect()
        try:
            ftp.delete(path)
        except (OSError, ftplib.Error, EOFError) as exc:
            raise StorageError(f"Delete failed: {exc}") from exc
        finally:
            ftp.close()

    def download(self, path: str, destination: Path, max_bytes: int = 1 << 30) -> None:
        ftp = self._connect()
        written = 0
        try:
            ftp.voidcmd("TYPE I")
            with destination.open("wb") as handle:
                conn = ftp.transfercmd(f"RETR {path}")
                try:
                    while chunk := conn.recv(64 * 1024):
                        written += len(chunk)
                        if written > max_bytes:
                            raise StorageError("File is larger than the download limit")
                        handle.write(chunk)
                finally:
                    conn.close()
            ftp.voidresp()
        except (OSError, ftplib.Error, EOFError) as exc:
            destination.unlink(missing_ok=True)
            raise StorageError(f"Download failed: {exc}") from exc
        finally:
            ftp.close()
