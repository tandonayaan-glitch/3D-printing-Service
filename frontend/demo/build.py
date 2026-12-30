"""Build the demo into one self-contained HTML file: demo/dist/a1-studio-demo.html"""
import re
import subprocess
from pathlib import Path

here = Path(__file__).resolve().parent
subprocess.run(["npx", "vite", "build", "--config", str(here / "vite.config.ts")], cwd=here.parent, check=True)
dist = here / "dist"
page = (dist / "index.html").read_text()
css = "".join(p.read_text() for p in dist.glob("assets/*.css"))
js = "".join(p.read_text() for p in dist.glob("assets/*.js")).replace("</script", "<\\/script")
page = re.sub(r"<script[^>]*></script>", "", page)
page = re.sub(r'<link rel="stylesheet"[^>]*>', "", page)
page = page.replace("</head>", f"<style>{css}</style>\n</head>")
page = page.replace("</body>", f'<script type="module">{js}</script>\n</body>')
(dist / "a1-studio-demo.html").write_text(page)
print(len(page) // 1024, "KB")
