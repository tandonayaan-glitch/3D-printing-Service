"""FastAPI application factory."""
from __future__ import annotations

import asyncio
import contextlib
import ipaddress
import json
import time
from urllib.parse import urlsplit

from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse

from .api import auth, gateway, inventory, library, printer, simulator
from .api.deps import COOKIE
from .errors import NeedsConfirmation, Refused
from .printer.ftps import StorageError
from .services import Services
from .threemf import InvalidArchive

CSP = ("default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; "
       "connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")


def host_allowed(host_header: str, extra: str) -> bool:
    """Reject DNS-rebinding: only IP literals, local names and configured hosts."""
    try:
        host = urlsplit(f"//{host_header}").hostname or ""
    except ValueError:
        return False
    if host in ("localhost", "testserver") or host.endswith((".local", ".lan", ".home.arpa")):
        return True
    if host in {h.strip().lower() for h in extra.split(",") if h.strip()}:
        return True
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        return False
    return address.is_private or address.is_loopback or address.is_link_local


class Hub:
    """Fans printer changes out to websocket clients."""

    def __init__(self, services: Services):
        self.services = services
        self.loop: asyncio.AbstractEventLoop | None = None
        self.dirty = asyncio.Event()
        self.clients: set[asyncio.Queue] = set()

    def _call(self, function, *args) -> None:
        if self.loop and not self.loop.is_closed():
            self.loop.call_soon_threadsafe(function, *args)

    def printer_changed(self, kind: str, _data: object) -> None:
        if kind == "state":
            self._call(self.dirty.set)

    def event(self, event: dict) -> None:
        self._call(self.broadcast, {"type": "event", "event": event})

    def broadcast(self, message: dict) -> None:
        for queue in self.clients:
            if queue.qsize() < 50:
                queue.put_nowait(message)

    def status_message(self) -> dict:
        return {"type": "status", "status": self.services.manager.status(),
                "plate_clear": self.services.control.plate_clear,
                "motion_busy": self.services.control.motion_busy_for(),
                "transfer": self.services.jobs.transfer}

    async def pump(self) -> None:
        while True:
            with contextlib.suppress(asyncio.TimeoutError):
                await asyncio.wait_for(self.dirty.wait(), timeout=2.0)
            self.dirty.clear()
            if self.clients:
                self.broadcast(self.status_message())
            await asyncio.sleep(0.25)  # coalesce bursts


