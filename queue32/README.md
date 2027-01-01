# queue32: just the print queue, on an ESP32

A small MicroPython program that loops prints with your computer off. It is not
the full app: no library, camera, motion, 3D view or Clear bed, and files must
be on the printer's microSD card already.

**Never run on a real ESP32 or printer.** Tested on a computer against a
stand-in printer. An ESP32-S3 or a board with PSRAM is the safer choice; a plain
ESP32 may run out of memory on large printer reports.

## What it does

- Queue with copies or "forever"; **Start without me** for files whose own G-code
  clears the bed; auto refill switched on for AMS prints.
- Pauses after a failure, a restart or a lost connection. Never resends a print.
- Web page on your home network, user `queue`, your password.

It does **not** check that a file suits your nozzle or filament.

## Set up

1. Flash MicroPython (1.23 or newer) onto the board: <https://micropython.org/download/>.
2. Copy `config.example.py` to `config.py` and fill it in. `config.py` is ignored by Git.
3. On the printer turn on **LAN Only Mode**, then **Developer Mode**.
4. From this folder, with the board on USB:

   ```bash
   pip install mpremote
   ```

   ```bash
   mpremote cp engine.py link.py web.py main.py config.py bambu_ca.pem :
   ```

   ```bash
   mpremote reset
   ```

   `mpremote` shows the page's address when you then run `mpremote`.

## Add a print

Copy the file to the printer (from the project folder, after `python install.py`):

```bash
.venv/bin/python queue32/send.py part.gcode.3mf --printer 192.168.1.50 --serial YOUR-SERIAL
```

On Windows use `.venv\Scripts\python.exe`. Then open the page, add the file name
it printed, check the plate, press **Plate is clear** and **Resume queue**.

## Rules

- Do not run the full app's queue and this one on the same printer.
- The page is plain HTTP: keep it on your home network, never forward it from the
  router, and use a password you use nowhere else.
- The first time, stay by the printer.
