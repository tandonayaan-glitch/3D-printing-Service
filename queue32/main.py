"""ESP32 entry point (MicroPython). Wi-Fi, clock, printer link, web page."""
import gc
import socket
import time

import config
import engine as engine_module
import link as link_module
import web

STATUS = {200: "OK", 400: "Bad Request", 401: "Unauthorized", 403: "Forbidden", 404: "Not Found",
          429: "Too Many Requests"}


def wifi():
    import network
    station = network.WLAN(network.STA_IF)
    station.active(True)
    if not station.isconnected():
        station.connect(config.WIFI_NAME, config.WIFI_PASSWORD)
        while not station.isconnected():
            time.sleep(1)
    print("Queue page: http://%s/" % station.ifconfig()[0])


def set_clock():
    # Certificates carry dates, so the board needs the time before it can check one.
    import ntptime
    while True:
        try:
            ntptime.settime()
            return
        except OSError:
            time.sleep(3)


def serve(server, queue):
    try:
        client, _ = server.accept()
    except OSError:
        return
    try:
        client.settimeout(3)
        # Bounded reads: a long line must not fill the board's memory.
        method, path = client.readline(512).decode().split()[:2]
        headers = {}
        while len(headers) < 40:
            line = client.readline(512).decode().strip()
            if not line:
                break
            name, _, value = line.partition(":")
            headers[name.lower()] = value.strip()
        length = min(int(headers.get("content-length", 0)), 2048)
        body = b""
        while len(body) < length:
            part = client.read(length - len(body))
            if not part:
                break
            body += part
        status, kind, text = web.handle(queue, config.PAGE_PASSWORD, method, path, headers, body.decode())
        data = text.encode()
        extra = 'WWW-Authenticate: Basic realm="queue"\r\n' if status == 401 else ""
        client.write(("HTTP/1.1 %d %s\r\nContent-Type: %s\r\nContent-Length: %d\r\n%sCache-Control: no-store\r\n"
                      "Connection: close\r\n\r\n" % (status, STATUS[status], kind, len(data), extra)).encode())
        client.write(data)
    except (OSError, ValueError):
        pass
    finally:
        client.close()


def run():
    if len(config.PAGE_PASSWORD) < 8:
        raise ValueError("Set PAGE_PASSWORD (8 characters or more) in config.py")
    wifi()
    set_clock()
    with open("bambu_ca.pem", "rb") as handle:
        ca = handle.read()
    printer = link_module.Link(config.PRINTER_IP, config.PRINTER_SERIAL, config.PRINTER_ACCESS_CODE, ca)
    queue = engine_module.Engine("queue.json", printer.publish)
    printer.on_report = queue.on_report
    server = socket.socket()
    server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    server.bind(("0.0.0.0", 80))
    server.listen(2)
    server.setblocking(False)
    retry_at = 0
    while True:
        try:
            if not printer.sock:
                queue.on_disconnect()
                if time.time() >= retry_at:
                    retry_at = time.time() + 10
                    wifi()
                    gc.collect()
                    printer.connect()
                    queue.on_connect()
            if printer.sock:
                printer.poll()
        except (OSError, ValueError) as exc:
            print("Printer:", exc)
            printer.close()
        queue.tick()
        serve(server, queue)
        gc.collect()
        time.sleep(0.05)


run()
