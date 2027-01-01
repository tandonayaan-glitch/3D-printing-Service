"""Optional "Sign in with Google" for a short list of allowed addresses.

While it is switched on, password sign-in and first-run setup are refused. The
settings (including the allowed address) live only in the local database and are
changed only from the computer running A1 Studio.
"""
from __future__ import annotations

import base64
import hashlib
import json
import secrets
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

from .db import Database
from .security import SecretBox

AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
MAX_ACCOUNTS = 5
ISSUERS = ("accounts.google.com", "https://accounts.google.com")
CALLBACK_PATH = "/api/auth/google/callback"
PENDING_SECONDS = 600
MAX_PENDING = 200
MAX_PENDING_EACH = 5      # so one visitor cannot push out everyone else's sign-in


class SignInRefused(Exception):
    """Google sign-in did not lead to the allowed account."""

    def __init__(self, message: str, email: str = ""):
        super().__init__(message)
        self.email = email


def normalise_url(url: str) -> str:
    """The address people open A1 Studio at. Plain HTTP is allowed for localhost only."""
    parts = urllib.parse.urlsplit(url.strip().rstrip("/"))
    local = parts.hostname in ("localhost", "127.0.0.1")
    if (parts.scheme not in ("http", "https") or not parts.hostname or parts.path or parts.query
            or parts.fragment or parts.username or (parts.scheme == "http" and not local)):
        raise ValueError("Use http://localhost:8000 or an https:// address with no path")
    return f"{parts.scheme}://{parts.netloc.lower()}"


def parse_addresses(text: str) -> list[str]:
    """One or more addresses separated by commas or spaces, in lower case."""
    found = list(dict.fromkeys(text.replace(",", " ").lower().split()))
    if not 1 <= len(found) <= MAX_ACCOUNTS:
        raise ValueError(f"Enter 1 to {MAX_ACCOUNTS} email addresses")
    for address in found:
        if address.count("@") != 1 or "." not in address.split("@")[1] or not address.split("@")[0]:
            raise ValueError(f"{address} is not an email address")
    return found


def allowed(config: dict) -> list[str]:
    # Settings saved by earlier versions hold a single "email".
    return config.get("emails") or [config["email"]]


class GoogleSignIn:
    def __init__(self, db: Database, box: SecretBox):
        self.db, self.box = db, box
        self._pending: dict[str, tuple[float, str, str, str]] = {}  # state -> expiry, verifier, nonce, visitor
        self._lock = threading.Lock()

    def config(self) -> dict | None:
        return self.db.get_setting("google") or None

    def save(self, client_id: str, client_secret: str, email: str, url: str) -> str:
        """Switch Google sign-in on and sign everyone out. Returns the redirect URI.

        `email` may list several addresses; they all share the same printer and data."""
        client_id, client_secret = client_id.strip(), client_secret.strip()
        emails = parse_addresses(email)
        if not client_id.endswith(".apps.googleusercontent.com"):
            raise ValueError("The client ID ends in .apps.googleusercontent.com")
        if not client_secret:
            raise ValueError("Enter the client secret")
        url = normalise_url(url)
        self.db.set_setting("google", {"client_id": client_id, "secret": self.box.encrypt(client_secret),
                                       "email": emails[0], "emails": emails, "url": url})
        self.db.execute("DELETE FROM sessions")
        return url + CALLBACK_PATH

    def remove(self) -> None:
        self.db.execute("DELETE FROM settings WHERE key='google'")
        self.db.execute("DELETE FROM sessions")

    def start(self, visitor: str = "") -> tuple[str, str]:
        """Return (Google address to visit, state to remember in the browser)."""
        config = self.config()
        if not config:
            raise SignInRefused("Google sign-in is off")
        state, verifier, nonce = (secrets.token_urlsafe(32) for _ in range(3))
        with self._lock:
            now = time.time()
            self._pending = {k: v for k, v in self._pending.items() if v[0] > now}
            mine = [k for k, v in self._pending.items() if v[3] == visitor]
            for old in mine[:max(0, len(mine) - MAX_PENDING_EACH + 1)]:
                del self._pending[old]
            while len(self._pending) >= MAX_PENDING:
                self._pending.pop(next(iter(self._pending)))
            self._pending[state] = (now + PENDING_SECONDS, verifier, nonce, visitor)
        challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=")
        query = urllib.parse.urlencode({
            "client_id": config["client_id"], "redirect_uri": config["url"] + CALLBACK_PATH,
            "response_type": "code", "scope": "openid email", "state": state, "nonce": nonce,
            "code_challenge": challenge.decode(), "code_challenge_method": "S256",
            "prompt": "select_account",
        })
        return f"{AUTH_URL}?{query}", state

    def finish(self, state: str, browser_state: str | None, code: str) -> str:
        """Check Google's answer and return the signed-in address."""
        config = self.config()
        if not config or not code or not browser_state \
                or not secrets.compare_digest(state.encode(), browser_state.encode()):
            raise SignInRefused("The sign-in request does not match this browser")
        with self._lock:
            expiry, verifier, nonce, _ = self._pending.pop(state, (0.0, "", "", ""))
        if expiry < time.time():
            raise SignInRefused("The sign-in request expired")
        claims = self._exchange(config, code, verifier)
        if (claims.get("iss") not in ISSUERS or claims.get("aud") != config["client_id"]
                or claims.get("nonce") != nonce or float(claims.get("exp", 0)) < time.time()):
            raise SignInRefused("Google's answer was not meant for this sign-in")
        email = str(claims.get("email", "")).lower()
        if claims.get("email_verified") is not True or email not in allowed(config):
            raise SignInRefused(f"{email or 'An unknown account'} is not allowed", email)
        return email

    def _exchange(self, config: dict, code: str, verifier: str) -> dict:
        """Swap the code for an ID token, directly with Google over verified TLS.

        Because the token comes straight from Google and not through the browser,
        OpenID Connect allows relying on TLS instead of checking its signature.
        """
        body = urllib.parse.urlencode({
            "client_id": config["client_id"], "client_secret": self.box.decrypt(config["secret"]) or "",
            "code": code, "code_verifier": verifier, "grant_type": "authorization_code",
            "redirect_uri": config["url"] + CALLBACK_PATH,
        }).encode()
        try:
            with urllib.request.urlopen(urllib.request.Request(TOKEN_URL, data=body), timeout=15) as reply:
                payload = json.load(reply)["id_token"].split(".")[1]
            return json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
        except (OSError, ValueError, KeyError, IndexError) as exc:
            raise SignInRefused(f"Google could not confirm the sign-in: {exc}") from exc
