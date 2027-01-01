# Research notes (Bambu Lab A1)

Researched 2026-12-30. "Source" says where a claim comes from. Nothing here has
been confirmed on a physical A1 by this project.

## Confirmed by Bambu's wiki (read after the first build)

- [A1 firmware history](https://wiki.bambulab.com/en/a1/manual/a1-firmware-release-history):
  Authorization Control and Developer Mode arrived in 01.05.00.00 (2025-06-03);
  newest listed is 01.09.00.00 (2026-11-09), which includes a power-loss recovery
  fix and stops calibration being started during a print.
- [Third-party integration](https://wiki.bambulab.com/en/software/third-party-integration):
  without Developer Mode, print starts and movement, temperature, fan, AMS and
  calibration control need authorization; status updates still flow.
- [Developer Mode](https://wiki.bambulab.com/en/knowledge-sharing/enable-developer-mode):
  needs LAN Only Mode; opens MQTT, live stream and FTP.
- [Power loss recovery](https://wiki.bambulab.com/en/knowledge-sharing/power-loss-recovery):
  state (axes, extruder, G-code line, temperatures) is saved as power fails; on
  restart the *screen* asks whether to resume; it does not work during the first
  layer; Z is not re-homed; a cooled part may detach (PLA especially).
- [A1 FAQ](https://wiki.bambulab.com/en/a1/manual/faq): the A1 offers resume after
  power returns.

None of these pages describes resuming after power loss remotely.

## Sources

| Source | Licence | Used for |
|---|---|---|
| [BambuStudio](https://github.com/bambulab/BambuStudio) (official, active) | AGPL-3.0 | A1 machine profile and G-code templates, `printers/N2S.json` limits, manual-move G-code (`DevAxisCtrl.cpp`), 3MF writer (`bbs_3mf.cpp`). Read for facts; no code copied. |
| [OpenBambuAPI](https://github.com/Doridian/OpenBambuAPI) (community) | GFDL | MQTT, FTPS, camera and TLS protocol description |
| [ha-bambulab](https://github.com/greghesp/ha-bambulab) (community, active) | MIT | field meanings, FTPS quirks, `home_flag` and `fun` bits; its Bambu CA certificate is bundled |
| [bambulabs_api](https://pypi.org/project/bambulabs-api/) 2.6.6 | see package | cross-check of FTPS and camera |

Not yet reviewed: OrcaSlicer, OctoPrint, Moonraker, FlowQ / Infinity Flow,
mrquentin/bambu-controller, voska/bambu.

## Access and firmware

- Third-party control needs **LAN Only + Developer Mode**; A1 firmware
  01.05.00.00 introduced authorization control; newest A1 firmware listed is
  01.09.00.00 (official wiki, see above).
- `print.fun` bit `0x20000000` set means MQTT signing is required, i.e.
  Developer Mode is off (ha-bambulab). A1 Studio shows this and blocks printing.

## Protocols

- MQTT 8883 TLS, user `bblp`, password = LAN access code; topics
  `device/{serial}/report` and `/request`. A1 sends partial updates after a
  `pushall`; do not request `pushall` more than about every 5 minutes.
- FTPS 990 implicit TLS, same credentials, data channel must reuse the TLS
  session, and the printer does not answer the TLS unwrap after `STOR`.
- Camera: port 6000 TLS, 80-byte auth packet, then 16-byte header + JPEG frames
  (A1 has no RTSP).
- Certificate: signed by Bambu's CA, CN = serial number. Python 3.13 needs
  `VERIFY_X509_STRICT` cleared. TLS capped at 1.2.

## Commands used

| Function | Payload | Source / confidence |
|---|---|---|
| pause/resume/stop, speed 1-4, LED, pushall, get_version | native JSON | community docs, widely used |
| bed/nozzle | `gcode_line` `M140`/`M104 S` | BambuStudio |
| part fan | `M106 P1 S0-255` | BambuStudio, OpenBambuAPI |
| jog | `M211 S` / `M211 X1 Y1 Z1` / `M1002 push_ref_mode` / `G91` / `G1` / pop / `M211 R` | BambuStudio, identical sequence |
| home | `G28`, `G28 X` | BambuStudio; single-axis Y/Z behaviour unverified |
| absolute move | same guard with `G90` | **derived by us, unverified** |
| extrude | `M83` + `G1 E F` | BambuStudio |
| load/unload | `ams_change_filament` (external: ams_id 255, target 254; unload 255) | BambuStudio/ha-bambulab; external-spool values **unverified on A1** |
| print | `project_file`, `url: file:///sdcard/<name>` | ha-bambulab lists A1 as an sdcard-URL printer |
| skip objects | `skip_objects` with `identify_id` | OpenBambuAPI |
| calibration | `calibration` option bits 1 bed, 2 vibration, 3 motor noise | BambuStudio |
| `M220`, `M221` | gcode_line | **experimental**; start G-code resets both |

Newer firmware may also accept `back_to_center` and `xyz_ctrl` (1 or 10 mm
only), advertised by `fun` bits 32 and 38. We keep G-code because it allows exact
distances.

## A1 facts

Build 256×256×256 mm; nozzle ≤300 °C; bed ≤100 °C; nozzles 0.2/0.4/0.6/0.8;
model id `N2S`, serial prefix `039`. Only the part fan is controllable; no aux or
chamber fan, no chamber sensor, no lidar. It is a bed-slinger: Y moves the plate.

**Position is not reported.** Only per-axis homed bits (`home_flag` 0x1/0x2/0x4).

## Sliced 3MF

`Metadata/plate_N.gcode` (+ `.md5`), `plate_N.png`, `slice_info.config` (XML:
per plate `index`, `printer_model_id`, `nozzle_diameters`, `prediction` seconds,
`weight` grams, `object identify_id`, `filament`). Settings are also in G-code
header comments. Tested with synthetic archives only — **try a real export**.

## Decisions

- paho-mqtt and stdlib `ftplib`/`ssl` instead of a Bambu wrapper library: we need
  certificate checking, acknowledgement tracking and a simulator at the same seam.
- No continuous jogging (queued G-code cannot be cancelled safely).
- No position display, no bed ejection.
- Charts are small hand-written SVG to avoid a chart dependency.

## ESP32 feasibility

A search turned up community projects running Bambu LAN MQTT/TLS on the ESP32-S3
(e.g. [BambuHelper](https://github.com/konstantint/BambuHelper), reporting about
85 KB per MQTT TLS connection) and a
[proxy gateway](https://github.com/neyako/BambuTagger-Gateway) using an S3 with
8 MB PSRAM. Their code was not reviewed or run here.

| Capability | Classification | Built? |
|---|---|---|
| Connection test, telemetry, temperatures, status, progress, errors | fully possible | yes (untested on hardware) |
| Basic commands, light, fan, speed, XYZ, extruder (all small MQTT messages) | fully possible | yes (allowlisted, untested) |
| FTPS upload / print start | experimental (implicit FTPS, TLS session reuse, streaming large files) | no |
| Large downloads | not practical | no |
| Camera relay (JPEG frames of up to hundreds of KB over a second TLS link) | possible with limitations at best | no |
| Firmware size measured | 0.93 MB, ESP-IDF 5.4, esp32s3 | |

ESP-IDF was chosen over Arduino for `esp-tls` common-name override (needed to
verify the printer by serial number) and control of PSRAM allocation.

## Gateway transport decision

An outbound websocket (TLS when not on a LAN) with a bearer token from one-time
pairing. Chosen over an MQTT broker (another service to run and secure) and over
A1 Studio calling into the gateway (needs open ports).

## Power-loss recovery and interruptions

| Fact | Source |
|---|---|
| The A1 has firmware power-loss recovery and offers resume on its screen after power returns; not during the first layer | Bambu wiki; forum users report mixed reliability |
| `0300-400D` = "Resume failed after power loss." | Bambu HMS text bundled in ha-bambulab |
| HMS `0300-4100-0001-0001` = voltage unstable, power failure protection triggered | same |
| `0300-8000` = "paused for unknown reason, you can select Resume" | same |
| Studio resumes with `print.resume`; some HMS dialogs add `err` and `job_id` | `DeviceManager.cpp` |
| What MQTT reports after a reboot, and whether power-loss resume can be triggered remotely | **unknown**; no source found |

Therefore: power-loss resume is left to the printer's screen; A1 Studio detects,
waits and reports. Reboot detection is inferred (printer idle although a print
was tracked). Sources: [forum: continue after power off](https://forum.bambulab.com/t/continue-printing-after-power-off/123516),
[forum: resume failed](https://forum.bambulab.com/t/resume-failed-after-power-outage/180920).

## AMS lite and colour

| Fact | Source |
|---|---|
| A1 takes one AMS lite: 4 colours | [Bambu wiki](https://wiki.bambulab.com/en/ams-lite/manual/faq) |
| Soft TPU (95A and lower) is advised against in AMS lite; CF/GF need a hardened nozzle | wiki |
| Backup filament (auto refill) is set on the printer screen | [A1 FAQ](https://wiki.bambulab.com/en/a1/manual/faq) |
| `ams_filament_setting` sets slot material and colour (`RRGGBBAA`); external spool is `ams_id` 255, `tray_id` 254 | BambuStudio `DeviceManager.cpp` |
| Generic preset ids (PLA `GFL99`, PETG `GFG99`, TPU `GFU99` ...) | ha-bambulab `filaments.json` |
| Per-triangle paint is the 3MF triangle attribute `paint_color`; filament 1-16 = `4, 8, 0C, 1C ... DC`; read for any 3MF | BambuStudio `Model.cpp`, `bbs_3mf.cpp` |

Recolouring a sliced file can only change **which spool feeds each filament**
(`ams_mapping`). Painting areas needs slicing again, so the paint tool writes a
painted 3MF for Bambu Studio (see verification below).

## Command verification (2026-12-30)

"Matches" means the message agrees with another implementation's source, **not**
that it was tried on an A1.

| Function | What A1 Studio sends | Checked against | Verdict |
|---|---|---|---|
| Telemetry | MQTT `pushall`, `get_version`, merged deltas | ha-bambulab, OpenBambuAPI | Matches |
| Pause, resume, stop, speed mode, light, skip objects | `pause`, `print_speed`, `ledctrl`, `skip_objects` | ha-bambulab | Matches |
| Bed, nozzle, part fan | `gcode_line` `M140`, `M104`, `M106 P1` | ha-bambulab | Matches |
| Jog, home, extrude | `gcode_line` with the soft-endstop wrapper | ha-bambulab | Matches |
| Calibration | `calibration` option bits 1, 2, 3 | Bambu Studio | Matches |
| Start print | `project_file`, `file:///sdcard/...` | ha-bambulab (A1 is on the `file:///sdcard` list) | Matches |
| Load/unload from AMS lite | `ams_change_filament` | Bambu Studio, ha-bambulab | Matches |
| Load external spool | `ams_id` 255, `slot_id` 0, `target` 254 | ha-bambulab sends 254; Bambu Studio's code would send 255 | **Uncertain** |
| Slot colour/material | `ams_filament_setting` | Bambu Studio | Matches. Studio also sends `extrusion_cali_sel` afterwards to reset flow calibration; A1 Studio does not, so the previous filament's value may remain |
| Auto recovery option | `print_option` `auto_recovery` | Bambu Studio also sends an `option` bitfield | **Uncertain** |
| File transfer | Implicit FTPS 990, TLS session reuse | ha-bambulab; tested against a local stand-in | Assumed |
| Camera | TLS 6000, 80-byte login, JPEG frames | ha-bambulab; tested against a local stand-in | Assumed |
| Developer Mode | `fun` bit `0x20000000` | ha-bambulab | Matches |
| M220, M221 | `gcode_line` | No A1 confirmation | Experimental |
| AMS auto refill, empty-feed detection | `print_option` `auto_switch_filament`, `air_print_detect` | Bambu Studio | Matches |
| AMS tag reading settings, re-read a tag | `ams_user_setting`, `ams_get_rfid` (Studio also sends `mode`; A1 Studio omits it) | Bambu Studio | Matches, except `mode` |
| Retry or confirm a filament change | `ams_control` `resume` / `done` | Bambu Studio, ha-bambulab | Matches |

### Painted 3MF, verified

`tools/verify_with_bambu_studio.sh` runs Bambu Studio 02.09.02.62 (the
linuxserver container image, networking off): it builds a two-object project,
A1 Studio paints it, Studio slices the result with tool changes for both
filaments, and A1 Studio reads the sliced file without errors. Only
`paint_color` attributes differ from the original archive. The desktop
application window has not been tried.

## Touchscreen options

Bambu's screen guide (`wiki.bambulab.com/en/a1/screen-operation`) refused an
automated fetch, so the Printer screen page is built from web search summaries
and the protocol sources ([OpenBambuAPI](https://github.com/Doridian/OpenBambuAPI/blob/main/mqtt.md),
BambuStudio `DeviceManager.cpp`, ha-bambulab). `print_option`
`filament_tangle_detect` and `nozzle_blob_detect` are listed only by
OpenBambuAPI, in a comment. No source showed a command for joining Wi-Fi,
LAN Only Mode, language or screen settings.

## Bed clearing (future)

The A1 cannot clear its plate by itself. Third-party swap systems exist for the
A1 (plate changers driven by custom end G-code); none were evaluated. Any future
integration should be a separate "plate changer" driver that reports success
before the queue treats the plate as clear.
