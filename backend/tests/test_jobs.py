import pytest

from a1studio.errors import NeedsConfirmation, Refused


def finish(services, sim, park=False):
    """Drive the simulator from PREPARE to FINISH."""
    for _ in range(400):
        sim.step(30)
        if services.manager.state.gcode_state in ("FINISH", "FAILED"):
            if not park:  # parking has its own tests; here only the queue is of interest
                services.db.set_setting("park_z", None)
            return
    raise AssertionError("print never finished")


def projects(sim):
    return [m["print"] for m in sim.received if m.get("print", {}).get("command") == "project_file"]


def clear_and_tick(services):
    services.jobs.confirm_plate_clear()
    services.jobs.tick()


def test_print_now(services, sim, add_file):
    f = add_file()
    with pytest.raises(NeedsConfirmation, match="plate"):
        services.jobs.start(f["id"], 1, {})
    print_id = services.jobs.start(f["id"], 1, {}, plate_confirmed=True)
    sent = projects(sim)[0]
    assert sent["param"] == "Metadata/plate_1.gcode" and sent["md5"] == f["md5"]
    assert sent["url"].startswith("file:///sdcard/") and sent["use_ams"] is False
    assert not services.control.plate_clear
    with pytest.raises(Refused):
        services.jobs.start(f["id"], 1, {}, plate_confirmed=True)
    finish(services, sim)
    assert services.db.one("SELECT state FROM prints WHERE id=?", (print_id,))["state"] == "success"


def test_blocking_checks(services, sim, add_file):
    wrong = add_file(nozzle="0.6")
    with pytest.raises(Refused, match="0.6 mm"):
        services.jobs.start(wrong["id"], 1, {}, plate_confirmed=True)
    petg = add_file(material="PETG")
    with pytest.raises(NeedsConfirmation, match="PETG"):
        services.jobs.start(petg["id"], 1, {}, plate_confirmed=True)
    multi = add_file(filaments=2)
    with pytest.raises(Refused, match="AMS"):
        services.jobs.start(multi["id"], 1, {}, plate_confirmed=True)
    other = add_file(model_id="C12")
    with pytest.raises(Refused):
        services.jobs.add(other["id"], 1)
    assert not projects(sim)


def test_tampered_file_is_not_sent(services, sim, add_file):
    f = add_file()
    path = services.library.path_of(f)
    path.chmod(0o600)
    path.write_bytes(path.read_bytes() + b"x")
    with pytest.raises(Refused, match="changed on disk"):
        services.jobs.start(f["id"], 1, {}, plate_confirmed=True)


def test_queue_requires_plate_confirmation_each_copy(services, sim, add_file):
    a, b = add_file("a.gcode.3mf"), add_file("b.gcode.3mf")
    services.jobs.add(a["id"], 1, copies=2)
    services.jobs.add(b["id"], 1, copies=1)
    services.jobs.set_paused(False)
    services.jobs.tick()
    assert not projects(sim)                      # plate not confirmed
    names = []
    for _ in range(3):
        clear_and_tick(services)
        services.jobs.tick()                      # repeated ticks must not duplicate
        names.append(projects(sim)[-1]["subtask_name"][0])
        finish(services, sim)
        services.jobs.tick()
    assert names == ["a", "a", "b"] and len(projects(sim)) == 3
    assert [i["state"] for i in services.jobs.overview()["items"]] == ["done", "done"]


def test_infinite_repeat_and_priority(services, sim, add_file):
    a, b = add_file("a.gcode.3mf"), add_file("b.gcode.3mf")
    services.jobs.add(a["id"], 1, copies=1)
    services.jobs.add(b["id"], 1, copies=None, priority=5)
    services.jobs.set_paused(False)
    for _ in range(3):
        clear_and_tick(services)
        finish(services, sim)
    overview = services.jobs.overview()
    assert overview["has_unlimited"]
    top = overview["items"][0]
    assert top["completed"] == 3 and top["remaining"] is None and top["state"] == "pending"
    assert overview["remaining_seconds"] == 3605


def test_failure_pauses_queue_and_counts(services, sim, add_file):
    f = add_file()
    services.jobs.add(f["id"], 1, copies=3)
    services.jobs.set_paused(False)
    clear_and_tick(services)
    sim.step(60)
    sim.inject_error()
    assert services.jobs.paused
    item = services.jobs.overview()["items"][0]
    assert item["failed"] == 1 and item["completed"] == 0 and item["state"] == "pending"
    clear_and_tick(services)
    assert len(projects(sim)) == 1
    kinds = {e["kind"] for e in services.db.all("SELECT kind FROM events")}
    assert {"printer_error", "print"} <= kinds


def test_user_stop_is_cancelled(services, sim, add_file):
    services.jobs.start(add_file()["id"], 1, {}, plate_confirmed=True)
    sim.step(60)
    services.control.stop(confirm=True)
    assert services.db.one("SELECT state FROM prints")["state"] == "cancelled"


def test_rejected_start_is_not_counted_and_pauses(services, sim, add_file):
    f = add_file()
    item = services.jobs.add(f["id"], 1)
    services.jobs.set_paused(False)
    services.jobs.confirm_plate_clear()
    sim.reject_with = "busy"
    services.jobs.tick()
    assert services.jobs.paused and services.control.plate_clear
    assert services.db.one("SELECT state FROM queue WHERE id=?", (item,))["state"] == "pending"


