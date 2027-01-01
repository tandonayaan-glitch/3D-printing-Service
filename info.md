# A1 Studio — handoff document

Read this and [CHANGES.md](CHANGES.md) first, then inspect the repository. **The code is the source of truth**;
fix this file if they disagree.

## A. Overview

- **Purpose:** personal, LAN-only control, monitoring, print queue and colour
  workspace for one **Bambu Lab A1** (not mini, not X1).
- **Stack:** Python 3.10+ / FastAPI / SQLite (WAL) / paho-mqtt; React 19 /
  TypeScript / Tailwind 4 / Vite / three.js. One process serves API, websocket and UI.
- **Flow:** browser → REST + `/api/ws` → services → `PrinterManager` → MQTT 8883,
  FTPS 990, camera 6000 (or a gateway, or the built-in simulator). The browser
  never receives printer credentials. No cloud service is used.

## B. State at 2027-01-01

Everything below runs against the simulator and local stand-ins. **Nothing has
been verified on a real A1, Raspberry Pi, Android phone or ESP32.**

| Area | Status |
|---|---|
| Authentication (Argon2id, sessions, CSRF, rate limits) | Automated tests |
| Direct MQTT / FTPS / camera | Tested against a localhost TLS stand-in only |
| Command messages | Compared with reference source; see RESEARCH.md "Command verification" |
| Temperatures, fan, light, speed, pause/resume/stop, motion, extrude | Simulator |
| M220 / M221 speed and flow %, auto-recovery option, external-spool load | Uncertain |
| Upload, 3MF parsing, library | Tests, including one real Bambu Studio export |
| Queue, repeats, plate confirmation | Simulator |
| Smart Recovery | Simulator scenarios (network, gateway, power, faults) |
| AMS lite slot colour/material, slot mapping | Simulator |
| Paint tool and painted 3MF export | Unit tests; **verified with Bambu Studio 02.09's command-line slicer**; app window not tried |
| Redesigned UI (17 pages) | Browser walkthrough at 1440, 1024, 390 px, light and dark |
| Interactive simulator | Automated tests and browser walkthrough |
| 3D printer and AMS lite models (`printerModel.ts`) | Looked at in headless Chromium (software WebGL), dark, light, phone; not on a real GPU or phone |
| Messages: one confirmation with ×count; errors and warnings separate | Browser check in the demo |
| Sync, preheat/cool down, park moves, AMS controls (`sync.py`, `control.py`) | Simulator; commands unverified on hardware |
| AMS lite page, live view (`pages/Ams.tsx`, `pages/Live.tsx`) | Browser walkthrough on the simulator |
| Printer search (`discovery.py`, UDP 2021) | Unit tests with a local packet; **not tried with a real A1** |
| Self-test of every control (`selftest.py`) | Automated tests and walkthrough |
| Bed clearing (`eject.py`) | Unit tests and simulator only; **never run on a real A1** |
| Park after every print (`jobs.py`) | Simulator only; **never run on a real A1** |
| Linux gateway | Installed, paired and driven on x86 with a simulated printer |
| Termux gateway | Same agent; installer never run on Android |
| ESP32-S3 | Compiles (IDF 5.4); allowlist host-tested; never run |

### Test results (last run)

| Check | Result |
|---|---|
| `pytest` (Linux, with `CJSON_DIR`) | 294 passed |
| `npm test` (vitest) | 21 passed |
| `npm run typecheck`, `npm run lint` (oxlint), `npm run build` | clean |
| `mypy`, `ruff check .` | clean |
| `tools/e2e.sh` (Linux; not on Windows) | all workflows OK, 0 layout problems, 0 page errors, 0 external requests |
| `tools/verify_with_bambu_studio.sh` | painted project sliced in two colours and read back (not re-run since) |
| `server/linux/install.sh` on a fresh clone, with and without Node | worked on x86; never on a Pi |
| `idf.py build` (ESP32-S3) | built, no warnings |
| `npm audit`, `pip-audit` | no known vulnerabilities |

## C. Architecture

```
install.py / run.py          one-command setup and launcher
backend/a1studio/
  __main__.py app.py         CLI; app factory, security headers, websocket, SPA
  config.py db.py            env settings; schema + migrations (user_version)
  security.py                Argon2id, sessions, rate limit, Fernet secret box
  services.py                wiring, printer config, connection switching, background loop
  control.py                 EVERY physical action and its interlocks
  gcode_safety.py            console allowlist
  jobs.py checks.py          print submission, queue engine, compatibility checks
  library.py threemf.py      file store; safe 3MF parsing
  toolpath.py sample.py      preview paths; the simulator's sample file
  monitor.py recovery.py     print tracking and alerts; interruption state machine
  api/                       auth, printer, library, inventory, gateway, simulator
  printer/                   state, commands, protocol (allowlist), mqtt, ftps,
                             camera, tls, manager, simulator, filaments
  gatewayhub/                pairing, live sessions, printer adapters
gateway/a1gateway/           Linux/Termux agent (reuses backend/a1studio/printer;
                             must import only gateway/requirements.txt, tested)
gateway/esp32/               ESP-IDF firmware; policy.c is its allowlist
frontend/src/
  App.tsx shell/             layout, sidebar, top bar, command menu, simulator panel
  components/ lib/           design system, charts, notices; Printer3D (lazy) with
                             printerModel.ts (three.js) and SVG fallback (PrinterArt, AmsLite)
  pages/                     one file per page
  studio/                    paint tool, 3MF read/write, preview, AMS panel
frontend/tests e2e demo      vitest; Playwright walkthrough; single-file demo
tools/                       e2e.sh, Bambu Studio verification
```

