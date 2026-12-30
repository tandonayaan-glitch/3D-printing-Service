"""Gateway-facing API (/api/gateway/v1) and the administrator's gateway management."""
from __future__ import annotations

import asyncio
import json
import time

from fastapi import APIRouter, Depends, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse

from ..gatewayhub.sessions import GatewayLink, GatewaySession
from ..printer import protocol
from .deps import Body, require_auth, services

device = APIRouter(prefix="/api/gateway/v1", tags=["gateway"])
admin = APIRouter(prefix="/api/gateways", tags=["gateway-admin"], dependencies=[Depends(require_auth)])

MAX_MESSAGE = 256 * 1024


class Pair(Body):
    code: str
    info: dict = {}


class Rename(Body):
    name: str


def _bearer(headers) -> str:
    value = headers.get("authorization", "")
    return value[7:] if value.lower().startswith("bearer ") else ""


def _gateway(request: Request) -> dict:
    row = services(request).gateways.authenticate(_bearer(request.headers))
    if not row:
        raise HTTPException(401, "Unknown or revoked gateway token")
    return row


@device.post("/pair")
def pair(body: Pair, request: Request):
    s = services(request)
    key = request.client.host if request.client else "unknown"
    if s.gateways.limiter.retry_after(key) > 0:
        raise HTTPException(429, "Too many pairing attempts")
    try:
        gateway_id, token = s.gateways.pair(body.code, body.info)
    except PermissionError as exc:
        s.gateways.limiter.fail(key)
        raise HTTPException(403, str(exc)) from exc
    s.db.event("gateway", "warning", f"New gateway paired from {key}")
    return {"gateway_id": gateway_id, "token": token, "protocol": protocol.PROTOCOL_VERSION}


@device.get("/files/{ticket}")
def fetch(ticket: str, request: Request):
    path = services(request).sessions.redeem(ticket, _gateway(request)["id"], "read")
    if not path:
        raise HTTPException(404, "Unknown or expired transfer")
    return FileResponse(path, media_type="application/octet-stream")


@device.put("/files/{ticket}")
async def receive(ticket: str, request: Request):
    s = services(request)
    path = s.sessions.redeem(ticket, _gateway(request)["id"], "write")
    if not path:
        raise HTTPException(404, "Unknown or expired transfer")
    written, limit = 0, s.settings.max_upload_mb * 1024 * 1024
    with path.open("wb") as handle:
        async for chunk in request.stream():
            written += len(chunk)
            if written > limit:
                raise HTTPException(413, "File is too large")
            handle.write(chunk)
    return {"ok": True}


def _handle(s, session: GatewaySession, message: dict, sent: dict) -> None:
    """Process one message from a gateway (runs on the event loop)."""
    kind = message.get("type")
    link: GatewayLink | None = s.sessions.links.get(session.gateway_id)
    if link and s.sessions.sessions.get(session.gateway_id) is not session:
        link = None
    session.heartbeat = time.time()
    if kind in ("hello", "heartbeat", "capabilities"):
        if isinstance(message.get("capabilities"), dict):
            session.capabilities = {
                k: v for k, v in message["capabilities"].items()
                if k in protocol.CAPABILITIES and isinstance(v, dict)
            }
        if kind == "hello":
            info = message.get("info")
            session.info = info if isinstance(info, dict) else {}
            session.simulated = bool(message.get("simulated"))
            s.gateways.seen(session.gateway_id, session.info, session.address)
            s.db.event("gateway", "info", f"Gateway {s.gateways.get(session.gateway_id)['name']} connected")
        session.uptime = float(message.get("uptime") or 0)
        printer = message.get("printer")
        if isinstance(printer, dict):
            changed = printer.get("connected") != session.printer.get("connected") or kind == "hello"
            session.printer = {"connected": bool(printer.get("connected")),
                               "error": str(printer["error"])[:300] if printer.get("error") else None,
                               "serial": str(printer.get("serial") or "")[:20] or None}
            if link and changed:
                link.printer_status(session.printer["connected"], session.printer["error"])
    elif kind == "report" and link and isinstance(message.get("payload"), dict):
        link.report(message["payload"])
    elif kind == "ack" and not message.get("ok") and link:
        payload = sent.get(str(message.get("id")))
        if payload:
            link.rejected(payload, str(message.get("error") or "refused")[:200])
    elif kind == "result":
        session.resolve(message)


