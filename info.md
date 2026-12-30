# A1 Studio — AI handoff document

Read this first, then inspect the repository. **The code is the source of truth**;
fix this file if they disagree.

## A. Overview

- **Purpose:** personal, LAN-only control, monitoring and print-queue application
  for one **Bambu Lab A1** (not mini, not X1).
- **Stack:** Python 3.10+ / FastAPI / SQLite (WAL) / paho-mqtt; React 19 /
  TypeScript / Tailwind 4 / Vite. One process serves API, websocket and the built UI.
- **Flow:** browser → REST + `/api/ws` → services → `PrinterManager` → MQTT 8883,
  FTPS 990, camera 6000 (or the in-process simulator). The browser never receives
  printer credentials.

## B. Status (2026-12-30)

Roughly **90 %** of the requested software exists and passes in simulation.
**0 % is verified on real hardware** (no A1, Pi, Android or ESP32 was available).
Skipped or limited items are listed in restrictions.md.

| Area | Status |
|---|---|
| Authentication (Argon2id, sessions, CSRF, rate limit) | TESTED IN SIMULATION |
| Direct MQTT / FTPS / camera | TESTED against a localhost TLS stand-in; not on a real A1 |
| Temperatures, fan, light, speed modes, pause/resume/stop | TESTED IN SIMULATION |
| Custom speed % (M220), flow % (M221) | IMPLEMENTED, experimental |
| XYZ jog, exact/absolute moves, homing, extruder | TESTED IN SIMULATION |
| Position display, continuous jog | UNSUPPORTED |
| Load/unload, calibration, skip objects, print options, AMS mapping | IMPLEMENTED (unverified payloads) |
| 3MF upload, parsing, library | TESTED with synthetic archives only |
| Queue, repeats, plate confirmation | TESTED IN SIMULATION |
| Monitoring, history, analytics, notifications, maintenance, nozzles, spools | TESTED IN SIMULATION |
| Browser notifications from other devices | PARTIALLY SUPPORTED (needs HTTPS) |
| Gateway API v1, pairing, capabilities, connectivity page | TESTED IN SIMULATION |
| Linux/Raspberry Pi gateway | TESTED IN SIMULATION (installer run on x86) |
| Termux gateway | IMPLEMENTED (same agent; installer never run on Android) |
| ESP32-S3 firmware | IMPLEMENTED; compiles with IDF 5.4; allowlist host-tested; NEVER run |
| SSDP printer discovery | IMPLEMENTED, unverified |
| Smart Recovery | TESTED IN SIMULATION |
| AMS lite slot colour/material | TESTED IN SIMULATION |
| Colour Studio: 3D toolpath preview, slot mapping | TESTED IN SIMULATION (synthetic G-code) |
| Paint tool, painted 3MF export | TESTED in browser; never opened in Bambu Studio |
| Docker Compose, gateway self-update, OTA | NOT STARTED (see restrictions.md) |
| Frontend automated tests | NOT STARTED (manual Playwright walkthroughs passed) |

## C. Architecture

```
install.py / run.py          one-command setup and launcher
backend/a1studio/
  __main__.py app.py         CLI; app factory, security headers, websocket, SPA
  config.py db.py            env settings; schema + migrations (user_version)
  security.py                Argon2id, sessions, rate limit, Fernet secret box
  services.py                wiring, printer config, simulator switch, background loop
  control.py                 EVERY physical action and its interlocks
  gcode_safety.py            console allowlist
  jobs.py checks.py          print submission, queue engine, compatibility checks
  library.py threemf.py      file store; safe 3MF parsing
  monitor.py                 print tracking, temps, alerts, maintenance
  api/                       auth, printer (control/console/camera), library, inventory
  printer/                   model facts, state merge, commands, mqtt, ftps,
                             camera, tls (Bambu CA), manager, simulator
  recovery.py                interruption state machine and guarded resume
  gatewayhub/                pairing registry, live sessions, printer adapters
  printer/protocol.py        payload -> capability allowlist (shared with gateway)
backend/tests/               pytest; fake_printer.py is a TLS MQTT/camera stand-in
gateway/a1gateway/           Linux/Termux agent (reuses backend/a1studio/printer)
gateway/linux|termux/        installers
gateway/esp32/               ESP-IDF firmware; policy.c is its allowlist
frontend/src/                App.tsx, lib/, components/, pages/
```

