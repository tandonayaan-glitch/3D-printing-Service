# How the bed sweeping (Clear bed) system works

**Experimental. It has never run on a real A1.** It is tested on the simulator
and in unit tests only.

## The idea

The A1's bed moves front to back, and the toolhead moves left to right and up and
down. To push a part off, A1 Studio lowers the toolhead (or the X rail) behind
the part, then moves the bed so the part runs into it.

**Every clear starts the same way:** straight up to Z 245, then to X 0, Y 255.
This does not tell the printer where it is, so it must already be homed. The
nozzle never goes below 2 mm above the plate.

In the printer's numbers, **Y 256 is the bed fully forward** and **Y 0** puts the
front edge of the plate under the nozzle. Every clearing move goes from a high Y
to Y 0.

## Using it

1. Press **Clear bed** in the top bar.
2. The height is filled in from your last successful print. Type over it for your
   own. Over 30 mm selects Tall clear; up to 30 mm selects Short clear. If you
   do not know the height, press **Not sure**.
3. **Dry run** follows the same path above the part, touching nothing.
4. **Clear the bed** does it for real. If the bed is hot the button reads **Cool,
   then clear**: the bed heater is switched off and it runs once the bed is 30 °C
   or less, as long as you keep the panel open. **Skip cooling** runs it warm,
   after a warning that a warm part may be stuck fast.
5. Look at the plate, then press **I looked: the part is off. Start the next
   print**.

## Short clear (1 to 30 mm)

The toolhead pushes.

- The part's position is read from the sliced file of the last print. A narrow
  part in the middle is pushed with one pass at X 128.
- A wider part gets passes every 40 mm or less across it.
- If you type your own height, the position is not used and the toolhead sweeps
  six lanes: X 28, 68, 108, 148, 188 and 228.
- Push height: 30% of the model height, between 1 and 10 mm.

Each pass: lift to (height + 15), go to X and Y 255, lower, move to Y 0, lift.

## Not sure (height unknown)

Six lanes across the whole bed (X 28 to 228) at half the push speed, 10 mm/s,
with the nozzle 2 mm above the plate. It moves sideways only at Z 245. A dry run
of it stays at Z 245 the whole way. If the part may be over 30 mm, enter its
height and use Tall clear: a low sweep drives the toolhead into a tall part.

## Tall clear (31 to 200 mm)

The X rail hits.

- The toolhead parks at X 0, so the rail meets the part near its top. High up
  gives the most leverage to break it loose.
- Hit height: 90% of the model height unless you enter another (at least 27 mm
  and half the height, at most height minus 2).
- The rail is 25 mm above the nozzle tip and 56.5 mm behind it (from Bambu
  Studio's A1 profile, **not measured on your printer**). So the nozzle goes to
  (hit height minus 25).

Example, 200 mm part:

| Step | Move |
|---|---|
| 1 | Rise straight up to Z 245 |
| 2 | X 0, Y 255 (bed fully forward, rail behind the part) |
| 3 | Lower to Z 155, so the rail is at 180 mm |
| 4 | Move to Y 0 at 20 mm/s |
| 5 | Rise back to Z 245 |

## What it can and cannot reach

- Tall clear stops with the rail about 56 mm behind the front edge. A part
  entirely in front of that line is never touched, and a knocked-over part may
  stay on the plate.
- Short clear ends at the front edge. A part may be left hanging there.
- Keep the back 20 mm of the plate empty so the toolhead can get behind the part.

## Safety locks

- Refused unless the printer is connected, idle and already homed. It **never
  homes** with a part on the bed.
- Refused while the bed is above 30 °C (dry runs excepted, or if you choose
  **Skip cooling**).
- On a real printer it stays locked until you have done a dry run **and** ticked
  **Allow clearing on my printer**. Saving a different printer locks it again.
- It asks for confirmation, and cannot be stopped from the app once sent. Use the
  power switch.
- Afterwards the plate counts as **not** clear until you confirm it.
- Clear bed never starts by itself, except for failed queue prints if you turn
  that on (below).

## After every print: park only

When a print finishes, the head moves to X 0, Y 255, Z 200 (higher above tall
parts) so the position is known again. Nothing is pushed off; the part is removed
by your file's own G-code. The Pi keeps the position; no ESP32 is needed.

## Starting prints automatically

This is a separate queue option, **Start without me, first copy included**, for
files whose **own G-code** pushes the part off. It does not run Clear bed.

A ticked item starts **without anyone confirming the plate, including its first
copy**. It is held back only when A1 Studio knows an earlier print left a part.
It cannot see the plate: anything already on it, or a part that stays stuck,
gets hit by the next print.

## Failed prints in the queue

Off by default: **If a print fails, push it off and carry on** on the Queue page.
Turning it on needs the dry run and **Allow clearing** first, and a warning
accepted. It applies only to jobs ticked **Start without me**.

1. The print ends as failed (stopping it yourself does not count).
2. The bed heater is switched off. It waits for 30 °C and for no printer error.
3. The height is the layer it reached times the layer height. Up to 30 mm is a
   short clear across the whole bed; over that, a tall clear.
4. Once the moves have had time to finish, the next copy starts.

It stops and pauses the queue if the printer is not homed, the clear is refused
or the same job fails twice running. It skips nothing if the height is unknown:
you clear the bed. **It cannot see whether the part came off.**

## First real test

Follow the "Bed clearing" steps in [HARDWARE_TESTING.md](HARDWARE_TESTING.md):
dry run first, then a small low part, something soft under the front, and your
hand near the power switch.

## Code

| File | What it does |
|---|---|
| `backend/a1studio/eject.py` | Heights, positions and G-code |
| `backend/a1studio/control.py` (`eject`) | Checks and locks |
| `backend/a1studio/toolpath.py` (`bounds`) | Where the part is |
| `frontend/src/components/BedClear.tsx` | The panel |
| `backend/tests/test_eject.py` | Tests |
