"""Wires the application together."""
from __future__ import annotations

import ipaddress
import re
import secrets
import socket
import threading
from urllib.parse import urlsplit

from .config import Settings
from .control import ControlService
from .db import Database
from .errors import Refused
from .gatewayhub.registry import GatewayRegistry
from .google import GoogleSignIn
from .gatewayhub.sessions import GatewayCamera, GatewayLink, GatewayStorage, SessionHub
from .jobs import JobService
from .library import Library
from .monitor import Monitor, seed_maintenance
from .printer.camera import CameraClient
from .printer.ftps import FtpsStorage, StorageError
from .printer.manager import PrinterManager
from .printer.mqtt import MqttLink
from .printer.simulator import SimulatedCamera, SimulatedPrinter, SimulatedStorage
from .recovery import RecoveryService
from .security import AuthService, SecretBox

_SERIAL = re.compile(r"^[A-Z0-9]{10,20}$")
_CODE = re.compile(r"^[A-Za-z0-9]{4,32}$")


def require_lan_host(host: str) -> str:
    """Accept only addresses on the local network."""
    host = host.strip()
    if not re.fullmatch(r"[A-Za-z0-9_.:\-]{1,253}", host):
        raise ValueError("Enter the printer's IP address or local hostname")
    try:
        addresses = {str(info[4][0]) for info in socket.getaddrinfo(host, None)}
    except OSError as exc:
        raise ValueError(f"Cannot resolve {host}: {exc}") from exc
    for text in addresses:
        address = ipaddress.ip_address(text.split("%")[0])
        if not (address.is_private or address.is_link_local) or address.is_multicast or address.is_unspecified:
            raise ValueError(f"{text} is not a local network address")
    return host


