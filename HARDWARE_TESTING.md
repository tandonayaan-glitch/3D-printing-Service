# First run on a real A1

Run these yourself, in order, standing next to the printer with its power switch
in reach. **Stop at the first surprise** and write down what you saw. Nothing
below has been verified on a real A1.

Start A1 Studio:

```bash
python3 install.py
```

```bash
python3 run.py
```

Add `--lan` only if another device (or a gateway) must reach it.

## 0. Before the printer (5 minutes, no hardware)
- [ ] Sign in, press **Start simulator** on the Dashboard
- [ ] Scenarios → **Start the sample print**; try Pause, Resume, Stop
- [ ] Scenarios → **Power cut**, **Power returns**, **Resume on printer screen**;
      read what Recovery says at each step, so you recognise it later

## Preparation
- [ ] Firmware 01.05.00.00 or newer (research used up to 01.09.00.00); note yours
- [ ] On the printer: **LAN Only Mode** on, then **Developer Mode** on
- [ ] microSD card inserted, build plate empty, nothing queued
- [ ] Note IP address, serial number and access code

## 1. Read-only: nothing moves, nothing heats
- [ ] Settings → enter the details → **Test connection** (not Save yet).
      MQTT, FTPS and camera should each pass. This sends no commands.
- [ ] Leave **Verify printer certificate** on. If it fails, stop and report the message.
- [ ] **Save and connect**. The yellow SIMULATION bar must disappear.
- [ ] Dashboard: temperatures, firmware, Wi-Fi and nozzle size match the printer screen
- [ ] Settings → Diagnostics: Developer Mode "on", microSD "present"
- [ ] Monitoring: the camera picture is live
- [ ] Settings → Storage lists the card
- [ ] Filament and Colour Studio → AMS lite show the spools as the printer does
- [ ] Unplug the printer for a minute: the app shows disconnected, then reconnects

## 2. Harmless outputs
- [ ] Light off, then on
- [ ] Part fan 30 %, then 0

## 3. Settings stored on the printer (no motion)
- [ ] Colour Studio → change one AMS slot's colour; the printer screen updates
- [ ] Change it back. Note whether the slot's flow calibration setting changed.

## 4. Heat
- [ ] Bed 35 °C, watch it, then 0
- [ ] Nozzle 180 °C, watch it, then 0

## 5. Motion (plate empty, hand on the switch)
- [ ] Home all; note how long it takes
- [ ] Homing badges turn to "homed"
- [ ] Z +1 (head goes **up**), Z −1
- [ ] X +1 (head **right**), Y +1 (bed **forward**). Report any reversed direction and stop.
- [ ] Home X, Home Y, Home Z separately
- [ ] Go to X 128, Y 128, Z 50

## 6. Filament (stay at the printer)
- [ ] At printing temperature: extrude 5 mm, retract 5 mm
- [ ] Unload, then load from AMS slot 1
- [ ] Unload, then load the external spool. **The external-spool load command is
      the least certain one**: the two reference programs disagree about it.

- [ ] Colour Studio → AMS lite: re-read one slot's tag (the spool turns)
- [ ] Turn auto refill and empty-feed detection on, then off; check the printer screen
- [ ] Start an AMS print and check the screen shows auto refill on; with two matching spools, let one run out and watch the change
- [ ] Press **Sync** (top bar) and compare nozzle and spools with the printer
- [ ] Preheat PLA, then Cool down
- [ ] After homing: Head up, Centre, Bed forward, with an empty plate

- [ ] Settings → **Find my printer** fills in the right address and serial
- [ ] AMS lite page: Load then Unload one slot, watching the printer
- [ ] "% left" on a tagged spool matches the printer screen

**Bed clearing (only after everything above works)**

- [ ] After a print, with the printer still homed: Clear bed → **Dry run**. Hand
      on the power switch. The toolhead must stay above the part everywhere
- [ ] Try a small, low test part first, bed below 30 °C, something soft below the front
- [ ] Before Tall clear: confirm on your machine that the X rail is about 25 mm
      above the nozzle tip and 56 mm behind it (Bambu's profile figures)
- [ ] Do not tick "Allow" or use Tall clear until the short one has behaved several times

**Parking after a print**

- [ ] After the first print, watch the head go up to Z 200, then X 0 and Y 255,
      without touching anything on the plate

## 7. Printing
- [ ] Upload a small real Bambu Studio export; check thumbnail, time, weight, nozzle
- [ ] Colour Studio → Print preview shows its toolpaths
- [ ] Print now; watch the whole first layer
- [ ] Pause, resume. On a second run, Stop.
- [ ] Queue two copies; confirm it waits for your plate confirmation between them
- [ ] Multi-object plate: skip one object
- [ ] Two-colour plate: choose slots, print, check the colours

## 8. Painted files
- [ ] Paint a model, **Save painted 3MF**, open it in the Bambu Studio app:
      the paint is there. (The command-line slicer was verified; the app window was not.)

## 9. Gateways and recovery (after 1–7 pass)
- [ ] Pair a Linux or Termux gateway; repeat sections 1, 2 and one small print
- [ ] ESP32-S3: flash, configure; check telemetry and the light only
- [ ] During a print, turn the router off for a minute: the print should continue
      and Recovery should report it
- [ ] Power loss, only if you choose to, on a throwaway part: note what the
      printer screen offers and what Recovery's timeline shows
- [ ] Pause from the printer screen: note the stage and any error code

## 10. Optional and experimental
- [ ] Speed modes; then M220, M221 and calibration, one at a time

Record the firmware version and every result in `info.md`.
