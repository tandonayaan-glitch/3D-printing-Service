"""Run on a computer: check a sliced file and copy it to the printer's SD card.

Prints what to type on the queue page. It starts nothing.
"""
import argparse
import getpass
import hashlib
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from a1studio import threemf  # noqa: E402
from a1studio.printer.ftps import FtpsStorage  # noqa: E402


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", type=Path)
    parser.add_argument("--printer", required=True, help="printer IP address")
    parser.add_argument("--serial", required=True)
    args = parser.parse_args()
    meta = threemf.parse(args.file)
    for plate in meta["plates"]:
        if plate["errors"]:
            sys.exit("; ".join(plate["errors"]))
    stem = re.sub(r"(\.gcode)?\.3mf$", "", args.file.name, flags=re.I)
    name = (re.sub(r"[^A-Za-z0-9._-]+", "_", stem).strip("_.")[:60] or "job") + ".gcode.3mf"
    code = getpass.getpass("Printer access code (hidden): ")
    FtpsStorage(args.printer, args.serial, code).upload(args.file, name)
    print("Copied to the printer. On the queue page add:")
    print("  file:", name)
    print("  plates:", ", ".join(str(p["index"]) for p in meta["plates"]))
    print("  md5 (optional):", hashlib.md5(args.file.read_bytes()).hexdigest())


if __name__ == "__main__":
    main()
