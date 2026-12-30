"""a1gateway setup | pair | printer | test | discover | run | status"""
from __future__ import annotations

import argparse
import asyncio
import getpass
import json
import logging
import logging.handlers
import ssl
import sys
import urllib.error
import urllib.request

from . import config as configuration
from . import hardware


def pair(settings: dict, server: str, code: str, name: str, ca_file: str | None) -> dict:
    server = configuration.check_server_url(server)
    context = ssl.create_default_context(cafile=ca_file) if server.startswith("https") else None
    body = json.dumps({"code": code, "info": hardware.describe(name)}).encode()
    request = urllib.request.Request(f"{server}/api/gateway/v1/pair", data=body,
                                     headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(request, context=context, timeout=20) as response:
            reply = json.load(response)
    except urllib.error.HTTPError as exc:
        sys.exit(f"Pairing failed: {json.load(exc).get('detail')}")
    except OSError as exc:
        sys.exit(f"Cannot reach {server}: {exc}")
    settings.update(server=server, token=reply["token"], gateway_id=reply["gateway_id"],
                    name=name, ca_file=ca_file)
    configuration.save(settings)
    print(f"Paired as {reply['gateway_id']}.")
    return settings


def ask_printer(settings: dict) -> dict:
    existing = settings.get("printer") or {}

    def ask(label: str, default: str = "") -> str:
        return input(f"{label}{f' [{default}]' if default else ''}: ").strip() or default

    if ask("Search the network for printers? (y/n)", "n").lower() == "y":
        from .discovery import discover

        for item in discover():
            print(f"  found {item['model'] or 'printer'} {item['serial']} at {item['ip']}")
    host = configuration.check_printer_host(ask("Printer IP address", existing.get("host", "")))
    serial = ask("Serial number", existing.get("serial", "")).upper()
    code = getpass.getpass("LAN access code (hidden; Enter keeps the current one): ").strip()
    code = code or existing.get("access_code", "")
    if not (serial.isalnum() and code.isalnum()):
        sys.exit("Serial number and access code must be letters and digits")
    settings["printer"] = {"host": host, "serial": serial, "access_code": code, "verify_tls": True}
    settings.pop("simulate", None)
    configuration.save(settings)
    return settings


def test(settings: dict) -> bool:
    """Read-only check of MQTT, FTPS and the camera."""
    import threading

    from .agent import build_drivers

    link, storage, camera, _ = build_drivers(settings)
    done, outcome = threading.Event(), dict[str, object]()

    def status(connected, error):
        outcome.update(ok=connected, detail=error or "Connected")
        done.set()

    link.start(lambda _: None, status)
    done.wait(10)
    link.stop()
    results = {"MQTT": (outcome.get("ok", False), outcome.get("detail", "Timed out"))}
    try:
        results["FTPS"] = (True, f"{len(storage.list('/'))} entries")
    except Exception as exc:
        results["FTPS"] = (False, str(exc))
    _, frame = camera.next_frame(timeout=8)
    results["Camera"] = (frame is not None, "Receiving frames" if frame else camera.error or "No frame")
    camera.close()
    for name, (ok, detail) in results.items():
        print(f"  {'OK  ' if ok else 'FAIL'} {name}: {detail}")
    return bool(results["MQTT"][0])


def main() -> None:
    parser = argparse.ArgumentParser(prog="a1gateway", description="A1 Studio printer gateway")
    sub = parser.add_subparsers(dest="command", required=True)
    for name in ("setup", "pair"):
        p = sub.add_parser(name)
        p.add_argument("--server", help="A1 Studio address, e.g. http://192.168.1.10:8000")
        p.add_argument("--code", help="pairing code from Printer Connectivity")
        p.add_argument("--name", help="name shown in A1 Studio")
        p.add_argument("--ca-file", help="trust this certificate for a self-signed https server")
    sub.add_parser("printer", help="change the printer IP, serial or access code")
    sub.add_parser("simulate", help="use a simulated printer (for testing)")
    sub.add_parser("test")
    sub.add_parser("discover")
    sub.add_parser("status")
    run = sub.add_parser("run")
    run.add_argument("--log-file", action="store_true", help="also write gateway.log in the settings folder")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    settings = configuration.load()

    if args.command in ("setup", "pair"):
        server = args.server or input(f"A1 Studio address [{settings.get('server', '')}]: ").strip() \
            or settings.get("server", "")
        code = args.code or input("Pairing code: ").strip()
        name = args.name or input("Name for this gateway: ").strip() or "Gateway"
        settings = pair(settings, server, code, name, args.ca_file)
        if args.command == "setup":
            settings = ask_printer(settings)
            test(settings)
    elif args.command == "printer":
        test(ask_printer(settings))
    elif args.command == "simulate":
        configuration.save({**settings, "simulate": True})
        print("Simulation enabled.")
    elif args.command == "test":
        sys.exit(0 if test(settings) else 1)
    elif args.command == "discover":
        from .discovery import discover

        print(json.dumps(discover(), indent=2))
    elif args.command == "status":
        shown = {k: v for k, v in settings.items() if k != "token"}
        if "printer" in shown:
            shown["printer"] = {**shown["printer"], "access_code": "(stored)"}
        print(json.dumps(shown, indent=2))
    else:
        if not settings.get("token"):
            sys.exit("Not paired yet. Run: a1gateway setup")
        if not (settings.get("printer") or settings.get("simulate")):
            sys.exit("No printer configured. Run: a1gateway printer")
        if args.log_file:
            handler = logging.handlers.RotatingFileHandler(
                configuration.home() / "gateway.log", maxBytes=1_000_000, backupCount=3)
            handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
            logging.getLogger().addHandler(handler)
        from .agent import Agent

        async def serve() -> None:
            await Agent(settings).run()

        try:
            asyncio.run(serve())
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
