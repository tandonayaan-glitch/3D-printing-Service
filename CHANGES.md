# Catching up: what changed, and how to continue

Written 2027-01-01, updated since. Read this, then [info.md](info.md). If they disagree with the
code, the code wins.

## Prompt for a new chat

Copy everything in the box:

```
Continue my A1 Studio project (repo tandonayaan-glitch/printing).
Everything is on the branch main. Read CHANGES.md, info.md and work.md (bed
clearing), inspect the code and run the tests before changing anything. The code
wins if the notes disagree.

My real printer is not connected yet: do not heat, move or print on it without
my permission. Do not touch my other projects (especially gocricket). The repo
is public: never commit passwords, keys, email addresses or the data/ folder.
Other chats may push to the same branch: pull before you start and again before
you push, and never force-push.
```

## Sign-in: two accounts, and a screen on the demo

Google sign-in can allow several addresses (same access each). The public demo
asks for one of the addresses in `data/demo-access.json` (not committed). Build
it on the computer that has that file, or the demo has no sign-in screen. The
screen only deters casual visitors: a static page can be bypassed.

## Shortcuts, costs, calendar, clear history

Dashboard shortcut buttons, and pages for **Print costs** (your price per kg),
**Print calendar** and **Bed clear history**.

## Printer settings menu

The side menu has a **Printer settings** section: AMS options, Print options,
Calibration, Camera settings, Wi-Fi & device and All readings.

## Newest (Not sure button, more menu entries)

- The plate banner has **Not sure: clear the bed**.
- New pages: **Wi-Fi & device**, **Print options** and **All readings**. The phone
  bottom bar also has AMS, Queue and Details.
- Every control was sent to the simulator and accepted where expected. None of it
  has been tried on a real A1.

## Latest (AMS page, live view, printer search)

- New **AMS lite** and **Live view** pages; grouped Quick actions.
- **Find my printer** (listens on UDP 2021). Not tried with a real A1.
- Made-up dashboard readings are gone: a new install shows set-up steps.
- Simulator: more scenarios and **Run every control once** (self-test on a
  private virtual printer).
- Analytics: average and longest print, weekdays, recent problems.
- `needed/needed.md` lists what to buy and install.
- The public `gh-pages` demo was updated with these.

## Also new

- Motion drawing redrawn in perspective (Y slides front to back). Jogs up to the
  full 256 mm, refused if they would leave the travel.
- **Clear bed** button (`eject.py`, `components/BedClear.tsx`): short or tall,
  by model height. The owner chose "test first": on a real printer it is locked
  until a dry run and an explicit allow; it never homes, never runs by itself,
  waits for a bed of 30 C or less, and leaves the plate unconfirmed. **Never
  run on a real A1.**
