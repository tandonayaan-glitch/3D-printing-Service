# A1 Studio

A private, LAN-only control centre and print queue for one Bambu Lab A1.

> **Status:** works end to end against the built-in simulator. It has **not yet
> been verified on a physical A1** — follow [HARDWARE_TESTING.md](HARDWARE_TESTING.md)
> before trusting it with the machine.

## Install

Needs Python 3.10+, Node.js 22.12+ (or 20.19+) and git.

```bash
python3 install.py
```

```bash
python3 run.py          # this computer only
python3 run.py --lan    # also phones/tablets on your network
```

Open <http://localhost:8000> and create the administrator account. From another
device, first-time setup also asks for the token printed in the server console.
On Windows use `python` instead of `python3`.

To update: `git pull`, then run `python3 install.py` again.

## Connect the printer

1. On the A1 screen turn on **LAN Only Mode**, then **Developer Mode**
   (firmware 01.05.00.00 or newer). A microSD card must be inserted.
2. In A1 Studio → Settings enter the IP address, serial number and access code,
   press **Test connection**, then **Save and connect**.

No printer handy? Press **Use simulator**.

LAN Only Mode disconnects the printer from Bambu's cloud and Handy app.

## What it does

Live telemetry and camera; bed, nozzle, fan, light and speed control; XYZ jog,
exact moves and homing; extrude, retract, load, unload; sliced `.gcode.3mf`
library with previews; print queue with repeat counts and infinite repeat;
history, analytics, maintenance reminders; a guarded G-code console.

**Colour Studio:** set the colour and material of each AMS lite slot; preview a
sliced plate in 3D and choose which spool prints each colour; paint an STL or
3MF model and save it for slicing in Bambu Studio.

Every copy waits for you to confirm the build plate is clear.

It can reach the printer directly or through a small **gateway** on a Raspberry
Pi, any Linux box, an Android phone (Termux) or an ESP32-S3 — see
[GATEWAY_ARCHITECTURE.md](GATEWAY_ARCHITECTURE.md). **Smart Recovery** tracks
interruptions and guides the printer's own power-loss recovery.

What is deliberately not done or not possible: [restrictions.md](restrictions.md).

A self-contained demo of the interface with fake data (no server, no printer):
`cd frontend && python3 demo/build.py`, then open `demo/dist/a1-studio-demo.html`.

## Keep it private

Never port-forward A1 Studio or the printer to the internet. Traffic between your
browser and A1 Studio is plain HTTP; on a network you do not trust, keep it on
`localhost`, or set `A1STUDIO_SECURE_COOKIE=1` behind your own HTTPS proxy.

## Settings (environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `A1STUDIO_DATA_DIR` | `./data` | database, uploaded files, encryption key |
| `A1STUDIO_HOST` / `A1STUDIO_PORT` | `127.0.0.1` / `8000` | listen address |
| `A1STUDIO_ALLOWED_HOSTS` | empty | extra hostnames accepted in the browser |
| `A1STUDIO_SESSION_HOURS` / `A1STUDIO_IDLE_MINUTES` | `168` / `720` | session lifetime |
| `A1STUDIO_SECURE_COOKIE` | `0` | set `1` when served over HTTPS |
| `A1STUDIO_MAX_UPLOAD_MB` | `300` | upload limit |

Forgot the password? `python3 run.py --reset-password`. Back up by copying the
data directory (keep it private: it contains the key to the stored access code).

## Develop and test

```bash
python3 install.py --dev
```

```bash
cd backend && ../.venv/bin/python -m pytest
```

```bash
cd frontend && npm run dev
```

The dev server proxies `/api` to a backend on port 8000.
