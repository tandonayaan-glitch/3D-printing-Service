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

- Sign in with a username and password (`run.py --set-account`). Google does not
  accept a plain home-network address, so Google sign-in only works in a browser
  on the device itself.
- Enter the printer under Settings. The library and queue start empty. To bring
  them across, stop A1 Studio on both machines and copy the `data` folder. It
  holds your keys: move it by USB or your own network, never through GitHub.
- Run **one** A1 Studio per printer. Two queues could start prints over each other.
- Never forward port 8000 on your router.
