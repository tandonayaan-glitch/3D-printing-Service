# Every command, for every device

For this setup, **the Raspberry Pi runs everything**: start with
[Raspberry Pi](#raspberry-pi-runs-the-whole-app). You need only one section.

Run one line (or one box) at a time. Nothing here has been tried on a real
Raspberry Pi, phone, ESP32 or printer yet.

**Only one copy of A1 Studio (or one queue) may drive the printer.** Stop it
everywhere else first.

## Raspberry Pi (runs the whole app)

Use 64-bit Raspberry Pi OS on the same Wi-Fi as the printer.

### Install

```bash
sudo apt update
```

```bash
sudo apt install -y git python3 python3-venv
```

The web pages need Node.js 22.12 or newer. Install it from
<https://nodejs.org/en/download> (choose Linux, ARM64), then check:

```bash
node --version
```

```bash
git clone https://github.com/tandonayaan-glitch/printing.git
```

```bash
cd printing
```

```bash
bash server/linux/install.sh
```

Start at boot, even when nobody is logged in:

```bash
sudo loginctl enable-linger $USER
```

### Set your sign-in

Use a username and password. Google sign-in does not work from other devices on a
plain home address.

```bash
.venv/bin/python run.py --set-account
```

```bash
systemctl --user restart a1studio
```

Open `http://YOUR-PI-NAME.local:8000` on your phone or computer. If the name does
not work, use the Pi's address:

```bash
hostname -I
```

Then in the app: **Settings → Find my printer**, type the access code, save.

### Every day

```bash
systemctl --user status a1studio
```

```bash
systemctl --user restart a1studio
```

```bash
systemctl --user stop a1studio
```

```bash
systemctl --user start a1studio
```

```bash
journalctl --user -u a1studio -f
```

The queue is paused after every restart. Check the plate, then press **Resume**.

### Update

On a Pi Zero 2 W, also build the web pages on your computer again and copy them
over (see below), or the screens stay as they were.

```bash
cd ~/printing
```

```bash
git pull
```

```bash
bash server/linux/install.sh
```

### Back up (your library, queue, settings and keys)

```bash
systemctl --user stop a1studio
```

```bash
tar czf ~/a1studio-backup.tgz data
```

```bash
systemctl --user start a1studio
```

The backup holds your keys. Never put it on GitHub.

### Bring your data from another computer

Stop A1 Studio on both. On the Pi:

```bash
mv data data-empty
```

On the old computer, inside the project folder:

```bash
scp -r data YOUR-PI-USER@YOUR-PI-NAME.local:printing/
```

On the Pi:

```bash
.venv/bin/python run.py --disable-google
```

```bash
systemctl --user start a1studio
```

### Passwords

```bash
.venv/bin/python run.py --reset-password
```

### Remove it

```bash
systemctl --user disable --now a1studio
```

```bash
rm ~/.config/systemd/user/a1studio.service
```

Then delete the `printing` folder (this also deletes `data`).

## Raspberry Pi Zero 2 W

The whole app fits: it used about 70 MB of memory here, 133 MB at its busiest,
and the Zero 2 W has 512 MB. It has **not** been tried on a real Zero 2 W.

Use **Raspberry Pi OS Lite (64-bit)**. Do not build the web pages on the Zero: it
is short of memory. Build them on your computer and copy them over. Do **not**
install Node.js on the Zero.

In Raspberry Pi Imager, set a host name (here `a1pi`), a user name, your Wi-Fi,
and switch SSH on. Then connect:

```bash
ssh YOUR-PI-USER@a1pi.local
```

On the Zero:

```bash
sudo apt update
```

```bash
sudo apt install -y git python3 python3-venv
```

```bash
git clone https://github.com/tandonayaan-glitch/printing.git
```

On your computer, inside its copy of the project (after `git pull` and
`python install.py`):

```bash
scp -r frontend/dist YOUR-PI-USER@a1pi.local:printing/frontend/
```

Back on the Zero:

```bash
cd printing
```

```bash
bash server/linux/install.sh
```

```bash
sudo loginctl enable-linger $USER
```

Then set your sign-in as above, or open it from anywhere as below. After an
update, copy `frontend/dist` again.

## Open it from anywhere

This puts your printer's controls on the public internet. Anyone can reach the
sign-in page, so use **Google sign-in only**: just your listed accounts get in,
and passwords are switched off. Turn on 2-step verification on those accounts.
Whoever gets into one can heat and move the printer.

No router changes or domain are needed. [Tailscale Funnel](https://tailscale.com/docs/features/tailscale-funnel)
gives the Pi a public `https://` address. Only the Pi needs Tailscale
([install guide](https://tailscale.com/docs/install/rpi)).

```bash
curl -fsSL https://tailscale.com/install.sh | sh
```

```bash
sudo tailscale up
```

```bash
sudo tailscale funnel --bg 8000
```

The first time, it prints a link to approve Funnel. Then it shows your address,
like `https://a1pi.your-tailnet.ts.net`:

```bash
tailscale funnel status
```

In [Google Cloud Console](https://console.cloud.google.com/apis/credentials) open
your OAuth client and add this redirect address (with your own name):

```text
https://a1pi.your-tailnet.ts.net/api/auth/google/callback
```

Then on the Pi, in the `printing` folder:

```bash
.venv/bin/python run.py --set-google
```

Paste the client ID and secret, type your two addresses with a comma between
them, and give the `https://...ts.net` address.

```bash
systemctl --user restart a1studio
```

Switch public access off again:

```bash
sudo tailscale funnel reset
```

Do not run `--disable-google` while Funnel is on.

## Windows (PowerShell)

Install [Python](https://www.python.org/downloads/) (tick "Add to PATH"),
[Node.js](https://nodejs.org/) and [Git](https://git-scm.com/download/win).

```powershell
git clone https://github.com/tandonayaan-glitch/printing.git
```

```powershell
cd printing
```

```powershell
python install.py
```

```powershell
.\.venv\Scripts\python.exe run.py
```

Open <http://localhost:8000>. Other devices on your Wi-Fi:

```powershell
.\.venv\Scripts\python.exe run.py --lan
```

Google sign-in (up to five addresses, commas between them):

```powershell
.\.venv\Scripts\python.exe run.py --set-google
```

Back to username and password:

```powershell
.\.venv\Scripts\python.exe run.py --disable-google
```

Update: `git pull`, then `python install.py`. Stop: Ctrl+C.

## Mac or Linux computer

```bash
git clone https://github.com/tandonayaan-glitch/printing.git
```

```bash
cd printing
```

```bash
python3 install.py
```

```bash
python3 run.py
```

Add `--lan` for other devices, `--set-account` or `--set-google` for sign-in.
Update: `git pull`, then `python3 install.py`. Stop: Ctrl+C.

## Android phone (Termux, runs the whole app)

Install Termux (and Termux:Boot to start after a restart).

```bash
pkg install -y git
```

```bash
git clone https://github.com/tandonayaan-glitch/printing.git
```

```bash
cd printing
```

```bash
bash server/termux/install.sh
```

```bash
.venv/bin/python run.py --set-account
```

```bash
a1studio-start
```

## Phone, tablet or iPad (just using it)

Nothing to install. Open the app's address in the browser, sign in, then use
**Add to Home Screen**.

## Gateway only (the app runs elsewhere)

Skip this when the Pi runs the whole app. First create a pairing code in the app
under **Connectivity**. Then on a Pi or Linux box:

```bash
git clone https://github.com/tandonayaan-glitch/printing.git
```

```bash
cd printing
```

```bash
bash gateway/linux/install.sh
```

```bash
~/.local/bin/a1gateway setup
```

```bash
systemctl --user start a1gateway
```

```bash
journalctl --user -u a1gateway -f
```

On Termux use `bash gateway/termux/install.sh`, then `a1gateway setup`, then
`a1gateway-start`.

## ESP32-S3 gateway (basic controls only)

Install [ESP-IDF 5.4](https://docs.espressif.com/projects/esp-idf/), then:

```bash
cd gateway/esp32
```

```bash
idf.py set-target esp32s3
```

```bash
idf.py build flash monitor
```

Then type into the serial monitor, one line at a time:

```text
set wifi_ssid <name>
set wifi_pass <password>
set server http://<app-computer-address>:8000
restart
pair <code from Connectivity>
set printer_ip <printer address>
set serial <printer serial>
set access_code <LAN access code>
restart
```

## ESP32 queue only

Read [queue32/README.md](queue32/README.md) first. Put MicroPython on the board,
then from the `queue32` folder copy `config.example.py` to `config.py`, fill it
in, and:

```bash
pip install mpremote
```

```bash
mpremote cp engine.py link.py web.py main.py config.py bambu_ca.pem :
```

```bash
mpremote reset
```

## Developers

```bash
python3 install.py --dev
```

```bash
cd backend && ../.venv/bin/python -m pytest
```

```bash
cd frontend && npm run check
```