**API** (session required; writes need `X-CSRF-Token`): `/api/auth/*`,
`/api/printer/*`, `/api/control/*`, `/api/motion/*`, `/api/filament/*`,
`/api/storage`, `/api/camera/*`, `/api/console/*`, `/api/files*` (including
`/plates/{n}/toolpath`), `/api/folders*`, `/api/print/*`, `/api/queue*`,
`/api/plate/clear`, `/api/history|events|temperatures|analytics`,
`/api/nozzles|spools|maintenance|presets`, `/api/recovery*`, `/api/gateways*`,
`/api/sim*` (refused unless the current link is the simulator), `/api/ws`;
gateways use `/api/gateway/v1/*` with tokens.

## Safety invariants (do not weaken)

1. A print starts only with a confirmed-clear plate; sending consumes it.
   Exception the owner asked for (2027-01-01): a queue item ticked `auto_next`
   marks the plate clear after its own copy succeeds, without interruption,
   and its copies (the first included) start without confirmation unless a
   finished or failed print is known to have left a part (`part_on_plate`).
2. A restart or reconnect clears plate confirmation. A restart or any change of
   connection pauses the queue. Confirming the plate needs a live connection.
3. The print record is written before the command is sent; nothing is resent.
4. Failure, cancel or unknown outcome pauses the queue.
5. No motion during a print; cold extrusion blocked; unknown telemetry is shown
   as unknown, never zero.
6. Console G-code is allowlisted; G92 may only reset E; each line's risk brings
   its own interlocks.
7. Never run real prints, heating or motion without the owner's explicit permission.
8. Gateways never queue, replay or retry commands.
9. Recovery never re-sends a print; auto-resume needs the setting AND an
   approved code, never for hardware, filament or deliberate pauses.
10. A job queued in the simulator never runs on hardware, and the reverse. The
    sample file is refused for any real link. No made-up readings are shown
    outside the simulator.

## D. History

1. Core application, safety review, installer, gateways, Smart Recovery.
2. Colour Studio and AMS lite.
3. Pre-hardware audit: G92 and mixed motion/extrusion console holes, stale plate
   clearance, chunked body limit, ESP32 URL check, and a paint export that
   discarded the 3MF's structure (rewritten to change only paint).
4. Simulator, complete interface redesign, end-to-end walkthrough, independent
   review (simulator queue reaching hardware; offline shown as sample data;
   partial paint surviving a repaint). All fixed with tests.
5. At the owner's request: rounder interface; `run.py --set-account`; private
   remote access documented (Tailscale); Sync button, preheat/cool down, park
   moves and AMS controls; 3D printer and AMS lite modelled after photos the
   owner sent (own geometry, no logos, photos not in the repository);
   non-stacking messages.

6. First run on Windows 11: deleting a library file failed (stored files are
   read-only), fixed; the FTPS test stand-in looped on Windows, fixed in the test
   only. Added a sign-in limit across all addresses, setup-token requirement
   behind a local proxy, HSTS when `A1STUDIO_SECURE_COOKIE=1`.

7. Optional Google-only sign-in for one address (`google.py`,
   `run.py --set-google` / `--disable-google`). Tested with Google replaced, and
   the owner signed in with real keys. The allowed address stays in the local
   database: never commit it.

8. Dashboard 3D view can play back a sliced file (`lib/playback.ts`,
   `components/PrintPlayer.tsx`): scrub, play, 0.5-16x. Display only. Google
   sign-in screen restyled. Real Google sign-in worked on 2026-12-31.
- Asked about, not built: an estimated X/Y/Z position after homing, stored by the
  server (no ESP32 needed; it cannot sense position). Label it as an estimate.

- Owner chose a free public address (Tailscale Funnel, Google sign-in only).
  Not set up: the current PC's network blocks Tailscale. Do it on a personal,
  always-on computer at home, then add that https address as a Google redirect
  URI and run `run.py --set-google` again.

9. Sign-in log (`login_attempts` table, Settings > Account): IP, account, method,
   result and browser; never the password. Forwarding headers are believed only
   from a proxy on the same computer. Sign-in screen no longer hints who may enter.

