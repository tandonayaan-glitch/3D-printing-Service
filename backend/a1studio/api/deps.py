from __future__ import annotations

import secrets

from fastapi import HTTPException, Request
from pydantic import BaseModel, ConfigDict

from ..services import Services

COOKIE = "a1s_session"
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=False)


def services(request: Request) -> Services:
    return request.app.state.services


def require_auth(request: Request) -> dict:
    """Valid session, plus a CSRF token on anything that changes state."""
    session = services(request).auth.get_session(request.cookies.get(COOKIE))
    if not session:
        raise HTTPException(401, "Sign in required")
    if request.method not in SAFE_METHODS:
        token = request.headers.get("x-csrf-token", "")
        if not secrets.compare_digest(token.encode(), session["csrf"].encode()):
            raise HTTPException(403, "Missing or invalid CSRF token")
    return session
