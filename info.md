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

About **85 %** of the requested software exists and passes in simulation.
**0 % is verified on real hardware.**

| Area | Status |
|---|---|
| Authentication (Argon2id, sessions, CSRF, rate limit) | TESTED IN SIMULATION |
| MQTT / FTPS / camera transports | TESTED against a localhost TLS stand-in; not on a real A1 |
| Temperatures, fan, light, speed modes, pause/resume/stop | TESTED IN SIMULATION |
| Custom speed % (M220), flow % (M221) | IMPLEMENTED, experimental |
| XYZ jog, exact and absolute moves, homing | TESTED IN SIMULATION |
| Continuous jogging, position display | UNSUPPORTED (by design; A1 reports no position) |
| Extrude / retract / purge | TESTED IN SIMULATION |
| Load / unload, calibration, skip objects, print options | IMPLEMENTED (payloads unverified on A1) |
| Nozzle profiles, spools, maintenance, presets | TESTED IN SIMULATION (basic) |
| 3MF upload, parsing, library | TESTED with synthetic archives only |
| Queue, repeats, infinite, plate confirmation | TESTED IN SIMULATION |
| Monitoring, charts, history, analytics, notifications | TESTED IN SIMULATION |
| Browser notifications from other LAN devices | PARTIALLY SUPPORTED (needs HTTPS) |
| Advanced console with G-code allowlist | TESTED IN SIMULATION |
| Printer storage browse/delete | IMPLEMENTED |
| AMS mapping | IMPLEMENTED, unverified |
| Bed ejection / plate changer | NOT STARTED (research only) |
| HTTPS built into the server | NOT STARTED |
| Frontend automated tests | NOT STARTED (one manual Playwright run passed) |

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
backend/tests/               pytest; fake_printer.py is a TLS MQTT/camera stand-in
frontend/src/                App.tsx, lib/, components/, pages/
```

**Tables:** users, sessions, settings, folders, files, queue, prints, temps,
events, commands, nozzles, spools, maintenance, presets.

**API** (all need a session; writes need `X-CSRF-Token`): `/api/auth/*`,
`/api/printer/*`, `/api/control/*`, `/api/motion/*`, `/api/filament/*`,
`/api/storage`, `/api/camera/{stream,snapshot}`, `/api/console/*`, `/api/files*`,
`/api/folders*`, `/api/print/{preflight,start}`, `/api/queue*`,
`/api/plate/clear`, `/api/history`, `/api/events`, `/api/temperatures`,
`/api/analytics`, `/api/nozzles|spools|maintenance|presets`, `/api/ws`.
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
7. Never run real prints, heating or motion without the owner's explicit permission.

## D. History and decisions

- Session 1: built everything above from an empty repository.
- Protocol facts, verified-vs-assumed commands and rejected approaches: RESEARCH.md.
- Bugs fixed during testing: console sent comments with the command; MQTT refusal
  reason was overwritten by the disconnect message; `run.py` left an orphan server.
- Known limitations: one printer, one administrator; plain HTTP; custom speed and
  flow are not reported back by the printer; only one move can be queued and it
  cannot be cancelled; print history for jobs started elsewhere has no file link.

## E. Next steps

- **Last completed milestone:** stages 1–8 in simulation, browser walkthrough,
  one-command install.
- **Exact next task:** the owner runs HARDWARE_TESTING.md on the real A1. Fix
  whatever differs (most likely: move directions, `project_file` URL, external
  spool load/unload, FTPS behaviour). Files: `printer/commands.py`, `control.py`,
  `printer/ftps.py`.
- **Then:** test with a real Bambu Studio and OrcaSlicer export (`threemf.py`);
  optional built-in HTTPS; frontend tests; review OrcaSlicer/OctoPrint/FlowQ and
  the official wiki (RESEARCH.md "Not yet reviewed").
- **Blockers:** no physical printer in the development environment.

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
