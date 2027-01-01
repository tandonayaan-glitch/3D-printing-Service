# What you need to run A1 Studio

Pick **one** way of connecting. Most people only need the first.

## Always needed

| Item | Notes |
|---|---|
| Bambu Lab A1 | AMS lite optional (4 colours). |
| A computer on the same network | Windows, macOS or Linux. It runs A1 Studio and must stay on while you use it. |
| Python 3.10 or newer | https://www.python.org/downloads/ (on Windows tick "Add to PATH"). |
| Node.js 22.12 or newer | https://nodejs.org/ (used once, to build the web page). |
| Your home Wi-Fi | Printer and computer on the same network. |
| Slicer (Bambu Studio or OrcaSlicer) | Makes the print files (`.gcode.3mf`). A1 Studio does not slice. |
| On the printer | LAN Only Mode on, Developer Mode on, a microSD card inserted. |

Note: LAN Only Mode disconnects the printer from the Bambu phone app and cloud.

## Option 1: direct (recommended)

Nothing extra to buy.

```bash
python3 install.py
```

```bash
python3 run.py
```

Open http://localhost:8000, create your account, then **Settings → Find my printer**
and type the access code. Add `--lan` to open it from a phone on the same Wi-Fi.

## Running the whole app on a Pi or phone

To keep the queue going with your computer off, install all of A1 Studio on a
Raspberry Pi or an Android phone (Termux): see [server/README.md](../server/README.md).
Not run on real hardware yet.

## Shopping list: the whole app on a Raspberry Pi Zero 2 W

- [ ] **Raspberry Pi Zero 2 W**
- [ ] microSD card, 16 GB or more, for the Pi
- [ ] Micro-USB power supply, 5 V 2.5 A
- [ ] A microSD card reader, to set the Pi's card up
- [ ] Your A1 with a microSD card in it
- [ ] A computer once (and for updates) to build the web pages

Commands: [commands.md](../commands.md). Not tried on a real Zero 2 W.

## Option 2: Raspberry Pi gateway

Only if the computer running A1 Studio cannot reach the printer.

| Item | Notes |
|---|---|
| Raspberry Pi 4 or 5 (or any Linux box with Python 3.10+) | |
| Power supply for it, and a microSD card with Raspberry Pi OS | |
| This repository copied onto it | |

```bash
bash gateway/linux/install.sh
```

Then pair it from **Printer Connectivity**. Never run on a real Pi yet.

## Option 3: old Android phone (Termux)

| Item | Notes |
|---|---|
| Android phone with Termux installed (and Termux:Boot to start on reboot) | Keep it on a charger. |

```bash
bash gateway/termux/install.sh
```

Never run on a real phone yet.

## Option 4: ESP32-S3 (readings and basic controls only)

No printing, files or camera.

| Item | Notes |
|---|---|
| ESP32-S3 board with 8 MB PSRAM and at least 8 MB flash | For example an "N16R8" DevKit. Boards without PSRAM will not work. |
| USB data cable and a USB power supply | |
| ESP-IDF 5.4 on a computer | To build and flash. |

Steps are in [gateway/esp32/README.md](../gateway/esp32/README.md). The firmware
compiles but has never run on a board.

## Shopping list: queue only, on an ESP32

Loops prints with your computer off ([queue32/README.md](../queue32/README.md)).
Never run on a real board.

- [ ] **ESP32-S3-DevKitC-1, N8R8** (8 MB flash, 8 MB PSRAM). N16R8 is also fine.
- [ ] USB **data** cable that fits the board (some cables only charge).
- [ ] USB charger (5 V, 1 A or more) to power it.

## Optional extras

| Item | What for |
|---|---|
| Spare filament spools, same type and colour | Auto refill when one runs out. |
| Tailscale on the computer and your phone | Reach A1 Studio away from home without making it public. |

## Not needed

No cloud server, no subscription, no port forwarding, no domain name.
