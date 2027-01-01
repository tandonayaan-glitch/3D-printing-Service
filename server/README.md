# A1 Studio on a Raspberry Pi or Android phone

This runs the **whole app**, so the queue keeps going with your computer off. The
[gateway](../GATEWAY_ARCHITECTURE.md) is different: it only relays, never queues.

Neither script has been run on a real Pi or phone yet. The device must be on the
same network as the printer.

## Get the project

```bash
git clone --branch claude/vibrant-wozniak-ln6gwo https://github.com/tandonayaan-glitch/3D-printing-Service.git
```

```bash
cd 3D-printing-Service
```

## Raspberry Pi (64-bit Raspberry Pi OS)

```bash
bash server/linux/install.sh
```

## Android (Termux)

Install Git first with `pkg install git`, then:

```bash
bash server/termux/install.sh
```

## Afterwards

Do these in order. "The Pi" below means the Pi or the phone. Run the commands
inside the `3D-printing-Service` folder.

### 1. Stop A1 Studio on your old computer

Only **one** copy may run per printer, or two queues could start prints on top of
each other. On Windows, press Ctrl+C in the window running it, or restart the PC
and don't start it again.

### 2. Choose: start empty, or bring your things

**Start empty** if you have nothing to keep. Go to step 3.

**Bring your things** to keep your library, queue, history and printer settings.
They are all in the `data` folder.

1. Stop A1 Studio on the Pi: `systemctl --user stop a1studio`
   (on a phone, press Ctrl+C twice).
2. Set the Pi's empty folder aside: `mv data data-empty`
3. Copy `data` from your old computer.
   - Pi, with SSH switched on, run this on the old computer:
     `scp -r data YOUR-PI-USER@YOUR-PI-NAME.local:3D-printing-Service/`
   - Phone: copy `data` to its Downloads folder by USB, then in Termux run
     `termux-setup-storage` and `cp -r ~/storage/downloads/data .`
4. If you used Google sign-in on the old computer, switch it off here, or other
   devices cannot get in: `.venv/bin/python run.py --disable-google`

`data` holds your keys. Move it only by USB or your own network, never GitHub.
Delete the copy in Downloads afterwards.

### 3. Set your username and password

```bash
.venv/bin/python run.py --set-account
```

Type a username, then a password twice (10 characters or more; nothing shows as
you type). Use one that is not your name or a year. Google sign-in does not work
from other devices here, because Google refuses plain home-network addresses.

### 4. Start it

- Pi: `systemctl --user restart a1studio`
- Phone: `a1studio-start`

### 5. Open it

On a phone or computer on the same Wi-Fi, go to `http://YOUR-PI-NAME.local:8000`.
If that name does not work, use the Pi's IP address (`hostname -I` shows it),
for example `http://192.168.1.50:8000`.

### 6. Connect the printer

Skip this if you brought `data` across and the printer already shows.

1. On the A1's screen, turn on **LAN Only Mode**, then **Developer Mode**.
   Put a microSD card in. (LAN Only Mode disconnects Bambu's cloud and Handy app.)
2. In A1 Studio open **Settings** and enter the printer's IP address, serial
   number and access code.
3. Press **Test connection**, then **Save and connect**.
4. Follow [HARDWARE_TESTING.md](../HARDWARE_TESTING.md) and stay by the printer
   the first time.

### 7. Start the queue

The queue is paused after every restart, including a power cut. Check the plate,
then press **Resume** on the Queue page.

### Later

- Update: `git pull`, then run the install script again.
- Forgot the password: `.venv/bin/python run.py --reset-password`
- Never forward port 8000 on your router.
