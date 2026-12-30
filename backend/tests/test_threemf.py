import zipfile

import pytest

from a1studio import threemf
from conftest import make_3mf


def test_multiple_plates(tmp_path):
    meta = threemf.parse(make_3mf(tmp_path / "a.3mf", plates=(1, 3)))
    assert [p["index"] for p in meta["plates"]] == [1, 3]
    plate = meta["plates"][0]
    assert plate["print_seconds"] == 3605 and plate["weight_g"] == 12.5
    assert plate["nozzle_diameter"] == 0.4 and plate["layers"] == 120 and plate["layer_height"] == 0.2
    assert plate["objects"] == [{"id": 101, "name": "cube.stl"}]
    assert plate["filaments"][0]["material"] == "PLA" and not plate["errors"]


def test_missing_slice_info_falls_back_to_gcode_header(tmp_path):
    plate = threemf.parse(make_3mf(tmp_path / "a.3mf", slice_info=False))["plates"][0]
    assert plate["print_seconds"] == 3605 and plate["weight_g"] is None
    assert plate["nozzle_diameter"] == 0.4 and plate["filaments"][0]["material"] == "PLA"


def test_wrong_printer_and_overheat_and_checksum(tmp_path):
    plate = threemf.parse(make_3mf(tmp_path / "a.3mf", model_id="C12", temp=320, bad_md5=True))["plates"][0]
    text = " ".join(plate["errors"])
    assert "not the Bambu Lab A1" in text and "320" in text and "checksum" in text


@pytest.mark.parametrize("name", ["../evil", "/abs", "a\\..\\b", "C:/x"])
def test_path_traversal_rejected(tmp_path, name):
    path = make_3mf(tmp_path / "a.3mf", extra={name: "x"})
    with pytest.raises(threemf.InvalidArchive):
        threemf.parse(path)


def test_invalid_archives(tmp_path):
    junk = tmp_path / "junk.3mf"
    junk.write_bytes(b"not a zip")
    with pytest.raises(threemf.InvalidArchive):
        threemf.parse(junk)
    project = tmp_path / "project.3mf"
    with zipfile.ZipFile(project, "w") as z:
        z.writestr("3D/3dmodel.model", "<model/>")
    with pytest.raises(threemf.InvalidArchive, match="no sliced G-code"):
        threemf.parse(project)


def test_zip_bomb_rejected(tmp_path):
    path = tmp_path / "bomb.3mf"
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("Metadata/plate_1.gcode", b"\0" * (20 * 1024 * 1024))
    with pytest.raises(threemf.InvalidArchive, match="ratio"):
        threemf.parse(path)


def test_entity_expansion_rejected(tmp_path):
    path = tmp_path / "xxe.3mf"
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("Metadata/plate_1.gcode", "G28\n")
        z.writestr("Metadata/slice_info.config", '<!DOCTYPE c [<!ENTITY a "aaaa">]><config>&a;</config>')
    with pytest.raises(threemf.InvalidArchive):
        threemf.parse(path)


def test_upload_dedupes_and_preserves_original(authed, tmp_path, services):
    source = make_3mf(tmp_path / "a.3mf")
    data = source.read_bytes()
    first = authed.post("/api/files", files={"file": ("../../Cube.gcode.3mf", data)}).json()
    assert first["file"]["name"] == "Cube.gcode.3mf" and not first["duplicate"]
    assert authed.post("/api/files", files={"file": ("b.gcode.3mf", data)}).json()["duplicate"]
    file_id = first["file"]["id"]
    assert authed.get(f"/api/files/{file_id}/download").content == data
    assert authed.get(f"/api/files/{file_id}/plates/1/thumbnail").status_code == 200
    bad = authed.post("/api/files", files={"file": ("x.stl", b"solid")})
    assert bad.status_code == 422
    assert not list(services.settings.data_dir.glob("*.upload"))
