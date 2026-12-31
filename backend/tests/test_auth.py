import pytest

import time

CREDS = {"username": "admin", "password": "correct-horse-battery"}


def test_setup_once_and_password_is_hashed(authed, services):
    assert authed.post("/api/auth/setup", json=CREDS).status_code == 409
    stored = services.db.one("SELECT password_hash FROM users")["password_hash"]
    assert stored.startswith("$argon2id$") and CREDS["password"] not in stored


def test_weak_password_rejected(client):
    r = client.post("/api/auth/setup", json={"username": "a", "password": "short"})
    assert r.status_code == 422


def test_login_logout(authed, client):
    assert client.get("/api/printer/status").status_code == 200
    assert authed.post("/api/auth/logout").status_code == 200
    assert client.get("/api/printer/status").status_code == 401
    assert client.post("/api/auth/login", json={**CREDS, "password": "wrong-password"}).status_code == 401
    r = client.post("/api/auth/login", json=CREDS)
    assert r.status_code == 200
    cookie = r.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=strict" in cookie
    assert client.get("/api/printer/status").status_code == 200


def test_rate_limit(authed, client):
    for _ in range(5):
        client.post("/api/auth/login", json={**CREDS, "password": "nope-nope-nope"})
    r = client.post("/api/auth/login", json=CREDS)
    assert r.status_code == 429 and int(r.headers["retry-after"]) > 0


def test_session_expiry(authed, services):
    services.db.execute("UPDATE sessions SET expires_at=?", (time.time() - 1,))
    assert authed.get("/api/printer/status").status_code == 401


def test_idle_expiry(authed, services):
    services.db.execute("UPDATE sessions SET last_seen=?", (time.time() - 10**7,))
    assert authed.get("/api/printer/status").status_code == 401


def test_csrf_and_origin(authed):
    assert authed.post("/api/queue/pause", headers={"X-CSRF-Token": "bad"}).status_code == 403
    assert authed.post("/api/queue/pause", headers={"Origin": "http://evil.example"}).status_code == 403
    assert authed.post("/api/queue/pause").status_code == 200


def test_host_header_rebinding(client):
    assert client.get("/api/auth/state", headers={"Host": "evil.example"}).status_code == 421
    assert client.get("/api/auth/state", headers={"Host": "192.168.1.5:8000"}).status_code == 200


def test_change_password(authed, client):
    r = authed.post("/api/auth/password", json={
        "current_password": CREDS["password"], "new_password": "another-long-password"})
    assert r.status_code == 200
    assert client.post("/api/auth/login", json=CREDS).status_code == 401


def test_remote_setup_needs_token(services):
    from fastapi.testclient import TestClient

    from a1studio.app import create_app

    with TestClient(create_app(services, background=False), client=("192.168.1.50", 1)) as c:
        assert c.post("/api/auth/setup", json=CREDS).status_code == 403
        assert c.post("/api/auth/setup", json={**CREDS, "setup_token": services.setup_token}).status_code == 200


def test_every_api_route_requires_auth(client):
    public = {"/api/auth/state", "/api/auth/setup", "/api/auth/login",
              "/api/auth/google/start", "/api/auth/google/callback"}
    checked = 0
    for route in client.app.openapi()["paths"].items():
        path, methods = route
        if path in public or not path.startswith("/api/"):
            continue
        url = path.replace("{file_id}", "1").replace("{plate}", "1").replace("{folder_id}", "1") \
            .replace("{item_id}", "1").replace("{row_id}", "1")
        for method in methods:
            r = client.request(method.upper(), url, json={})
            assert r.status_code in (401, 422), f"{method} {path} -> {r.status_code}"
            assert r.status_code == 401 or method != "get", path
            checked += 1
    assert checked > 50


def test_account_can_be_set_at_the_server(authed, services):
    services.auth.set_admin("new-name", "another-long-password")
    assert services.auth.verify("new-name", "another-long-password")
    assert authed.get("/api/printer/status").status_code == 401  # old sessions ended
    with pytest.raises(ValueError):
        services.auth.set_admin("new-name", "short")


def test_guessing_from_many_addresses_is_limited(authed, services):
    for n in range(20):
        services.auth.failed(f"10.0.0.{n}")
    assert authed.post("/api/auth/login", json=CREDS).status_code == 429


@pytest.mark.parametrize("header", ["X-Forwarded-For", "Forwarded", "CF-Connecting-IP"])
def test_setup_through_a_local_proxy_needs_token(client, header):
    r = client.post("/api/auth/setup", json=CREDS, headers={header: "203.0.113.9"})
    assert r.status_code == 403


def test_https_only_headers(client, services):
    assert "strict-transport-security" not in client.get("/api/auth/state").headers
    services.settings.secure_cookie = True
    assert "max-age" in client.get("/api/auth/state").headers["strict-transport-security"]


def test_other_devices_can_be_signed_out(authed, services):
    other, _ = services.auth.create_session()
    listed = authed.get("/api/auth/sessions").json()
    assert len(listed) == 2 and sum(s["current"] for s in listed) == 1
    assert "token" not in str(listed)
    assert authed.post("/api/auth/sessions/end-others").status_code == 200
    assert services.auth.get_session(other) is None
    assert authed.get("/api/printer/status").status_code == 200