@device.websocket("/connect")
async def connect(socket: WebSocket):
    s = socket.app.state.services
    row = s.gateways.authenticate(_bearer(socket.headers))
    if not row:
        await socket.close(code=4401)
        return
    await socket.accept()
    address = socket.client.host if socket.client else ""
    session = GatewaySession(row["id"], socket, asyncio.get_running_loop(), address)
    previous = s.sessions.add(session)
    if previous:
        try:
            await previous.socket.close(code=4409)
        except Exception:
            pass
    sent: dict[str, dict] = {}
    original_send = session._send

    async def remember(message: dict) -> None:
        if message.get("type") == "publish":
            sent[message["id"]] = message["payload"]
            while len(sent) > 100:
                sent.pop(next(iter(sent)))
        await original_send(message)

    session._send = remember  # type: ignore[method-assign]
    try:
        while not session.closed:
            data = await asyncio.wait_for(socket.receive(), timeout=60)
            if data["type"] == "websocket.disconnect":
                break
            if data.get("bytes") is not None:
                if session.frames:
                    session.frames.feed(data["bytes"])
                continue
            text = data.get("text") or ""
            if len(text) > MAX_MESSAGE:
                break
            try:
                message = json.loads(text)
            except ValueError:
                break
            if not s.gateways.authenticate(_bearer(socket.headers)):
                await socket.close(code=4401)  # revoked while connected
                break
            if isinstance(message, dict):
                _handle(s, session, message, sent)
    except (WebSocketDisconnect, asyncio.TimeoutError, RuntimeError):
        pass
    finally:
        s.sessions.remove(session)
        s.gateways.seen(row["id"]) if s.db else None


# -- administrator -------------------------------------------------------------
def describe(s, row: dict) -> dict:
    session = s.sessions.online(row["id"])
    link = GatewayLink(s.sessions, row["id"], row["name"])
    return {
        **row,
        "online": bool(session),
        "selected": s.selected_gateway() == row["id"],
        "heartbeat": session.heartbeat if session else row["last_seen"],
        "uptime": session.uptime if session else None,
        "printer": session.printer if session else None,
        "simulated": bool(session and session.simulated),
        "capabilities": link.capabilities(),
    }


@admin.get("")
def list_gateways(request: Request):
    s = services(request)
    return {"items": [describe(s, row) for row in s.gateways.all()],
            "selected": s.selected_gateway(), "labels": protocol.CAPABILITIES,
            "direct_configured": bool(s.db.get_setting("printer"))}


@admin.post("/pairing-code")
def pairing_code(request: Request):
    return {"code": services(request).gateways.new_code(), "expires_in": 600}


@admin.post("/direct")
def use_direct(request: Request):
    services(request).select_direct()
    return {"ok": True}


@admin.patch("/{gateway_id}")
def rename(gateway_id: str, body: Rename, request: Request):
    s = services(request)
    s.gateways.rename(gateway_id, body.name)
    link = s.sessions.links.get(gateway_id)
    if link:
        link.name = body.name.strip()
    return {"ok": True}


@admin.post("/{gateway_id}/select")
def select(gateway_id: str, request: Request):
    services(request).select_gateway(gateway_id)
    return {"ok": True}


def _online(request: Request, gateway_id: str) -> GatewaySession:
    s = services(request)
    s.gateways.get(gateway_id)
    session = s.sessions.online(gateway_id)
    if not session:
        raise HTTPException(409, "That gateway is offline")
    return session


@admin.post("/{gateway_id}/test")
async def test(gateway_id: str, request: Request):
    session = _online(request, gateway_id)
    started = time.monotonic()
    reply = await run_in_threadpool(session.request, {"type": "ping"}, 10)
    return {"round_trip_ms": round((time.monotonic() - started) * 1000),
            "printer": session.printer, "data": reply.get("data")}


@admin.get("/{gateway_id}/logs")
async def logs(gateway_id: str, request: Request):
    session = _online(request, gateway_id)
    reply = await run_in_threadpool(session.request, {"type": "logs"}, 10)
    return {"lines": [str(line)[:500] for line in reply.get("data", [])][-300:]}


@admin.post("/{gateway_id}/disconnect")
async def disconnect(gateway_id: str, request: Request):
    """Drop the live connection. A gateway with a valid token reconnects on its own."""
    session = _online(request, gateway_id)
    await session.socket.close(code=1012)
    return {"ok": True}


@admin.delete("/{gateway_id}")
async def remove(gateway_id: str, request: Request):
    """Revoke the token and forget the gateway."""
    s = services(request)
    await run_in_threadpool(s.remove_gateway, gateway_id)
    session = s.sessions.sessions.get(gateway_id)
    if session:
        await session.socket.close(code=4401)
    s.db.event("gateway", "warning", "Gateway removed and its token revoked")
    return {"ok": True}