**Tables:** users, sessions, settings, folders, files, queue, prints, temps,
events, commands, nozzles, spools, maintenance, presets, gateways,
recovery_sessions, recovery_events.

**API** (all need a session; writes need `X-CSRF-Token`): `/api/auth/*`,
`/api/printer/*`, `/api/control/*`, `/api/motion/*`, `/api/filament/*`,
`/api/storage`, `/api/camera/{stream,snapshot}`, `/api/console/*`, `/api/files*`,
`/api/folders*`, `/api/print/{preflight,start}`, `/api/queue*`,
`/api/plate/clear`, `/api/history`, `/api/events`, `/api/temperatures`,
`/api/analytics`, `/api/nozzles|spools|maintenance|presets`, `/api/ws`,
`/api/recovery*`, `/api/gateways*`; gateways use `/api/gateway/v1/*` with tokens.

**Colour:** `GET /api/filament/materials`, `POST /api/filament/slot`,
`GET /api/files/{id}/plates/{n}/toolpath` (`toolpath.py`). UI in
`frontend/src/studio/`; three.js is lazy-loaded. Next: open an exported painted
3MF in Bambu Studio; confirm `ams_filament_setting` on a real A1.
Refusals are HTTP 409 with `detail.code` `refused` or `confirm`; the client
resends with `confirm: true` after the user agrees.

**Configuration:** environment variables are listed in README.md. Printer
config is stored in the `settings` table with the access code encrypted by
`data/secret.key`.

## Safety invariants (do not weaken)

1. A print starts only with a confirmed-clear plate; sending consumes it.
2. A restart or reconnect clears plate confirmation; a restart pauses the queue.
3. The print record is written before the command is sent; nothing is resent.
4. Failure, cancel or unknown outcome pauses the queue.
5. No motion during a print; cold extrusion blocked; unknown telemetry is shown
   as unknown, never zero.
6. Console G-code is allowlisted; unknown commands are blocked.
8. Gateways never queue, replay or retry commands.
9. Recovery never re-sends a print; auto-resume needs the setting AND an
   approved code, and never for hardware, filament or deliberate pauses.
7. Never run real prints, heating or motion without the owner's explicit permission.

## D. History and decisions

- Session 1, in order: core application; safety review (10 holes fixed);
  one-command install; gateway system; Smart Recovery; second review (8 fixes).
- Protocol facts and decisions: RESEARCH.md. Gateways: GATEWAY_ARCHITECTURE.md.
- Bugs fixed: stale telemetry trusted after reconnect; console could change modes
  mid-print; manual moves possible while a print was starting; stale job name
  orphaned records; queue changes during upload ignored; orphan server process.
- Limitations: one printer, one administrator; plain HTTP unless `--tls-cert`;
  only one move in flight and it cannot be cancelled.

## E. Next steps

- **Last completed milestone:** gateway system and Smart Recovery.
- **Exact next task:** the owner runs HARDWARE_TESTING.md on the real A1; fix
  what differs (move directions, `project_file` URL, load/unload, FTPS, what
  MQTT shows after power loss). Files: `printer/commands.py`, `control.py`,
  `printer/ftps.py`, `recovery.py`.
- **Then:** real slicer exports; ask the owner about their existing Termux
  workflow; flash the ESP32; frontend tests; built-in certificate generation;
  review OrcaSlicer/OctoPrint/FlowQ.
- **Blockers:** no physical hardware.
- ESP32 offline build: `ESP_PROTOCOLS_PATH=<esp-protocols> IDF_COMPONENT_MANAGER=0 idf.py build`.
  Allowlist test: `CJSON_DIR=$IDF_PATH/components/json/cJSON pytest`.

## F. Setup

```bash
python3 install.py --dev
```

```bash
python3 run.py
```

```bash
cd backend && ../.venv/bin/python -m pytest
```

```bash
cd frontend && npm run build
```

Printer: enable LAN Only + Developer Mode, then Settings → IP, serial, access code.
Never commit `data/`, access codes or passwords.

## G. Rules for the next AI session

1. Read this file. 2. Inspect the repository and run the tests. 3. Verify the
status table. 4. Continue from section E. 5. Do not rebuild working features.
6. Update this file after meaningful changes and before ending. 7. Commit and
push to the working branch; never force-push; never commit secrets.
