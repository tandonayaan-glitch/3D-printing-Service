import io
import zipfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from a1studio.app import create_app
from a1studio.config import Settings
from a1studio.services import Services

PNG = (b"\x89PNG\r\n\x1a\n" + b"\0" * 32)


def make_3mf(path: Path, plates=(1,), *, nozzle="0.4", model_id="N2S", material="PLA",
             slice_info=True, extra=None, temp=220, bad_md5=False, filaments=1) -> Path:
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("3D/3dmodel.model", "<model/>")
        info = ["<config>"]
        for p in plates:
            gcode = (
                "; HEADER_BLOCK_START\n; model printing time: 50m 0s; total estimated time: 1h 0m 5s\n"
                "; total layer number: 120\n; max_z_height: 24.00\n; HEADER_BLOCK_END\n"
                f"; layer_height = 0.2\n; nozzle_diameter = {nozzle}\n; printer_model = Bambu Lab A1\n"
                f"; filament_type = {material}\n; plate {p}\nM140 S60\nM104 S{temp}\nG28\nG1 X10 E1\n"
            )
            z.writestr(f"Metadata/plate_{p}.gcode", gcode)
            if bad_md5:
                z.writestr(f"Metadata/plate_{p}.gcode.md5", "0" * 32)
            z.writestr(f"Metadata/plate_{p}.png", PNG)
            fils = "".join(
                f'<filament id="{n}" type="{material}" color="#00FF00" used_g="12.5" used_m="4.2"/>'
                for n in range(1, filaments + 1))
            info.append(
                f'<plate><metadata key="index" value="{p}"/>'
                f'<metadata key="printer_model_id" value="{model_id}"/>'
                f'<metadata key="nozzle_diameters" value="{nozzle}"/>'
                '<metadata key="prediction" value="3605"/><metadata key="weight" value="12.50"/>'
                f'<object identify_id="{100 + p}" name="cube.stl"/>{fils}</plate>')
        info.append("</config>")
        if slice_info:
            z.writestr("Metadata/slice_info.config", "".join(info))
        for name, data in (extra or {}).items():
            z.writestr(name, data)
    return path


@pytest.fixture
def services(tmp_path, monkeypatch):
    monkeypatch.setenv("A1STUDIO_DATA_DIR", str(tmp_path / "data"))
    s = Services(Settings(), sim_auto=False)
    yield s
    s.close()


@pytest.fixture
def sim(services):
    """Connected simulator, advanced manually with sim.step()."""
    services.use_simulator()
    return services.manager.link


@pytest.fixture
def client(services):
    with TestClient(create_app(services, background=False), client=("127.0.0.1", 50000)) as c:
        yield c


@pytest.fixture
def authed(client):
    r = client.post("/api/auth/setup", json={"username": "admin", "password": "correct-horse-battery"})
    assert r.status_code == 200, r.text
    client.headers["X-CSRF-Token"] = r.json()["csrf"]
    return client


@pytest.fixture
def add_file(services, tmp_path):
    counter = {"n": 0}

    def add(name="part.gcode.3mf", **kwargs):
        counter["n"] += 1
        source = make_3mf(tmp_path / f"src{counter['n']}.3mf",
                          extra={f"n{counter['n']}.txt": "x"}, **kwargs)
        return services.library.add(source, name)[0]

    return add
