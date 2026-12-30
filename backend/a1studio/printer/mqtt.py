"""Local MQTT link to the printer (port 8883, user bblp, TLS)."""
from __future__ import annotations

import json
import logging
import ssl
from typing import Callable

import paho.mqtt.client as mqtt

from .tls import check_serial, printer_context

log = logging.getLogger(__name__)

MessageHandler = Callable[[dict], None]
StatusHandler = Callable[[bool, "str | None"], None]


class MqttLink:
    def __init__(self, host: str, serial: str, access_code: str, *, port: int = 8883,
                 verify_tls: bool = True, use_tls: bool = True):
        self.host, self.port, self.serial = host, port, serial
        self._on_message: MessageHandler = lambda _: None
        self._on_status: StatusHandler = lambda *_: None
        self._client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, clean_session=True)
        self._client.username_pw_set("bblp", access_code)
        if use_tls:
            self._client.tls_set_context(printer_context(verify_tls))
        self._client.reconnect_delay_set(min_delay=1, max_delay=30)
        self._client.on_connect = self._connected
        self._client.on_disconnect = self._disconnected
        self._client.on_connect_fail = self._connect_failed
        self._client.on_message = self._received
        self._use_tls = use_tls
        self._identity_error: str | None = None
        self._refusal: str | None = None

    def start(self, on_message: MessageHandler, on_status: StatusHandler) -> None:
        self._on_message, self._on_status = on_message, on_status
        self._client.connect_async(self.host, self.port, keepalive=30)
        self._client.loop_start()

    def stop(self) -> None:
        self._on_message = lambda _: None
        self._on_status = lambda *_: None
        self._client.disconnect()
        self._client.loop_stop()

    def publish(self, payload: dict) -> bool:
        if not self._client.is_connected() or self._identity_error:
            return False
        info = self._client.publish(f"device/{self.serial}/request", json.dumps(payload), qos=0)
        return info.rc == mqtt.MQTT_ERR_SUCCESS

    def _connected(self, client, _userdata, _flags, reason_code, _properties) -> None:
        if reason_code.is_failure:
            hint = " (check the LAN access code)" if "authori" in str(reason_code).lower() or \
                "password" in str(reason_code).lower() else ""
            self._refusal = f"Printer refused the connection: {reason_code}{hint}"
            self._on_status(False, self._refusal)
            return
        self._refusal = None
        sock = client.socket()
        if self._use_tls and isinstance(sock, ssl.SSLSocket):
            try:
                check_serial(sock, self.serial)
            except ssl.SSLError as exc:
                self._identity_error = str(exc)
                self._on_status(False, self._identity_error)
                client.disconnect()
                return
        self._identity_error = None
        client.subscribe(f"device/{self.serial}/report")
        self._on_status(True, None)

    def _disconnected(self, _client, _userdata, _flags, reason_code, _properties) -> None:
        if self._identity_error or self._refusal:
            # Keep the reason that explains the drop.
            self._on_status(False, self._identity_error or self._refusal)
        else:
            self._on_status(False, f"Connection lost: {reason_code}")

    def _connect_failed(self, _client, _userdata) -> None:
        self._on_status(False, f"Cannot reach {self.host}:{self.port}")

    def _received(self, _client, _userdata, message) -> None:
        try:
            payload = json.loads(message.payload)
        except (ValueError, UnicodeDecodeError):
            log.warning("Ignoring non-JSON report")
            return
        if isinstance(payload, dict):
            self._on_message(payload)
