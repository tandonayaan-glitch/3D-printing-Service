# ESP32-S3 gateway

**Status: compiles with ESP-IDF 5.4 (0.93 MB); never run on a board.**
The command allowlist is unit-tested on a PC against the server's own payloads.

Telemetry and small commands only: no printing, file transfer or camera.

## Hardware
An ESP32-S3 board with **8 MB PSRAM** and at least 8 MB flash (for example an
"N16R8" DevKit). Boards without PSRAM are not supported.

## Build and flash
Install [ESP-IDF 5.4](https://docs.espressif.com/projects/esp-idf/), then:

```bash
cd gateway/esp32 && idf.py set-target esp32s3 && idf.py build flash monitor
```

The build reads the Bambu CA from `backend/`, so build inside this repository.

## Configure (in the serial monitor, 115200 baud)

```text
set wifi_ssid <name>
set wifi_pass <password>
set server http://192.168.1.10:8000
restart
pair <code from Printer Connectivity>
set printer_ip 192.168.1.50
set serial <printer serial>
set access_code <LAN access code>
restart
```

`status` shows the state; `erase` forgets everything.

## Security notes
- Secrets are stored in NVS **unencrypted** by default. Anyone holding the board
  can read them. Enabling flash/NVS encryption and secure boot protects them but
  burns eFuses permanently, so it is left to you:
  <https://docs.espressif.com/projects/esp-idf/en/v5.4/esp32s3/security/security.html>
- The console echoes what you type.
- `https://` servers need a publicly trusted certificate; `http://` is accepted
  only for private IP addresses.
- No over-the-air update: reflash over USB.