def test_silent_printer_times_out_without_resend(services, sim, add_file, monkeypatch):
    import a1studio.monitor as monitor

    real = services.manager.send
    services.jobs.add(add_file()["id"], 1, copies=2)
    services.jobs.set_paused(False)
    services.jobs.confirm_plate_clear()
    sim.silent = True
    monkeypatch.setattr(services.manager, "send", lambda p, timeout=5.0: real(p, timeout=0.05))
    services.jobs.tick()
    services.jobs.tick()
    assert len(projects(sim)) == 1
    monkeypatch.setattr(monitor, "START_TIMEOUT", -1)
    services.monitor.check_start_timeout()
    assert services.jobs.paused and not services.control.plate_clear
    assert services.db.one("SELECT state FROM prints")["state"] == "unknown"


def test_restart_does_not_resume(services, sim, add_file, tmp_path):
    from a1studio.config import Settings
    from a1studio.services import Services

    services.jobs.add(add_file()["id"], 1)
    services.jobs.set_paused(False)
    services.control.set_plate_clear(True)
    again = Services(Settings(), sim_auto=False)
    assert again.jobs.paused and not again.control.plate_clear
    again.close()


def test_external_print_is_recorded(services, sim):
    sim.data.update(gcode_state="RUNNING", subtask_name="from_phone")
    sim.publish({"pushing": {"command": "pushall"}})
    sim.data.update(gcode_state="FINISH")
    sim.publish({"pushing": {"command": "pushall"}})
    row = services.db.one("SELECT * FROM prints")
    assert (row["source"], row["state"], row["name"]) == ("external", "success", "from_phone")


def test_queue_reorder_remove_and_file_delete(authed, services, sim, add_file):
    f = add_file()
    first = authed.post("/api/queue", json={"file_id": f["id"], "plate": 1, "copies": 50}).json()["id"]
    second = authed.post("/api/queue", json={"file_id": f["id"], "plate": 1, "copies": None}).json()["id"]
    assert authed.post("/api/queue/reorder", json={"ids": [second, first]}).status_code == 200
    assert [i["id"] for i in authed.get("/api/queue").json()["items"]] == [second, first]
    assert authed.delete(f"/api/files/{f['id']}").status_code == 409
    authed.delete(f"/api/queue/{first}")
    authed.delete(f"/api/queue/{second}")
    assert authed.delete(f"/api/files/{f['id']}").status_code == 200
    assert authed.get("/api/analytics?simulated=true").status_code == 200


def test_next_job_includes_remaining_copies_of_the_running_one(services, sim, add_file):
    item = services.jobs.add(add_file()["id"], 1, copies=2)
    services.jobs.set_paused(False)
    clear_and_tick(services)
    assert services.jobs.overview()["next"] == item
    finish(services, sim)
    clear_and_tick(services)
    assert services.jobs.overview()["next"] is None


def sent_options(sim):
    return [m["print"] for m in sim.received if m.get("print", {}).get("command") == "print_option"]


def test_ams_prints_switch_auto_refill_on_first(services, sim, add_file):
    services.jobs.start(add_file()["id"], 1, {"use_ams": True, "ams_mapping": [0]},
                        plate_confirmed=True, accept_warnings=True)
    commands = [m["print"]["command"] for m in sim.received if "print" in m]
    assert commands.index("print_option") < commands.index("project_file")
    assert sent_options(sim)[0]["auto_switch_filament"] is True


def test_auto_refill_respects_being_switched_off(services, sim, add_file):
    services.control.set_option("auto_switch_filament", False)
    services.jobs.start(add_file()["id"], 1, {"use_ams": True, "ams_mapping": [0]},
                        plate_confirmed=True, accept_warnings=True)
    assert [o["auto_switch_filament"] for o in sent_options(sim)] == [False]


def test_external_spool_prints_leave_auto_refill_alone(services, sim, add_file):
    services.jobs.start(add_file()["id"], 1, {}, plate_confirmed=True)
    assert not sent_options(sim)


def flaky_upload(services, monkeypatch, failures):
    import a1studio.jobs
    from a1studio.printer.ftps import StorageError

    monkeypatch.setattr(a1studio.jobs, "UPLOAD_WAIT_S", 0)
    real, calls = services.manager.storage.upload, []

    def upload(*args):
        calls.append(1)
        if len(calls) <= failures:
            raise StorageError("Upload failed: connection reset")
        return real(*args)

    monkeypatch.setattr(services.manager.storage, "upload", upload)
    return calls


def test_a_dropped_upload_is_tried_again(services, sim, add_file, monkeypatch):
    calls = flaky_upload(services, monkeypatch, failures=2)
    services.jobs.start(add_file()["id"], 1, {}, plate_confirmed=True)
    assert len(calls) == 3 and len(projects(sim)) == 1


def test_upload_gives_up_without_starting_anything(services, sim, add_file, monkeypatch):
    calls = flaky_upload(services, monkeypatch, failures=9)
    with pytest.raises(Refused, match="tried 3 times"):
        services.jobs.start(add_file()["id"], 1, {}, plate_confirmed=True)
    assert len(calls) == 3 and not projects(sim)


def test_every_pause_stage_with_advice_is_a_known_one():
    from a1studio.recovery import ATTENTION_STAGES, CRITICAL_STAGES, FIXES

    assert set(FIXES) <= set(ATTENTION_STAGES) | set(CRITICAL_STAGES)
