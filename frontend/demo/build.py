"""Build the demo into one self-contained HTML file: demo/dist/a1-studio-demo.html

With data/demo-access.json ({"emails": [...]}) and Google sign-in set up in A1 Studio,
the page asks for one of those Google accounts first (see gate.js).
"""
import hashlib
import json
import re
import shutil
import sqlite3
import subprocess
from pathlib import Path

here = Path(__file__).resolve().parent
subprocess.run([shutil.which("npx") or "npx", "vite", "build", "--config", str(here / "vite.config.ts")], cwd=here.parent, check=True)
dist = here / "dist"
page = (dist / "index.html").read_text(encoding="utf-8")
css = "".join(p.read_text(encoding="utf-8") for p in dist.glob("assets/*.css"))
js = "".join(p.read_text(encoding="utf-8") for p in dist.glob("assets/*.js")).replace("</script", "<\\/script")
page = re.sub(r"<script[^>]*></script>", "", page)
page = re.sub(r'<link rel="stylesheet"[^>]*>', "", page)
page = page.replace("</head>", f"<style>{css}</style>\n</head>")


def gate():
    """The sign-in settings, or None. Only the public client ID is read, never the secret."""
    data = here.parent.parent / "data"
    access = data / "demo-access.json"
    if not access.exists():
        return None
    db = sqlite3.connect(f"file:{(data / 'a1studio.db').as_posix()}?mode=ro", uri=True)
    row = db.execute("SELECT value FROM settings WHERE key='google'").fetchone()
    db.close()
    if not row:
        raise SystemExit("data/demo-access.json needs Google sign-in set up in A1 Studio first")
    emails = json.loads(access.read_text(encoding="utf-8"))["emails"]
    return {"clientId": json.loads(row[0])["client_id"],
            "allowed": [hashlib.sha256(e.strip().lower().encode()).hexdigest() for e in emails]}


settings = gate()
if settings:
    screen = ('<div id="gate" style="min-height:100vh;display:grid;place-content:center;justify-items:center;gap:16px;'
              'font-family:system-ui,sans-serif;text-align:center;padding:24px"><h1>A1 Studio demo</h1>'
              '<p>Sign in with an approved Google account.</p><div id="gate-button"></div><p id="gate-note" role="alert"></p></div>')
    code = f"const GATE = {json.dumps(settings)};\n" + (here / "gate.js").read_text(encoding="utf-8")
    page = page.replace("</body>", f'{screen}\n<script type="text/plain" id="demo-app">{js}</script>\n'
                                   f'<script>{code}</script>\n</body>')
else:
    print("WARNING: no data/demo-access.json, so this demo has NO sign-in screen")
    page = page.replace("</body>", f'<script type="module">{js}</script>\n</body>')
(dist / "a1-studio-demo.html").write_text(page, encoding="utf-8")
print(len(page) // 1024, "KB")
