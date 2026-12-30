# Restrictions

Things that were asked for but are not possible, not safe, or not verifiable.
Each was skipped or limited as described; everything else was built.

## Printer / firmware

| Requested | Why not | What exists instead |
|---|---|---|
| Show XYZ position | The A1 does not report it | Homed flags only |
| Continuous (hold-to-move) jog; cancel a move | Sent G-code cannot be cancelled | Bounded single moves |
| Control hotend fan; aux/chamber fan | Automatic / not fitted | Read-only hotend fan |
| Verified custom speed % and flow % | `M220`/`M221` unverified, not reported | Marked experimental |
| Physically remove prints / bed ejection | No hardware; unverified G-code is unsafe | Plate confirmation per copy |
| Set nozzle size on the printer | A1 does not accept it | Record in app; validate against report |
| 0.01 mm jog | Not meaningful enough; minimum 0.05 | Two-decimal entry |

## Gateways

| Requested | Why not | What exists instead |
|---|---|---|
| ESP32: upload/start prints, storage | Not built: implicit FTPS with TLS session reuse plus large files on a microcontroller is experimental at best | Use Linux/Termux gateway |
| ESP32: camera relay | Not practical to relay reliably alongside MQTT TLS; not built | Same |
| Plain ESP32 without PSRAM | Too little RAM for the report buffers and two TLS links | ESP32-S3 with PSRAM |
| ESP32 credential encryption by default | Needs one-way eFuse burning | Documented opt-in |
| Test ESP32 / Pi / Android / real A1 | No hardware available | Simulation and compile checks |
| Keep your current Termux workflow working "as is" or migrate it | It was never shown to this project, so it could not be inspected | Installer uses separate paths |
| Android background service like systemd | Android may kill apps | Wake lock, restart loop, Termux:Boot |
| Discover unpaired gateways | Gateways open no ports by design | Pairing code |
| Change printer credentials on a gateway from the web UI | Would send the access code through the server | `a1gateway printer` |
| Update gateway software from the web UI | A remote code-install path on a machine controlling hardware | `git pull` + re-run installer |
| Automatic failover | Could act on a printer unexpectedly | Manual one-click switch |
| Docker Compose packaging | Not built (not needed for the systemd install) | Install script |
| Cloud deployment | You asked for no deployment | LAN; HTTPS flags available |

## Print recovery

| Requested | Why not | What exists instead |
|---|---|---|
| Trigger power-loss recovery remotely / resume automatically after power failure | No verified remote method; behaviour after reboot is undocumented | Detect, wait, tell you to confirm on the printer screen |
| Know for certain that power failed or the printer rebooted | Not reported | Inferred; power-protection and resume-failed codes shown when the printer sends them |
| A verified list of safely auto-resumable pauses | None could be verified | Auto-resume off, with an empty list you fill in |
| Camera-based check that the part is intact | Unreliable as a safety signal; not built | You look (live camera available) and confirm |
| Restart a print from a saved percentage or layer | Unsafe: position, extrusion and state are lost | Never done |
| Camera-drop detection as an interruption | It says nothing about the print | Ignored deliberately |
| Recovery for prints while a gateway is offline | Nothing can observe the printer then | Reconciled when it returns |

## Colour

| Requested | Why not | What exists instead |
|---|---|---|
| Paint directly onto a sliced file, or slice inside A1 Studio | Needs a slicer; editing sliced G-code is unsafe | Paint the model, save a 3MF, slice in Bambu Studio |
| Change colours to anything by software alone | Colour comes from the filament on the spool | Map each filament to a slot; preview any colour |
| More than 4 colours in one print | The A1 takes one AMS lite | Palette warns above 4 |
| Texture or image painting, stickers, text on the model | Not built | Brush, smart fill, stripes, full fill |
| Switch on AMS backup spools from the app | Command not verified for A1 | Use the printer's screen |
