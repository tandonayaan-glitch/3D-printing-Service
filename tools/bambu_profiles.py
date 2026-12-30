"""Flatten the slicer's inherited profiles so its command line accepts them."""
import json
import pathlib
import sys

base, out = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])


def load(kind: str, name: str) -> dict:
    data = json.loads((base / kind / f"{name}.json").read_text())
    if data.get("inherits"):
        data = {**load(kind, data["inherits"]), **data}
    for include in data.pop("include", []) or []:
        extra = load(kind, include)
        data.update({k: v for k, v in extra.items() if k not in ("name", "type", "instantiation")})
    return data


for kind, name, target in (
    ("machine", "Bambu Lab A1 0.4 nozzle", "machine.json"), ("process", "0.20mm Standard @BBL A1", "process.json"),
    ("filament", "Bambu PLA Basic @BBL A1", "fil1.json"), ("filament", "Bambu PLA Basic @BBL A1", "fil2.json"),
):
    profile = load(kind, name)
    profile.pop("inherits", None)
    (out / target).write_text(json.dumps({**profile, "from": "system"}))
