# Gateway architecture

```
Browser ── A1 Studio (server) ◄── outbound websocket ── Gateway ── LAN ── Bambu A1
                   └───────────── Direct LAN (no gateway) ─────────────────┘
```

The gateway always **dials out**. It opens no ports, so nothing needs forwarding
and the printer is never exposed.

## Design
- A1 Studio keeps all logic: interlocks, queue, history. A gateway is only a
  transport. `GatewayLink/Storage/Camera` implement the same interface as the
  direct MQTT/FTPS/camera classes, so the UI and control code are unchanged.
- Protocol code exists once (`backend/a1studio/printer`), used by the server and
  the Linux/Termux gateway. The ESP32 has its own C implementation of the same
  contract.
- The printer's access code is stored **on the gateway only**.

## API, version 1

Device side (`/api/gateway/v1`):

| Call | Purpose |
|---|---|
| `POST /pair {code, info}` | one-time code → `{gateway_id, token, protocol}` |
| `GET/PUT /files/{ticket}` | single-purpose file transfer (bearer token too) |
| `WS /connect` | `Authorization: Bearer <token>` |

Gateway → server messages: `hello` / `heartbeat` / `capabilities`
(`info`, `capabilities`, `printer{connected,error,serial}`, `uptime`,
`simulated`), `report{payload}` (raw printer JSON), `ack{id,ok,error}`,
`result{id,ok,data,error}`, binary frames = camera JPEG.

Server → gateway: `publish{id,payload}`, `refresh`, `storage{id,op,...}`
(`upload`, `list`, `delete`, `download`), `camera{on}`, `ping{id}`, `logs{id}`.

Administrator side (browser session + CSRF), `/api/gateways`: list,
`pairing-code`, `direct`, `{id}/select|test|logs|disconnect`, rename (`PATCH`),
remove (`DELETE`, revokes the token).

## Capabilities
`telemetry, temperature_control, fan_control, light_control, speed_control,
print_control, xyz_movement, extruder, filament_change, calibration,
print_options, console_gcode, print_start, file_upload, file_storage, camera`

Each is `{available, reason}`. The Linux gateway **probes** FTPS and the camera
and turns controls off when the printer reports Developer Mode off. The server
refuses anything unavailable (with the reason) and the UI disables it.

| Feature | Direct | Linux / Pi | Termux | ESP32-S3 |
|---|---|---|---|---|
| Telemetry, temperatures, fan, light, speed | yes | yes | yes | yes |
| Pause/resume/stop, motion, extruder | yes | yes | yes | yes |
| Upload and start prints, queue | yes | yes | yes | **no** |
| Printer storage, camera | yes | yes | yes | **no** |
| Console G-code | yes | yes | yes | **no** |

## No duplicates, no surprises
Commands are never queued for an absent gateway, never retried, and carry ids
the gateway accepts once. Nothing buffered is replayed after reconnecting.
Changing gateway is blocked while a print is being started. There is **no
automatic failover**: the UI offers to switch when the current one is offline.

## Security
Single-use 10-minute pairing codes (rate limited); 256-bit tokens, stored hashed
on the server and in a `0600` file on the gateway; removal revokes immediately;
allowlisted requests checked on both ends; no shell or file-path access.
Plain `http` is accepted only to a private address. For HTTPS start A1 Studio
with `--tls-cert/--tls-key` (self-signed: give the gateway `--ca-file`).

## Install: Linux / Raspberry Pi

```bash
git clone <this repository> && cd 3D-printing-Service && bash gateway/linux/install.sh
```

```bash
~/.local/bin/a1gateway setup
```

```bash
systemctl --user start a1gateway
```

Logs: `journalctl --user -u a1gateway -f`. Update: `git pull`, re-run
`install.sh`. Remove: `bash gateway/linux/uninstall.sh`.

## Install: Android Termux
Install Termux from F-Droid or GitHub, then:

```bash
pkg install -y git && git clone <this repository> && cd 3D-printing-Service && bash gateway/termux/install.sh
```

```bash
a1gateway setup
```

```bash
a1gateway-start
```

It writes only to `~/.a1studio-gateway`, `$PREFIX/bin/a1gateway*` and
`~/.termux/boot/a1gateway`; your existing setup is not touched. Android may still
kill background apps: disable battery optimisation for Termux and keep its
notification. Start-on-boot needs the Termux:Boot app.

## ESP32-S3
See [gateway/esp32/README.md](gateway/esp32/README.md).

## Hardware and cost (India)
Prices are seller listings seen on 2026-12-30 searches; dates of capture vary and
stock changes, so check before buying. Power figures are rough typical values,
not measurements.

| Device | Approx. price | RAM / storage | Network | Power | A1 support |
|---|---|---|---|---|---|
| Your Android phone (Termux) | ₹0 | plenty | Wi-Fi | battery/charger | full |
| ESP32 (no PSRAM) | — | 520 KB / 4 MB | 2.4 GHz | <1 W | not supported |
| ESP32-S3 N16R8 | ₹600–850 | 512 KB + 8 MB / 16 MB | 2.4 GHz | <1 W | telemetry + controls |
| Raspberry Pi Zero 2 W | ₹2,100–2,400 + SD card, PSU | 512 MB / SD | 2.4 GHz | 1–2 W | full (expected, untested) |
| Raspberry Pi 3B+ | ₹3,500–5,000 | 1 GB / SD | dual-band, Ethernet | 2–5 W | full (expected) |
| Raspberry Pi 4 / 5 | ₹4,500 to over ₹10,000 | 1–16 GB | dual-band, Ethernet | 3–8 W | more than needed |
| Used thin client | ₹3,000–6,000 | 4–8 GB / SSD | Ethernet | 5–15 W | full |
| Used mini PC | ₹8,000–18,000 | 8 GB+ | Ethernet/Wi-Fi | 6–20 W | more than needed |
| Cheap ARM boards (Orange Pi etc.) | not researched | | | | should work if Python ≥3.10 |

**Recommendation:** use the phone you already have. If you want a dedicated box
with every feature, a Pi Zero 2 W. Buy the ESP32-S3 only if monitoring and basic
controls are enough.

Sources: [Robu ESP32-S3](https://robu.in/product/esp32-s3-devkit-esp32-s3-wroom-1-n16r8/),
[Robocraze Zero 2 W](https://robocraze.com/products/raspberry-pi-zero-2-w),
[Robu Zero 2 W](https://robu.in/product/raspberry-pi-zero-2-w/),
[Robocraze Pi price guide](https://robocraze.com/blogs/post/cheapest-raspberry-pi-india),
[TechEnclave used mini PCs](https://techenclave.com/market/price-guide/complete-computer-systems/mini-pcs-nucs-barebones),
[IndiaMART thin clients](https://m.indiamart.com/thinpctechnology/refurbished-thin-clients.html).

## Status

| Gateway | Implemented | Simulated | Real gateway hardware | Real A1 |
|---|---|---|---|---|
| Linux / Pi | yes | yes (x86, end to end) | no | no |
| Termux | yes (same agent) | installer only syntax-checked | no | no |
| ESP32-S3 | yes | allowlist only; firmware compiles | no | no |

## Troubleshooting
- *Offline*: check the server address, that A1 Studio runs with `--lan`, and
  `a1gateway status`. A revoked token needs pairing again.
- *Printer not connected*: `a1gateway test`; check LAN Only + Developer Mode.
- *Feature greyed out*: the reason is shown; see Capabilities on the gateway card.
