# A1 Studio

A private, LAN-only control centre and print queue for one Bambu Lab A1.

> **Status:** works end to end against the built-in simulator. It has **not yet
> been verified on a physical A1** — follow [HARDWARE_TESTING.md](HARDWARE_TESTING.md)
> before trusting it with the machine.

Every command for every device is in [commands.md](commands.md).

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

No printer handy? Press **Start simulator** on the Dashboard (or **Use
simulator** in Settings). A yellow bar marks everything as simulated; its
**Scenarios** button starts a sample print and causes pauses, faults, network
drops and power cuts.

LAN Only Mode disconnects the printer from Bambu's cloud and Handy app.

## What it does

- **AMS lite:** choose colours, load and unload each slot, spool left (tagged spools),
  auto refill and tag reading.
- **Phone taskbar:** swipe it for every printer page, the touchscreen first.
- **After every print** the head parks at X 0, Y 255, Z 200 so the position is
  known again. Nothing is pushed off by this.
- **Simulator:** a quick mode and a **Like a real A1** mode (slow heating and
  cooling, start-up stages, timed filament changes, optional random faults).
- **Motion:** drag the toolhead, bed or gantry on a drawing of the printer.
- **Clear bed (experimental):** push a finished part off with the toolhead.
  Never tried on a real A1; locked on a real printer until you have watched a dry run.
- **Printer screen:** a tappable drawing of the A1's touchscreen (on the dashboard
  too) and the same controls as a plain page, with a list of what only the printer
  itself can do. The drawing is an approximation, not a copy.
- How bed clearing works: [work.md](work.md).
- **On a phone or tablet:** bigger touch targets; use the browser's "Add to home
  screen" to open it like an app.
- **Live view:** camera beside a 3D view drawn from your sliced file.
- **Find my printer:** fills in the address and serial number.
- **What to buy or install:** [needed/needed.md](needed/needed.md).
- **Dashboard:** 3D view of the printer and AMS lite (drag to turn), progress and finish time, temperatures with
  history, fans, spools, camera, queue, recent prints, connection. With no
  printer set up it shows the set-up steps.
- **Printer:** temperatures, fan, light, speed; jog, home and position;
  load, unload, extrude; nozzle records. One-tap preheat, cool down, park moves
  and camera snapshot; AMS retry, tag reading, auto refill and empty-feed detection.
- **Sync:** the button in the top bar asks the printer for its spools, nozzle and
  status again, and records the nozzle it reports.
- **Library and queue:** sliced `.gcode.3mf` files in grid or list, search and
  sorting, compatibility badges, repeat counts and infinite repeat. Every copy
  waits for you to confirm the plate is clear, unless you tick otherwise
  ([work.md](work.md)).
- **Colour Studio:** paint STL/3MF models (brush, smart fill, stripes, per
  object), save projects, export a painted 3MF; preview sliced toolpaths in 3D
  and choose which spool prints each colour; set AMS lite slot colours.
- **Insights:** history, analytics, Smart Recovery, maintenance.
- **Extras:** command menu (Ctrl/Cmd+K), light and dark, accent colours, phone
  layout, guarded G-code console.

It can reach the printer directly or through a small **gateway** (below).
What is deliberately not done or not possible: [restrictions.md](restrictions.md).

## Run it on a Raspberry Pi or phone

To keep the queue going with your computer off, run the whole app on a Pi or in
Termux: [server/README.md](server/README.md).

## Gateways (only if this computer cannot reach the printer)

Start A1 Studio with `--lan`, open **Connectivity → Create pairing code**, then
on the gateway, from a copy of this repository:

Linux or Raspberry Pi:

```bash
bash gateway/linux/install.sh
```

```bash
~/.local/bin/a1gateway setup
```

```bash
systemctl --user start a1gateway
```

Android (Termux):

```bash
bash gateway/termux/install.sh
```

```bash
a1gateway setup
```

```bash
a1gateway-start
```

ESP32-S3 (telemetry and basic controls only; never run on a board):
[gateway/esp32/README.md](gateway/esp32/README.md). Design:
[GATEWAY_ARCHITECTURE.md](GATEWAY_ARCHITECTURE.md).

A self-contained demo of the interface with fake data:
`cd frontend && python3 demo/build.py`, then open `demo/dist/a1-studio-demo.html`.

## Sign in with Google only

Only the Google accounts you list may sign in (up to five); passwords are switched
off while this is on. Everyone signed in sees the same dashboard, printer, queue
and files, and can control the printer.

1. In [Google Cloud Console](https://console.cloud.google.com/apis/credentials)
   create an OAuth client of type **Web application**, with the authorised redirect
   URI `http://localhost:8000/api/auth/google/callback` (or the same path on your
   `https://` domain).
2. On the computer running A1 Studio run `python run.py --set-google` and enter the
   client ID, client secret, the allowed address and the address you open.

`python run.py --disable-google` goes back to the username and password. Google
does not accept plain-HTTP LAN addresses, so phones need an HTTPS domain.

## Reach it from anywhere

To sign in from any device, see "Open it from anywhere" in
[commands.md](commands.md). The safer option, if only your own devices need it:
use a private network such as [Tailscale](https://tailscale.com/download) instead
of putting A1 Studio on a public address. Install it on the computer running
A1 Studio and on your phone, sign in to both with the same account, then start
A1 Studio with the computer's Tailscale name allowed:

```bash
A1STUDIO_ALLOWED_HOSTS=your-computer.your-tailnet.ts.net python3 run.py --lan
```

Open `http://your-computer.your-tailnet.ts.net:8000` on the phone and sign in.
Only your own devices can reach it, and the traffic is encrypted.

A public address would let anyone on the internet try your password, and whoever
guesses it can heat and move the printer while nobody is there.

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

Forgot the password? `python3 run.py --reset-password`. To set or change the
username too: `python3 run.py --set-account`. Back up by copying the
data directory (keep it private: it contains the key to the stored access code).

## Develop and test

```bash
python3 install.py --dev
```

```bash
cd backend && ../.venv/bin/python -m pytest
```

```bash
cd frontend && npm run check
```

Python checks (install `mypy` and `ruff` first): `mypy` and `ruff check .` from
the repository root. Browser walkthrough (needs Playwright): `tools/e2e.sh`.
Painted-file check against Bambu Studio (needs Docker):
`tools/verify_with_bambu_studio.sh`. `npm run dev` proxies `/api` to port 8000.