10. Public demo (made-up data, no server) at
    https://tandonayaan-glitch.github.io/printing/, served from the
    `gh-pages` branch. Rebuild with `python frontend/demo/build.py`; it does not
    update by itself.

11. Motion page: drag-to-move diagram (`DragPrinter.tsx`, one bounded jog per
    drag, same interlocks; tried on the simulator only) and a panel of every
    reading. Settings > Account lists signed-in devices and can sign out others.
    The public demo was rebuilt with these.
- The repository was renamed to `printing` (was `3D-printing-Service`).

12. AMS prints started by A1 Studio switch the printer's auto refill on first
    (setting `auto_refill`, follows the Filament page switch). Unverified on a
    real A1. Owner: never pause on runout unless continuing risks damage.

13. Failed uploads are retried (3 tries; nothing is started by an upload).
    Pauses and faults now show fix-it steps (`recovery.FIXES`, general advice,
    not checked on a real A1). Print commands are still never resent.

14. Tracked position (`position.py`): set by the diagram's Home button (G28 then
    centre), jogs, absolute moves and the last moves of a finished studio print;
    forgotten on anything else. Never measured; unverified on a real A1. No
    ESP32 is used for it.

15. Maintenance reminders can count real prints: plate wash every 10, nozzle
    check every 30. Lead screws every 90 days is Bambu's figure; the rest are
    our estimates.

16. AMS lite and Live view pages, printer search, self-test, fuller analytics,
    more simulator scenarios, `needed/needed.md`. Removed the sample dashboard.
    The paint tool edits colours in the 3MF, not G-code: the slicer makes G-code
    on the owner's computer, so no cloud server is needed.

17. Motion drawing in perspective with full-travel jogs. Bed clearing
    (`eject.py`): the owner was told the damage risk (2027-01-01) and chose
    "test first". Keep the locks. It is not chained into the queue: the app
    cannot see whether the part came off. Owner asked for it to start the next
    print; told that needs their explicit acceptance of printing into a stuck part.

18. Several Google accounts (owner asked for two, sharing one dashboard; the
    addresses are entered on the owner's computer, never committed), touch and
    home-screen support, shorter dashboard, queue time fix.

19. Merged into `main`, which is now where work happens. `commands.md` (all
    devices, Pi Zero 2 W, public access with Funnel). After every finished print
    the head parks at X 0, Y 255, Z 200; no bed clear (the owner's G-code removes
    the part). Scrollable phone taskbar, folding menu, spacing fixes, realistic
    simulator mode.

## Owner preferences and decisions

- Wants a modern, rounded, colourful look and realistic A1 + **AMS lite** drawings.
- Messages must not pile up over the screen.
- Asked for a public address with a built-in login. Not done: the app needs a
  computer on the printer's network, the repository is **public** (no account or
  password may be committed), and a guessable password on the internet could let
  a stranger heat the printer. Offered Tailscale and `--set-account` instead.
- A private demo page (sample data, single HTML file) is kept up to date with
  `python3 frontend/demo/build.py`; it is private to the owner's Claude account.

- On 2027-01-01 the owner asked to reach the app from anywhere, including devices
  they do not own, and accepted that. Use Funnel with Google sign-in only.

## E. Next steps

- **Exact next task:** the owner runs HARDWARE_TESTING.md on the real A1; fix
  what differs. Likely places: `printer/commands.py` (external-spool load, auto
  recovery, `extrusion_cali_sel`), `control.py`, `printer/ftps.py`, `recovery.py`.
- Then: flash the ESP32; try the Termux installer on the phone (ask about the
  owner's existing Termux setup first); open a painted 3MF in the Bambu Studio app.
- Ideas not started: server-side paint projects, OrcaSlicer export check,
  a view-only account.

## F. Run

```bash
python3 install.py --dev
```

```bash
python3 run.py
```

`--lan` to allow other devices; `--tls-cert`/`--tls-key` for HTTPS. Simulation:
Dashboard → **Start simulator**, then **Scenarios** in the yellow bar. Gateway
commands are in README.md.

```bash
cd backend && ../.venv/bin/python -m pytest
```

```bash
cd frontend && npm run check
```

ESP32 offline build: `ESP_PROTOCOLS_PATH=<esp-protocols> IDF_COMPONENT_MANAGER=0 idf.py build`.
ESP32 allowlist test: `CJSON_DIR=$IDF_PATH/components/json/cJSON pytest`.

## G. Rules for the next AI session

1. Read this file. 2. Inspect the repository and run the tests. 3. Verify the
status table. 4. Continue from section E. 5. Do not rebuild working features.
6. Update this file before ending. 7. Work on `main` (owner's request,
2027-01-01). Other chats push too: pull first, never force-push. No deploy unless
asked; never commit secrets, passwords, email addresses or `data/`.
