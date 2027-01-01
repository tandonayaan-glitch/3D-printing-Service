"""python -m a1studio [--lan] [--port N]"""
from __future__ import annotations

import argparse
import getpass
import sys

import uvicorn

from .app import create_app
from .config import Settings
from .services import Services


def main() -> None:
    settings = Settings()
    parser = argparse.ArgumentParser(prog="a1studio")
    parser.add_argument("--host", default=settings.host, help="address to listen on")
    parser.add_argument("--lan", action="store_true",
                        help="listen on all interfaces so other devices on your network can connect")
    parser.add_argument("--port", type=int, default=settings.port)
    parser.add_argument("--reset-password", action="store_true",
                        help="set a new administrator password from this computer")
    parser.add_argument("--set-account", action="store_true",
                        help="create or replace the administrator's username and password")
    parser.add_argument("--set-google", action="store_true",
                        help="allow only chosen Google accounts to sign in (switches passwords off)")
    parser.add_argument("--disable-google", action="store_true",
                        help="switch Google sign-in off and use the username and password again")
    parser.add_argument("--tls-cert", help="serve HTTPS with this certificate (PEM)")
    parser.add_argument("--tls-key", help="private key for --tls-cert")
    args = parser.parse_args()
    host = "0.0.0.0" if args.lan else args.host
    services = Services(settings)

    if args.reset_password:
        from .security import _hasher
        password = getpass.getpass("New password: ")
        try:
            services.auth.check_password_policy(password)
        except ValueError as exc:
            sys.exit(str(exc))
        services.db.execute("UPDATE users SET password_hash=?", (_hasher.hash(password),))
        services.db.execute("DELETE FROM sessions")
        services.close()
        print("Password updated.")
        return

    if args.set_account:
        username = input("Username: ")
        password = getpass.getpass("Password (hidden): ")
        if getpass.getpass("Repeat password: ") != password:
            sys.exit("Passwords do not match")
        try:
            services.auth.set_admin(username, password)
        except ValueError as exc:
            sys.exit(str(exc))
        services.close()
        print("Account saved. Other sessions were signed out.")
        return

    if args.set_google:
        try:
            redirect = services.google.save(
                input("Google client ID: "), getpass.getpass("Google client secret (hidden): "),
                input("Email addresses allowed in (separate with commas): "),
                input("Address you open A1 Studio at [http://localhost:8000]: ") or "http://localhost:8000",
            )
        except ValueError as exc:
            sys.exit(str(exc))
        services.close()
        print(f"Google sign-in is on; passwords are off. Authorised redirect URI in Google: {redirect}")
        return

    if args.disable_google:
        services.google.remove()
        services.close()
        print("Google sign-in is off. Sign in with the username and password.")
        return

    print(f"A1 Studio on http://{'<this computer>' if host == '0.0.0.0' else host}:{args.port}")
    if services.setup_token:
        print(f"First run. Setup from another device needs this token: {services.setup_token}")
    if host == "0.0.0.0":
        print("Listening on the local network. Never port-forward this to the internet.")
    # proxy_headers off: client addresses are used for rate limiting and setup.
    uvicorn.run(create_app(services), host=host, port=args.port, proxy_headers=False,
                ssl_certfile=args.tls_cert, ssl_keyfile=args.tls_key)


if __name__ == "__main__":
    main()
