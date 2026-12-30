"""Check that the slicer honoured the paint and that A1 Studio reads its output."""
import collections
import pathlib
import re
import sys
import zipfile

from a1studio import threemf, toolpath

path = pathlib.Path(sys.argv[1])
gcode = zipfile.ZipFile(path).read("Metadata/plate_1.gcode").decode()
changes = collections.Counter(re.findall(r"^(T[01])\b", gcode, re.M))
plate = threemf.parse(path)["plates"][0]
tools = toolpath.extract(path, plate["gcode"])["tools"]
assert changes["T0"] and changes["T1"], f"only one filament used: {changes}"
assert len(plate["filaments"]) == 2 and not plate["errors"], plate
assert set(tools) == {"0", "1"}, list(tools)
print(f"OK sliced with tool changes {dict(changes)}; A1 Studio read {len(plate['filaments'])} filaments, no errors")
