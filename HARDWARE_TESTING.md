# First run on a real A1

You run these, in order, standing next to the printer with the power switch in
reach. Stop at the first surprise. Nothing here has been verified yet.

Preparation: firmware 01.05.00.00 or newer (research was against 01.09.00.00),
LAN Only + Developer Mode on, microSD inserted, plate empty.

## 1. Read-only (no motion, no heat)
- [ ] Settings → Test connection: MQTT, FTPS and camera all pass
- [ ] Temperatures, firmware, Wi-Fi, nozzle size match the printer screen
- [ ] Developer Mode shows "on"
- [ ] Camera picture is live
- [ ] Settings → Printer storage lists the card
- [ ] Unplug the printer's network / power: app shows disconnected, then recovers

## 2. Harmless outputs
- [ ] Light off and on
- [ ] Part fan 30 %, then 0

## 3. Heat
- [ ] Bed 35 °C, then 0
- [ ] Nozzle 180 °C, then 0

## 4. Motion (plate empty)
- [ ] Home all — note how long it takes
- [ ] Homing chips turn to "homed"
- [ ] Z +1 (head must go **up**), Z −1
- [ ] X +1 (head right), Y +1 (bed should move **forward**) — report any reversed direction
- [ ] Home X alone, Home Y alone, Home Z alone
- [ ] Go to X 128, Y 128, Z 50

## 5. Filament
- [ ] At printing temperature: extrude 5, retract 5
- [ ] Unload, then load (external spool and, if fitted, AMS lite)

## 6. Printing
- [ ] Upload a small real export; check thumbnail, time, weight, nozzle
- [ ] Print now; watch the first layer
- [ ] Pause, resume; on a second run, Stop
- [ ] Queue two copies; confirm it waits for plate clearance between them
- [ ] Multi-object plate: skip one object

## 7. Optional / experimental
- [ ] Speed modes; M220; M221; calibration

Record firmware version and results in `info.md`.

## 8. Gateways and recovery (after sections 1-6 pass)
- [ ] Pair a Linux or Termux gateway; repeat sections 1, 2 and one small print
- [ ] ESP32-S3: flash, configure, check telemetry and the light
- [ ] During a print, turn your router off for a minute: the print should continue
- [ ] Power loss (only if you choose to, on a throwaway part): note what the
      printer screen offers and what A1 Studio's Recovery history shows
- [ ] Pause from the printer screen: note the stage and any code shown

## 9. Colour (with AMS lite)
- [ ] Colour Studio shows the four spools as the printer screen does
- [ ] Change one slot's colour; the printer screen updates
- [ ] Save a painted 3MF, open it in Bambu Studio, check the paint is there
- [ ] Print a small two-colour plate choosing slots in Print preview
