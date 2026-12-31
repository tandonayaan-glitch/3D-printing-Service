from __future__ import annotations

import ipaddress
import secrets

from fastapi import APIRouter, Depends, HTTPException, Request, Response

from .deps import COOKIE, Body, require_auth, services

router = APIRouter(prefix="/api/auth", tags=["auth"])


class Credentials(Body):
    username: str
    password: str
    setup_token: str | None = None


class PasswordChange(Body):
    current_password: str
    new_password: str


def _client(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def _is_loopback(request: Request) -> bool:
    # A proxy or tunnel on this computer connects from loopback for remote visitors.
    if any(h in request.headers for h in ("forwarded", "x-forwarded-for", "cf-connecting-ip")):
        return False
    try:
        return ipaddress.ip_address(_client(request)).is_loopback
    except ValueError:
        return False


def _set_cookie(request: Request, response: Response, token: str) -> None:
    s = services(request)
    response.set_cookie(
        COOKIE, token, max_age=int(s.auth.session_seconds), httponly=True,
        samesite="strict", secure=s.settings.secure_cookie, path="/",
    )


@router.get("/state")
def state(request: Request):
    s = services(request)
    session = s.auth.get_session(request.cookies.get(COOKIE), touch=False)
    configured = s.auth.is_configured()
    user = s.db.one("SELECT username FROM users") if session else None
    return {
        "configured": configured,
        "authenticated": bool(session),
        "username": user["username"] if user else None,
        "csrf": session["csrf"] if session else None,
        "needs_setup_token": not configured and not _is_loopback(request),
    }


@router.post("/setup")
def setup(body: Credentials, request: Request, response: Response):
    s = services(request)
    if s.auth.is_configured():
        raise HTTPException(409, "An administrator already exists")
    if not _is_loopback(request) and not secrets.compare_digest(
        (body.setup_token or "").encode(), (s.setup_token or "").encode()
    ):
        raise HTTPException(403, "Enter the setup token printed in the server console")
    s.auth.create_admin(body.username, body.password)
    s.setup_token = None
    token, csrf = s.auth.create_session()
    _set_cookie(request, response, token)
    s.db.event("auth", "info", "Administrator account created")
    return {"csrf": csrf}


@router.post("/login")
def login(body: Credentials, request: Request, response: Response):
    s = services(request)
    key = _client(request)
    wait = s.auth.retry_after(key)
    if wait > 0:
        raise HTTPException(429, f"Too many attempts; try again in {int(wait) + 1} s",
                            headers={"Retry-After": str(int(wait) + 1)})
    if not s.auth.verify(body.username, body.password):
        s.auth.failed(key)
        s.db.event("auth", "warning", f"Failed sign-in from {key}")
        raise HTTPException(401, "Incorrect username or password")
    s.auth.succeeded(key)
    token, csrf = s.auth.create_session()
    _set_cookie(request, response, token)
    return {"csrf": csrf}


@router.post("/logout")
def logout(request: Request, response: Response, _=Depends(require_auth)):
    services(request).auth.end_session(request.cookies.get(COOKIE))
    response.delete_cookie(COOKIE, path="/")
    return {"ok": True}


@router.post("/password")
def password(body: PasswordChange, request: Request, response: Response, _=Depends(require_auth)):
    s = services(request)
    key = _client(request)
    if s.auth.retry_after(key) > 0:
        raise HTTPException(429, "Too many attempts; try again later")
    try:
        s.auth.change_password(body.current_password, body.new_password)
    except PermissionError as exc:
        s.auth.failed(key)
        raise HTTPException(403, str(exc)) from exc
    token, csrf = s.auth.create_session()
    _set_cookie(request, response, token)
    s.db.event("auth", "info", "Password changed; other sessions signed out")
    return {"csrf": csrf}
