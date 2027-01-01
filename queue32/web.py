"""The small web page and its API. Password protected, for your home network only."""
import binascii
import json
import time

MAX_WRONG = 5
LOCK_SECONDS = 300
_wrong = [0, 0]  # wrong passwords in a row, and when the lock ends


def _same(a, b):
    """Compare without stopping early, so timing says nothing about the password."""
    difference = len(a) ^ len(b)
    for x, y in zip(a, b):
        difference |= ord(x) ^ ord(y)
    return difference == 0

PAGE = """<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><title>Print queue</title>
<style>body{font:16px system-ui;max-width:34rem;margin:auto;padding:1rem}button,input{font:inherit;padding:.5rem;margin:.2rem 0;border-radius:.6rem;border:1px solid #888}
button{cursor:pointer}li{margin:.6rem 0}.w{color:#b45309}</style>
<h2>Print queue</h2><p id=s></p><p class=w id=r></p>
<p><button onclick="go('resume')">Resume queue</button> <button onclick="go('pause')">Pause queue</button>
<button onclick="if(confirm('Is the plate really empty?'))go('clear')">Plate is clear</button></p>
<p><button onclick="go('print/pause')">Pause print</button> <button onclick="go('print/resume')">Resume print</button>
<button onclick="if(confirm('Stop this print?'))go('print/stop')">Stop print</button></p>
<ol id=l></ol><h3>Add</h3><form id=f>
<input name=file placeholder="file.gcode.3mf on the SD card" required style=width:100%><br>
Plate <input name=plate value=1 size=3> Copies <input name=copies value=1 size=4 placeholder=forever><br>
AMS slots <input name=ams size=8 placeholder="empty, or 0"><br>
<label><input type=checkbox name=auto> Start without me (the file's own G-code clears the bed)</label><br><button>Add</button></form>
<script>
const api=(p,b)=>fetch('/api/'+p,b===undefined?{}:{method:'POST',headers:{'X-Queue':'1'},body:JSON.stringify(b)}).then(async r=>{const j=await r.json();if(!r.ok)throw Error(j.error);return j});
const go=(p,b={})=>api(p,b).then(load).catch(e=>alert(e.message));
function load(){api('state').then(q=>{s.textContent=(q.connected?'Printer '+(q.state||'...'):'Printer not connected')+' | Queue '+(q.paused?'paused':'running')+(q.plate_clear?' | plate clear':'');
r.textContent=q.reason||'';l.textContent='';for(const i of q.items){const li=document.createElement('li');
li.textContent=i.file+' plate '+i.plate+': '+i.done+'/'+(i.copies??'forever')+(i.failed?', '+i.failed+' failed':'')+(i.auto?' (auto)':'')+(q.printing===i.id?' printing ':' ');
const b=document.createElement('button');b.textContent='Remove';b.onclick=()=>go('remove',{id:i.id});li.append(b);l.append(li)}})}
f.onsubmit=e=>{e.preventDefault();const d=Object.fromEntries(new FormData(f));d.auto=!!d.auto;d.ams=d.ams?d.ams.split(',').map(Number):[];
if(!d.auto||confirm('Print without anyone checking the plate? Anything on it gets hit.'))go('add',d)};
load();setInterval(load,3000)
</script>"""


def handle(engine, password, method, path, headers, body):
    """Return (status, content type, text). headers have lower-case names."""
    expected = "Basic " + binascii.b2a_base64(("queue:" + password).encode()).decode().strip()
    given = headers.get("authorization", "")
    if time.time() < _wrong[1]:
        return 429, "text/plain", "Too many wrong passwords; wait five minutes"
    if not _same(given, expected):
        if given:  # a browser's first request has none; that is not a guess
            _wrong[0] += 1
            if _wrong[0] >= MAX_WRONG:
                _wrong[0], _wrong[1] = 0, time.time() + LOCK_SECONDS
        return 401, "text/plain", "Sign in as 'queue'"
    _wrong[0] = 0
    if method == "GET" and path == "/":
        return 200, "text/html", PAGE
    if method == "GET" and path == "/api/state":
        return 200, "application/json", json.dumps(engine.view())
    # A custom header cannot be sent by another website without permission.
    if method != "POST" or headers.get("x-queue") != "1":
        return 403, "application/json", '{"error":"Refused"}'
    try:
        data = json.loads(body or "{}")
        if path == "/api/add":
            engine.add(data.get("file", ""), data.get("plate", 1), data.get("copies", 1),
                       data.get("auto") is True, data.get("ams"), data.get("md5", ""))
        elif path == "/api/remove":
            engine.remove(int(data["id"]))
        elif path == "/api/resume":
            engine.resume()
        elif path == "/api/pause":
            engine.pause()
        elif path == "/api/clear":
            engine.confirm_clear()
        elif path.startswith("/api/print/"):
            engine.control(path[len("/api/print/"):])
        else:
            return 404, "application/json", '{"error":"Unknown"}'
    except (ValueError, KeyError, TypeError) as exc:
        return 400, "application/json", json.dumps({"error": str(exc)})
    return 200, "application/json", "{}"
