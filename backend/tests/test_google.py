"""Google-only sign-in. Google itself is replaced; nothing leaves this computer."""
import time
from urllib.parse import parse_qs, urlsplit

import pytest

from a1studio.google import CALLBACK_PATH

CLIENT = "123.apps.googleusercontent.com"
ALLOWED = "owner@example.org"
HOST = {"Host": "localhost:8000"}


@pytest.fixture
def google(services, monkeypatch):
    services.google.save(CLIENT, "test-secret", ALLOWED, "http://localhost:8000")
    claims = {"iss": "https://accounts.google.com", "aud": CLIENT, "email": ALLOWED,
              "email_verified": True}
    monkeypatch.setattr(services.google, "_exchange", lambda config, code, verifier: dict(claims))
    return claims


def sign_in(client, claims, **changes):
    start = client.get("/api/auth/google/start", headers=HOST, follow_redirects=False)
    query = parse_qs(urlsplit(start.headers["location"]).query)
    assert query["redirect_uri"] == ["http://localhost:8000" + CALLBACK_PATH]
    assert query["code_challenge_method"] == ["S256"]
    claims.update({"nonce": query["nonce"][0], "exp": time.time() + 60, **changes})
    return client.get(CALLBACK_PATH, params={"state": query["state"][0], "code": "c"},
                      headers=HOST, follow_redirects=False)


def test_the_allowed_account_gets_in(client, google):
    assert sign_in(client, google).headers["location"] == "/"
    state = client.get("/api/auth/state").json()
    assert state["authenticated"] and state["username"] == ALLOWED and state["google"]
    assert client.get("/api/printer/status").status_code == 200


@pytest.mark.parametrize("changes", [
    {"email": "someone@example.org"}, {"email_verified": False}, {"aud": "another-app"},
    {"iss": "https://evil.example"}, {"nonce": "replayed"}, {"exp": 1},
])
def test_everyone_else_is_refused(client, google, changes):
    assert sign_in(client, google, **changes).headers["location"] == "/?signin=refused"
    assert client.get("/api/printer/status").status_code == 401


def test_a_callback_from_another_browser_is_refused(client, google, services):
    _, state = services.google.start()
    r = client.get(CALLBACK_PATH, params={"state": state, "code": "c"}, follow_redirects=False)
    assert r.headers["location"] == "/?signin=refused"


def test_passwords_are_switched_off(authed, services):
    services.google.save(CLIENT, "test-secret", ALLOWED, "http://localhost:8000")
    assert authed.get("/api/printer/status").status_code == 401  # old sessions ended
    body = {"username": "admin", "password": "correct-horse-battery"}
    assert authed.post("/api/auth/login", json=body).status_code == 403
    assert authed.post("/api/auth/setup", json=body).status_code == 403
    services.google.remove()
    assert authed.post("/api/auth/login", json=body).status_code == 200


def test_a_domain_must_use_https(services):
    with pytest.raises(ValueError):
        services.google.save(CLIENT, "s", ALLOWED, "http://printer.example.org")
    services.google.save(CLIENT, "s", ALLOWED, "https://printer.example.org")
    assert services.https() and "printer.example.org" in services.allowed_hosts()
    assert "test-secret" not in str(services.google.config())


def test_every_attempt_is_listed_with_its_address(client, google, services):
    sign_in(client, google, email="stranger@example.org")
    sign_in(client, google, email=ALLOWED)
    client.post("/api/auth/login", json={"username": "admin", "password": "guess-guess-guess"},
                headers={"X-Forwarded-For": "1.2.3.4, 203.0.113.9", "User-Agent": "curl"})
    log = client.get("/api/auth/attempts").json()
    assert [(a["account"], a["method"], a["success"]) for a in log["recent"]] == [
        ("admin", "password", 0), (ALLOWED, "google", 1), ("stranger@example.org", "google", 0)]
    assert log["recent"][0]["ip"] == "203.0.113.9"  # the proxy's entry, not the visitor's claim
    assert {d["ip"]: d["failed"] for d in log["devices"]} == {"203.0.113.9": 1, "127.0.0.1": 1}
    assert "guess-guess-guess" not in str(log)


def test_the_list_needs_sign_in_and_ignores_forged_headers_from_outside(services):
    from fastapi.testclient import TestClient

    from a1studio.app import create_app

    with TestClient(create_app(services, background=False), client=("192.168.1.50", 1)) as c:
        assert c.get("/api/auth/attempts").status_code == 401
        c.post("/api/auth/login", json={"username": "x", "password": "y"},
               headers={"X-Forwarded-For": "8.8.8.8"})
        assert services.auth.attempts()["recent"][0]["ip"] == "192.168.1.50"


def test_switching_google_off_does_not_open_setup_to_strangers(services):
    from fastapi.testclient import TestClient

    from a1studio.app import create_app

    services.google.save(CLIENT, "test-secret", ALLOWED, "http://localhost:8000")
    services.setup_token = None  # as when the server started with Google on
    services.google.remove()     # --disable-google while it keeps running
    body = {"username": "stranger", "password": "long-enough-password"}
    with TestClient(create_app(services, background=False), client=("192.168.1.50", 1)) as c:
        for token in (None, ""):
            assert c.post("/api/auth/setup", json={**body, "setup_token": token}).status_code == 403


def test_two_accounts_can_be_allowed(client, google, services):
    services.google.save(CLIENT, "test-secret", f"{ALLOWED}, Second@example.org", "http://localhost:8000")
    for email in (ALLOWED, "second@example.org"):
        assert sign_in(client, google, email=email).headers["location"] == "/"
    assert sign_in(client, google, email="third@example.org").headers["location"] == "/?signin=refused"


@pytest.mark.parametrize("email", ["first@example.org", "second@example.net"])
def test_each_listed_account_gets_in_and_shares_the_data(client, services, monkeypatch, email):
    services.google.save(CLIENT, "test-secret", "First@Example.org, second@example.net", "http://localhost:8000")
    claims = {"iss": "https://accounts.google.com", "aud": CLIENT, "email": email, "email_verified": True}
    monkeypatch.setattr(services.google, "_exchange", lambda config, code, verifier: dict(claims))
    assert sign_in(client, claims).headers["location"] == "/"
    assert client.get("/api/auth/state").json()["username"] == email
    assert [s["account"] for s in client.get("/api/auth/sessions").json()] == [email]
    assert sign_in(client, claims, email="third@example.org").headers["location"] == "/?signin=refused"


def test_settings_from_an_older_version_still_work(services):
    from a1studio.google import allowed
    assert allowed({"email": "old@example.org"}) == ["old@example.org"]


@pytest.mark.parametrize("bad", ["", "nobody", "a@b", "@example.org", " ".join(f"u{n}@example.org" for n in range(6))])
def test_bad_address_lists_are_refused(services, bad):
    with pytest.raises(ValueError):
        services.google.save(CLIENT, "test-secret", bad, "http://localhost:8000")


def test_one_visitor_cannot_push_out_anothers_sign_in(services, google):
    _, mine = services.google.start("198.51.100.1")
    for _ in range(500):
        services.google.start("203.0.113.9")
    assert mine in services.google._pending and len(services.google._pending) == 6
