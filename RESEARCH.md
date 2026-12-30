# Research notes (Bambu Lab A1)

Researched 2026-12-30. "Source" says where a claim comes from. Nothing here has
been confirmed on a physical A1 by this project.

## Sources

| Source | Licence | Used for |
|---|---|---|
| [BambuStudio](https://github.com/bambulab/BambuStudio) (official, active) | AGPL-3.0 | A1 machine profile and G-code templates, `printers/N2S.json` limits, manual-move G-code (`DevAxisCtrl.cpp`), 3MF writer (`bbs_3mf.cpp`). Read for facts; no code copied. |
| [OpenBambuAPI](https://github.com/Doridian/OpenBambuAPI) (community) | GFDL | MQTT, FTPS, camera and TLS protocol description |
| [ha-bambulab](https://github.com/greghesp/ha-bambulab) (community, active) | MIT | field meanings, FTPS quirks, `home_flag` and `fun` bits; its Bambu CA certificate is bundled |
| [bambulabs_api](https://pypi.org/project/bambulabs-api/) 2.6.6 | see package | cross-check of FTPS and camera |

Not yet reviewed: OrcaSlicer, OctoPrint, Moonraker, FlowQ / Infinity Flow,
mrquentin/bambu-controller, voska/bambu, and the official wiki
(`wiki.bambulab.com` was blocked by the build environment's network policy).

## Access and firmware

- Third-party control needs **LAN Only + Developer Mode**; A1 firmware
  01.05.00.00 introduced authorization control (secondary web sources, not an
  official page). The newest A1 version seen in search results was 01.09.00.00,
  also unverified.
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

## Bed clearing (future)

The A1 cannot clear its plate by itself. Third-party swap systems exist for the
A1 (plate changers driven by custom end G-code); none were evaluated. Any future
integration should be a separate "plate changer" driver that reports success
before the queue treats the plate as clear.