class Services:
    def __init__(self, settings: Settings, *, sim_auto: bool = True, sim_speed: float = 60.0):
        self.settings = settings
        self.sim_auto, self.sim_speed = sim_auto, sim_speed
        self.db = Database(settings.data_dir / "a1studio.db")
        self.secrets = SecretBox(settings.data_dir)
        self.auth = AuthService(self.db, settings.session_hours, settings.idle_minutes)
        self.google = GoogleSignIn(self.db, self.secrets)
        self.setup_token = (None if self.auth.is_configured() or self.google.config()
                            else secrets.token_urlsafe(9))
        self.manager = PrinterManager()
        self.library = Library(self.db, settings.data_dir)
        self.control = ControlService(self.manager, self.db)
        self.monitor = Monitor(self.db, self.manager)
        self.jobs = JobService(self.db, self.library, self.manager, self.control, self.monitor)
        self.recovery = RecoveryService(self.db, self.manager, self.monitor, self.control)
        self.recovery.printer_identity = self._printer_identity
        starting = self.control.pending_reason
        self.control.pending_reason = lambda: starting() or self.recovery.pending_reason()
        # Recovery observes first, so it can keep a print record open.
        self.manager.subscribe(self.recovery.handle)
        self.manager.subscribe(self.monitor.handle)
        self._drop_link = False
        self.manager.subscribe(self._connection_policy)
        self.manager.subscribe(self._watch_position)
        self.gateways = GatewayRegistry(self.db)
        self.sessions = SessionHub()
        self._stop = threading.Event()
        seed_maintenance(self.db)
        # A restart invalidates any earlier "plate is clear" and never resumes on its own.
        self.control.set_plate_clear(False)
        self.db.set_setting("park_z", None)  # never move on the strength of an old print
        self.jobs.set_paused(True, "A1 Studio was restarted; review the printer, then resume")
        self.recovery.restarted()

    # -- web address ---------------------------------------------------------
    def allowed_hosts(self) -> str:
        google = self.google.config()
        public = urlsplit(google["url"]).hostname if google else ""
        return f"{self.settings.allowed_hosts},{public}"

    def https(self) -> bool:
        google = self.google.config()
        return self.settings.secure_cookie or bool(google and google["url"].startswith("https:"))

    # -- printer configuration ----------------------------------------------
    def printer_config(self) -> dict:
        config = self.db.get_setting("printer") or {}
        return {
            "configured": bool(config),
            "simulator": bool(config.get("simulator")),
            "host": config.get("host", ""),
            "serial": config.get("serial", ""),
            "verify_tls": config.get("verify_tls", True),
            "has_access_code": bool(config.get("access_code")),
        }

    def _validated(self, host: str, serial: str, access_code: str | None, verify_tls: bool) -> dict:
        existing = self.db.get_setting("printer") or {}
        host = require_lan_host(host)
        serial = serial.strip().upper()
        if not _SERIAL.match(serial):
            raise ValueError("The serial number should be 10-20 letters and digits")
        if not access_code:
            # Reuse the stored code only for the same printer at the same address.
            if existing.get("serial") != serial or existing.get("host") != host:
                raise ValueError("Enter the LAN access code")
            access_code = self.secrets.decrypt(existing.get("access_code", ""))
        if not access_code or not _CODE.match(access_code):
            raise ValueError("The LAN access code should be letters and digits (shown on the printer)")
        return {"host": host, "serial": serial, "access_code": access_code, "verify_tls": verify_tls}

    def save_printer(self, host: str, serial: str, access_code: str | None, verify_tls: bool = True) -> None:
        config = self._validated(host, serial, access_code, verify_tls)
        self._require_switchable()
        self.db.set_setting("connection", None)
        config["access_code"] = self.secrets.encrypt(config["access_code"])
        self.db.set_setting("printer", config)
        # A different printer has to earn bed clearing again.
        self.db.set_setting("eject_allowed", False)
        self.db.set_setting("eject_dry_run", False)
        self.connect()

    def use_simulator(self) -> None:
        self._require_switchable()
        self.db.set_setting("connection", None)
        self.db.set_setting("printer", {"simulator": True})
        self.connect()

    def forget_printer(self) -> None:
        self._require_no_print("remove the printer")
        self.db.execute("DELETE FROM settings WHERE key='printer'")
        self.manager.detach()

    def _require_no_print(self, what: str) -> None:
        if not self.manager.is_simulated and self.monitor.open_print() and self.manager.connected:
            raise Refused(f"Cannot {what} while a print is being tracked")

    def _connection_policy(self, kind: str, data: object) -> None:
        if kind == "connection" and not data and not self.recovery.settings()["auto_reconnect"]:
            self._drop_link = True  # stopped from the background thread, not the link's own

    def _watch_position(self, kind: str, data: object) -> None:
        """Forget the tracked position whenever something else may have moved the printer."""
        if kind == "connection" and not data:
            self.control.position.forget()
        elif kind == "state":
            state = self.manager.state
            if state.is_busy:
                self.control.position.forget()
            homed = state.snapshot()["homed"] or {}
            self.control.position.forget("".join(a for a in "xyz" if homed.get(a) is False))

    def apply_connection_policy(self) -> None:
        if self._drop_link and self.manager.link is not None:
            self.manager.link.stop()
            self.manager.last_error = "Disconnected. Automatic reconnection is off: press Reconnect."
        self._drop_link = False

    def _printer_identity(self) -> tuple[str | None, str | None]:
        gateway = self.selected_gateway()
        if gateway:
            session = self.sessions.online(gateway)
            return (session.printer.get("serial") if session else None), gateway
        return (self.db.get_setting("printer") or {}).get("serial") or "SIMULATED", None

    # -- connection method ---------------------------------------------------
    def selected_gateway(self) -> str | None:
        return (self.db.get_setting("connection") or {}).get("gateway")

    def _require_switchable(self) -> None:
        if self.jobs._pending_reason():
            raise Refused("A print is being started; switch connection once it is running")

    def select_gateway(self, gateway_id: str) -> None:
        self.gateways.get(gateway_id)
        self._require_switchable()
        self.db.set_setting("connection", {"gateway": gateway_id})
        self.connect()

    def select_direct(self) -> None:
        self._require_switchable()
        self.db.set_setting("connection", None)
        if self.db.get_setting("printer"):
            self.connect()
        else:
            self.manager.detach()

    def remove_gateway(self, gateway_id: str) -> None:
        # Revoking access must never be blocked by what the printer is doing.
        selected = self.selected_gateway() == gateway_id
        self.gateways.remove(gateway_id)
        if selected:
            self.db.set_setting("connection", None)
            if self.db.get_setting("printer"):
                self.connect()
            else:
                self.manager.detach()

    def connect(self) -> None:
        self.control.position.forget()
        # Whatever happens to a tracked print while the link is replaced is unseen.
        self.recovery.interrupted("reconnected", "The printer connection was re-established")
        # The queue never carries on by itself across a change of connection.
        self.jobs.set_paused(True, "The printer connection changed; check the printer, then resume")
        gateway_id = self.selected_gateway()
        # A record left open by the simulator must not be attributed to real hardware, or vice versa.
        simulating = not gateway_id and bool((self.db.get_setting("printer") or {}).get("simulator"))
        open_print = self.monitor.open_print()
        if open_print and bool(open_print["simulated"]) != simulating:
            self.monitor.close_unseen(open_print, "The connection changed between the simulator and a printer")
        if gateway_id:
            self.control.set_plate_clear(False)
            link = GatewayLink(self.sessions, gateway_id, self.gateways.get(gateway_id)["name"])
            self.manager.attach(link, GatewayStorage(self.sessions, link, self.settings.data_dir),
                                GatewayCamera(link), simulated=False)
            return
        config = self.db.get_setting("printer")
        if not config:
            return
        self.control.set_plate_clear(False)
        if config.get("simulator"):
            storage = SimulatedStorage(self.settings.data_dir / "simulated_sd")
            simulator = SimulatedPrinter(storage, auto=self.sim_auto, speed=self.sim_speed, file_times=True)
            self.manager.attach(simulator, storage, SimulatedCamera(), simulated=True)
            return
        code = self.secrets.decrypt(config["access_code"])
        if code is None:
            self.db.event("connection", "error", "Stored access code cannot be decrypted; enter it again")
            return
        args = (config["host"], config["serial"], code)
        verify = config.get("verify_tls", True)
        self.manager.attach(
            MqttLink(*args, verify_tls=verify), FtpsStorage(*args, verify_tls=verify),
            CameraClient(*args, verify_tls=verify), simulated=False,
        )

    def test_connection(self, host: str, serial: str, access_code: str | None, verify_tls: bool) -> dict:
        """Read-only probe of MQTT, FTPS and the camera. Sends no printer commands."""
        config = self._validated(host, serial, access_code, verify_tls)
        args = (config["host"], config["serial"], config["access_code"])
        results: dict = {}

        link = MqttLink(*args, verify_tls=verify_tls)
        done, outcome = threading.Event(), {"ok": False, "detail": "Timed out"}

        def status(connected: bool, error: str | None) -> None:
            outcome.update(ok=connected, detail="Connected" if connected else error or "Disconnected")
            done.set()

        link.start(lambda _: None, status)
        done.wait(8)
        results["mqtt"] = dict(outcome)
        link.stop()

        try:
            entries = FtpsStorage(*args, verify_tls=verify_tls, timeout=8).list("/")
            results["ftps"] = {"ok": True, "detail": f"{len(entries)} entries on the card"}
        except StorageError as exc:
            results["ftps"] = {"ok": False, "detail": str(exc)}

        camera = CameraClient(*args, verify_tls=verify_tls)
        _, frame = camera.next_frame(timeout=8)
        results["camera"] = {"ok": frame is not None,
                             "detail": "Receiving frames" if frame else camera.error or "No frame received"}
        camera.close()
        return results

    # -- background ----------------------------------------------------------
    def run_background(self) -> None:
        def loop() -> None:
            count = 0
            while not self._stop.wait(1.0):
                count += 1
                try:
                    self.monitor.check_start_timeout()
                    self.manager.tick()
                    self.recovery.tick()
                    self.apply_connection_policy()
                    self.jobs.tick()
                    if count % 60 == 1:
                        self.monitor.check_maintenance()
                    if count % 3600 == 1:
                        self.monitor.prune()
                except Exception as exc:  # keep the loop alive; record what happened
                    self.db.event("internal", "error", f"Background task failed: {exc}")

        threading.Thread(target=loop, daemon=True, name="a1-background").start()

    def close(self) -> None:
        self._stop.set()
        self.manager.detach()
        self.db.close()