- Tall clear (owner's design): toolhead parks at X 0, bed starts fully forward
  (Y 256) and runs to Y 0 so the X rail hits at 90% of the height (custom
  possible). Rail offsets (25 mm up, 56.5 mm back) are from Bambu Studio's A1
  profile, not measured. Height defaults to the last successful print. "Cool,
  then clear" waits for 30 C while the panel stays open.
- Short clear reads the part's position from the last print's G-code and pushes
  there. "Start the next print" is one tap after looking; it is not automatic.
- Queue rows lined up.

## Start next automatically

A queue item can be ticked **Start without me, first copy included** for files whose own
G-code pushes the part off (the owner has used such G-code with FlowQ). After that
item's copy succeeds, the plate is marked clear without a person looking. Ticking
asks for confirmation; failures and interrupted prints still stop for a person.
The first copy starts unchecked too (owner's choice), unless an earlier print is
known to have left a part. Not tried on a real A1 from here.

## Pi or phone as the server

`server/linux/install.sh` and `server/termux/install.sh` run the whole app, queue
included ([server/README.md](server/README.md)). Syntax-checked only; never run on
a device. The gateway still never queues.

The app has a **Setup guide** page (menu, System) that shows server/README.md.

## Queue only, on an ESP32

`queue32/` is a small MicroPython version of just the queue ([queue32/README.md](queue32/README.md)).
Tested against the stand-in printer; never run on a board or real printer.

## Security review

Fixed: remote account setup could be done with an empty token after Google
sign-in was switched off on a running server; the ESP32 page now locks after 5
wrong passwords and limits line length. Dependencies had no known flaws and no
password or key was found in the history. Still true: plain HTTP on the LAN
unless TLS is set up.

## Later on 2027-01-01

- Google sign-in takes up to five addresses (comma separated). Existing
  one-address settings keep working; run `--set-google` again to add the second.
  Never write the addresses into the repository.
- Queue time counts only what is left of the running copy.
- Phone and tablet: bigger touch targets, add to home screen (manifest and
  icons), no floating progress badge, Clear bed panel no longer hidden behind
  the tab bar.
- Dashboard is short; the rest is behind **More**.
- More detailed motion and hit-point drawings.

## Park after every print

After a print finishes, the head moves to X 0, Y 255, Z 200 (higher above tall
parts, Z 250 if the height is unknown) so the app knows the position again. It
does **not** clear the bed: the owner's G-code knocks the part off. Skipped if
the printer is not homed. No ESP32 is needed. Never run on a real A1.

## Layout, taskbar and a more realistic simulator

- Phone taskbar scrolls and has a slot for every printer page, touchscreen first.
  **Printer screen** is near the top of the side menu; menu groups fold.
- Compact dashboard shortcuts on phones, smaller page headers, one upload button
  in the Library, readable print names.
- Simulator **Like a real A1** mode and seven more faults. Its timings are chosen,
  not measured.

## Where things are

| What | Where |
|---|---|
| Code | branch `main` |
| Folder on the Windows PC used | `Downloads\3Dprinting` |
| App | http://localhost:8000 (that computer only) |
| Public demo, made-up data | https://tandonayaan-glitch.github.io/printing/ (branch `gh-pages`) |
| Sign-in | Google only, the addresses the owner enters on that PC with `run.py --set-google` (up to five, one shared dashboard) |
| Google Cloud project for the keys | `A1 Studio Login` (leave every other project alone) |

The account, keys, library and history are in `data/`, which is **not** in Git.
A fresh clone starts empty: create an account, or run `--set-google` again.

## What changed

**Fixes**
- Deleting library files failed on Windows (stored files are read-only).
- The fake FTPS server used by one test looped on Windows.
- A hidden file picker stretched Colour Studio into blank scrolling.
- The demo build script failed on Windows.

**Sign-in and security**
- Optional Google-only sign-in for one address, with a new sign-in screen.
- Every sign-in attempt is listed with its IP address (Settings > Account).
- Signed-in devices can be seen and signed out.
- Sign-in limit across all addresses; setup token required behind a local proxy.

**Printer features**
- 3D view plays back a sliced file, with progress bar and speed. Display only.
- Motion page: drag-to-move diagram, Home button, followed position, all readings.
- Auto refill is switched on before AMS prints started by A1 Studio.
- Failed uploads are tried 3 times; pauses and faults show fix-it steps.
- Maintenance reminders by print count (plate wash every 10 prints).
- Visible Upload button next to drag and drop.

## Honest limits

- Nothing has been tried on a real A1.
- The position is worked out from what A1 Studio sends, never measured.
- Home moves all axes, then goes to X128 Y128 Z100. The plate must be empty.
- A queue waits for a person to clear the plate after each copy, unless an item
  is ticked **Start without me** (see above). A1 Studio cannot see the plate.
- Fix-it steps and most maintenance intervals are general advice, not Bambu's.

## Run and test (Windows)

Python 3.12 is installed but may not be on PATH; after installing, use the
project's own copy.

```powershell
python install.py --dev
```

```powershell
.\.venv\Scripts\python.exe run.py
```

```powershell
cd backend; ..\.venv\Scripts\python.exe -m pytest
```

```powershell
cd frontend; npm run check
```

Last results (Linux, 2027-01-01): 294 backend tests passed, 21 frontend tests
passed, `tools/e2e.sh` passed, ESP32 firmware built, fresh Linux install worked. The newest changes have not been run on Windows.

The demo does not update itself: run `python frontend/demo/build.py`, then put
`frontend/demo/dist/a1-studio-demo.html` on `gh-pages` as `index.html`.

## Still open

- The repository was renamed to `printing`; the old demo address is dead.
- Public address: steps are in [commands.md](commands.md) (Tailscale Funnel on the
  Pi, Google sign-in only). Not set up yet. The work laptop's web filter blocks
  Tailscale; do not work around it.
- The public demo has no sign-in screen: build it on the computer that has
  `data/demo-access.json` to add one.
- Run [HARDWARE_TESTING.md](HARDWARE_TESTING.md) on the real printer.
