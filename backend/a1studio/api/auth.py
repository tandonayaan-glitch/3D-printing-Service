from __future__ import annotations

import ipaddress
import secrets
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import RedirectResponse

from ..google import PENDING_SECONDS, SignInRefused

from .deps import COOKIE, Body, require_auth, services

router = APIRouter(prefix="/api/auth", tags=["auth"])
OAUTH_COOKIE = "a1s_oauth"
OAUTH_PATH = "/api/auth/google"


class Credentials(Body):
    username: str
    password: str
    setup_token: str | None = None


class PasswordChange(Body):
    current_password: str
    new_password: str


def _client(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def _address(request: Request) -> str:
    """The visitor's address, for the sign-in log.

    A proxy or tunnel on this computer connects from loopback and names the
    visitor in a header. Headers from any other peer are not believed.
    """
    client = _client(request)
    try:
        local = ipaddress.ip_address(client).is_loopback
    except ValueError:
        local = False
    if local:
        # The last entry is the one the proxy itself added.
        for name in ("cf-connecting-ip", "x-forwarded-for"):
            value = request.headers.get(name, "").split(",")[-1].strip()
            try:
                return str(ipaddress.ip_address(value))
            except ValueError:
                continue
    return client


def _record(request: Request, account: str, method: str, success: bool) -> None:
    services(request).auth.record(_address(request), account, method, success,
                                  request.headers.get("user-agent", ""))


def _is_loopback(request: Request) -> bool:
    # A proxy or tunnel on this computer connects from loopback for remote visitors.
    if any(h in request.headers for h in ("forwarded", "x-forwarded-for", "cf-connecting-ip")):
        return False
    try:
        return ipaddress.ip_address(_client(request)).is_loopback
    except ValueError:
        return False


def _password_only(request: Request) -> None:
    if services(request).google.config():
        raise HTTPException(403, "Sign in with Google; passwords are switched off")


def _set_cookie(request: Request, response: Response, token: str) -> None:
    s = services(request)
    response.set_cookie(
        COOKIE, token, max_age=int(s.auth.session_seconds), httponly=True,
        samesite="strict", secure=s.https(), path="/",
    )


@router.get("/state")
def state(request: Request):
    s = services(request)
    session = s.auth.get_session(request.cookies.get(COOKIE), touch=False)
    google = s.google.config()
    configured = bool(google) or s.auth.is_configured()
    username = None
    if session and google:
        username = session["account"] or "Google account"
    elif session:
        user = s.db.one("SELECT username FROM users")
        username = user["username"] if user else None
    return {
        "google": bool(google),
        "configured": configured,
        "authenticated": bool(session),
        "username": username,
        "csrf": session["csrf"] if session else None,
        "needs_setup_token": not configured and not _is_loopback(request),
    }


@router.post("/setup")
def setup(body: Credentials, request: Request, response: Response):
    s = services(request)
    _password_only(request)
    if s.auth.is_configured():
        raise HTTPException(409, "An administrator already exists")
    # No token on the server means no remote setup, never "an empty token matches".
    if not _is_loopback(request) and not (s.setup_token and secrets.compare_digest(
        (body.setup_token or "").encode(), s.setup_token.encode()
    )):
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
    if s.google.config():
        _record(request, body.username, "password", False)
    _password_only(request)
    key = _client(request)
    wait = s.auth.retry_after(key)
    if wait > 0:
        _record(request, body.username, "password", False)
        raise HTTPException(429, f"Too many attempts; try again in {int(wait) + 1} s",
                            headers={"Retry-After": str(int(wait) + 1)})
    if not s.auth.verify(body.username, body.password):
        s.auth.failed(key)
        _record(request, body.username, "password", False)
        s.db.event("auth", "warning", f"Failed sign-in from {_address(request)}")
        raise HTTPException(401, "Incorrect username or password")
    s.auth.succeeded(key)
    _record(request, body.username, "password", True)
    token, csrf = s.auth.create_session()
    _set_cookie(request, response, token)
    return {"csrf": csrf}


@router.get("/google/start")
def google_start(request: Request):
    s = services(request)
    config = s.google.config()
    if not config:
        raise HTTPException(404, "Google sign-in is off")
    address = urlsplit(config["url"]).netloc
    if request.headers.get("host", "").lower() != address:
        # Google returns to the configured address, so the cookie must be set there.
        return RedirectResponse(f"{config['url']}{OAUTH_PATH}/start", 303)
    url, state_value = s.google.start(_address(request))
    response = RedirectResponse(url, 303)
    # Lax: Google's redirect back is a cross-site navigation.
    response.set_cookie(OAUTH_COOKIE, state_value, max_age=PENDING_SECONDS, httponly=True,
                        samesite="lax", secure=s.https(), path=OAUTH_PATH)
    return response


@router.get("/google/callback")
def google_callback(request: Request, state: str = "", code: str = ""):
    s = services(request)
    try:
        email = s.google.finish(state, request.cookies.get(OAUTH_COOKIE), code)
    except SignInRefused as exc:
        _record(request, exc.email, "google", False)
        s.db.event("auth", "warning", f"Google sign-in refused from {_address(request)}: {exc}")
        response = RedirectResponse("/?signin=refused", 303)
    else:
        response = RedirectResponse("/", 303)
        token, _ = s.auth.create_session(email)
        _set_cookie(request, response, token)
        _record(request, email, "google", True)
        s.db.event("auth", "info", f"Signed in with Google as {email}")
    response.delete_cookie(OAUTH_COOKIE, path=OAUTH_PATH)
    return response


@router.get("/attempts")
def attempts(request: Request, _=Depends(require_auth)):
    return services(request).auth.attempts()


@router.get("/sessions")
def sessions(request: Request, _=Depends(require_auth)):
    return services(request).auth.sessions(request.cookies.get(COOKIE, ""))


@router.post("/sessions/end-others")
def end_others(request: Request, _=Depends(require_auth)):
    s = services(request)
    s.auth.end_other_sessions(request.cookies.get(COOKIE, ""))
    s.db.event("auth", "info", "Signed out all other devices")
    return {"ok": True}


@router.post("/logout")
def logout(request: Request, response: Response, _=Depends(require_auth)):
    services(request).auth.end_session(request.cookies.get(COOKIE))
    response.delete_cookie(COOKIE, path="/")
    return {"ok": True}


@router.post("/password")
def password(body: PasswordChange, request: Request, response: Response, _=Depends(require_auth)):
    s = services(request)
    _password_only(request)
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