def create_app(services: Services, *, background: bool = True) -> FastAPI:
    hub = Hub(services)

    @contextlib.asynccontextmanager
    async def lifespan(_app: FastAPI):
        hub.loop = asyncio.get_running_loop()
        services.manager.subscribe(hub.printer_changed)
        services.monitor.on_event = hub.event
        pump = asyncio.create_task(hub.pump())
        services.connect()
        if background:
            services.run_background()
        try:
            yield
        finally:
            pump.cancel()
            services.close()

    app = FastAPI(title="A1 Studio", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.state.services = services

    @app.middleware("http")
    async def protect(request: Request, call_next):
        if not host_allowed(request.headers.get("host", ""), services.settings.allowed_hosts):
            return JSONResponse({"detail": "Host not allowed (see A1STUDIO_ALLOWED_HOSTS)"}, 421)
        origin = request.headers.get("origin")
        if origin and request.method not in ("GET", "HEAD", "OPTIONS"):
            if urlsplit(origin).netloc != request.headers.get("host"):
                return JSONResponse({"detail": "Cross-origin request refused"}, 403)
        # Reject bodies before they are parsed (multipart is spooled to disk first).
        path = request.url.path
        if request.method not in ("GET", "HEAD", "OPTIONS") and path.startswith("/api/") \
                and path not in ("/api/auth/login", "/api/auth/setup") \
                and not path.startswith("/api/gateway/v1/") \
                and not services.auth.get_session(request.cookies.get(COOKIE), touch=False):
            return error(401, "auth", "Sign in required")
        length = request.headers.get("content-length")
        if length is None and "transfer-encoding" in request.headers:
            # A chunked body has no size to check, so it could be of any size.
            return error(411, "invalid", "Content-Length is required")
        limit = 64 * 1024
        if path == "/api/files":
            limit = (services.settings.max_upload_mb + 1) * 1024 * 1024
            if request.method == "POST" and length is None:
                return error(411, "invalid", "Content-Length is required")
        if path.startswith("/api/gateway/v1/files/"):
            limit = (services.settings.max_upload_mb + 1) * 1024 * 1024
        if length and (not length.isdigit() or int(length) > limit):
            return error(413, "invalid", "Request body is too large")
        response = await call_next(request)
        if request.method not in ("GET", "HEAD", "OPTIONS"):
            hub.dirty.set()  # plate state and motion lock are not printer telemetry
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        response.headers.setdefault("Content-Security-Policy", CSP)
        response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        if services.settings.secure_cookie:  # served over HTTPS
            response.headers.setdefault("Strict-Transport-Security", "max-age=31536000")
        if request.url.path.startswith("/api/"):
            response.headers.setdefault("Cache-Control", "no-store")
        return response

    def error(status: int, code: str, message: str) -> JSONResponse:
        return JSONResponse({"detail": {"code": code, "message": message}}, status)

    @app.exception_handler(NeedsConfirmation)
    async def confirm_handler(_request, exc):
        return error(409, "confirm", str(exc))

    @app.exception_handler(Refused)
    async def refused_handler(_request, exc):
        return error(409, "refused", str(exc))

    @app.exception_handler(InvalidArchive)
    async def archive_handler(_request, exc):
        return error(422, "invalid_archive", str(exc))

    @app.exception_handler(ValueError)
    async def value_handler(_request, exc):
        return error(422, "invalid", str(exc))

    @app.exception_handler(KeyError)
    async def key_handler(_request, exc):
        return error(404, "not_found", str(exc.args[0]) if exc.args else "Not found")

    @app.exception_handler(StorageError)
    async def storage_handler(_request, exc):
        return error(502, "storage", str(exc))

    for module in (auth, printer, library, inventory, simulator):
        app.include_router(module.router)
    app.include_router(gateway.device)
    app.include_router(gateway.admin)

    @app.websocket("/api/ws")
    async def websocket(socket: WebSocket):
        headers = socket.headers
        origin = headers.get("origin")
        token = socket.cookies.get(COOKIE)
        if (not host_allowed(headers.get("host", ""), services.settings.allowed_hosts)
                or (origin and urlsplit(origin).netloc != headers.get("host"))
                or not services.auth.get_session(token)):
            await socket.close(code=4401)
            return
        await socket.accept()
        queue: asyncio.Queue = asyncio.Queue()
        hub.clients.add(queue)
        try:
            await socket.send_text(json.dumps(hub.status_message()))
            checked = time.monotonic()
            while True:
                message = await queue.get()
                if time.monotonic() - checked > 10:
                    checked = time.monotonic()
                    if not services.auth.get_session(token, touch=False):
                        await socket.close(code=4401)
                        break
                await socket.send_text(json.dumps(message))
        except (WebSocketDisconnect, RuntimeError):
            pass
        finally:
            hub.clients.discard(queue)

    frontend = services.settings.frontend_dir

    @app.get("/{path:path}")
    async def spa(path: str):
        if path.startswith("api/"):
            return error(404, "not_found", "Unknown endpoint")
        candidate = (frontend / path).resolve()
        if path and candidate.is_relative_to(frontend.resolve()) and candidate.is_file():
            return FileResponse(candidate)
        index = frontend / "index.html"
        if index.is_file():
            return FileResponse(index)
        return JSONResponse({"detail": "Frontend not built: run `npm run build` in frontend/"}, 503)

    return app
