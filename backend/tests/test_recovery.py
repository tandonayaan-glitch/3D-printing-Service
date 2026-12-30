"""Interruptions are simulated; nothing here touches hardware."""
import time

import pytest

from a1studio.errors import NeedsConfirmation, Refused
from a1studio.recovery import classify_pause
from test_jobs import projects
from test_review_fixes import report


@pytest.fixture
def printing(services, sim, add_file):
    services.jobs.start(add_file()["id"], 1, {}, plate_confirmed=True)
    report(sim, gcode_state="RUNNING", mc_percent=40, layer_num=48, stg_cur=0)
    assert services.recovery.session()["state"] == "PRINTING"
    return services.recovery


def states(services):
    return [r["state"] for r in services.db.all("SELECT state FROM recovery_events ORDER BY id")]


def resumes(sim):
    return [m for m in sim.received if m.get("print", {}).get("command") == "resume"]


def outage(sim, **after):
    sim.silent = True
    sim.set_online(False)
    sim.set_online(True)
    sim.silent = False
    report(sim, **after)


def test_network_drop_while_printer_keeps_printing(services, sim, printing):
    outage(sim, gcode_state="RUNNING")
    assert states(services) == ["PRINTER_OFFLINE", "RECONNECTING", "CHECKING_RECOVERY", "RECOVERED", "PRINTING"]
    assert len(projects(sim)) == 1 and not resumes(sim)
    assert services.db.one("SELECT state FROM prints")["state"] == "printing"


def test_reboot_waits_for_the_printer_and_never_resends(services, sim, printing):
    outage(sim, gcode_state="IDLE", subtask_name="", home_flag=0)
    session = printing.session()
    assert session["state"] == "WAITING_FOR_CONFIRMATION" and session["last"]["layer"] == 48
    assert services.db.one("SELECT state FROM prints")["state"] == "printing"
    for _ in range(3):
        printing.tick()
        services.jobs.tick()
        report(sim)
    assert len(projects(sim)) == 1 and not resumes(sim)
    with pytest.raises(Refused, match="interrupted"):
        services.control.home(confirm=True)
    # The person resumes on the printer's own screen.
    report(sim, gcode_state="RUNNING", subtask_name=session["record"]["name"])
    assert printing.session()["state"] == "PRINTING" and "RECOVERED" in states(services)


def test_recovery_window_expires(services, sim, printing):
    outage(sim, gcode_state="IDLE", subtask_name="")
    services.db.execute("UPDATE recovery_sessions SET interrupted_at=?", (time.time() - 7200,))
    printing.tick()
    assert services.db.one("SELECT state FROM prints")["state"] == "failed"
    assert "UNRECOVERABLE" in states(services) and services.jobs.paused


def test_resume_failed_code_is_unrecoverable(services, sim, printing):
    outage(sim, gcode_state="FAILED", print_error=0x0300400D)
    assert "UNRECOVERABLE" in states(services)
    assert services.db.one("SELECT state FROM prints")["state"] == "failed"


def test_abandon_requires_confirmation(services, sim, printing):
    with pytest.raises(Refused, match="Stop"):
        printing.abandon(True)
    outage(sim, gcode_state="IDLE", subtask_name="")
    with pytest.raises(NeedsConfirmation):
        printing.abandon()
    printing.abandon(True)
    assert printing.overview()["state"] == "IDLE"


def test_state_survives_backend_restart(services, sim, printing):
    from a1studio.config import Settings
    from a1studio.services import Services

    again = Services(Settings(), sim_auto=False)
    try:
        session = again.recovery.session()
        assert session["state"] == "INTERRUPTED" and session["gap"] == 1 and session["last"]["layer"] == 48
        # Nothing is assumed about the printer until it reports.
        assert again.manager.status()["telemetry"]["gcode_state"] is None
    finally:
        again.close()


def pause(sim, stage=0, error=0):
    report(sim, gcode_state="PAUSE", stg_cur=stage, print_error=error)


def test_nothing_resumes_by_default(services, sim, printing):
    pause(sim, error=0x03008000)
    assert printing.session()["state"] == "WAITING_FOR_CONFIRMATION"
    printing.tick()
    assert not resumes(sim)
    with pytest.raises(NeedsConfirmation):
        printing.resume()
    printing.resume(True)
    assert len(resumes(sim)) == 1


def auto_resume(printing, **extra):
    printing.save_settings({"auto_resume": True, "approved_codes": ["0300-8000"],
                            "retry_delay_s": 10, "max_attempts": 2, **extra})


def due(printing):
    printing._resume_after = time.monotonic() - 1
    printing.tick()


def test_approved_pause_resumes_with_a_retry_limit(services, sim, printing):
    auto_resume(printing)
    for _ in range(2):
        pause(sim, error=0x03008000)
        printing.tick()                     # delay not elapsed
        assert printing.session()["state"] == "RECOVERY_AVAILABLE"
        due(printing)
        report(sim, gcode_state="RUNNING", stg_cur=0, print_error=0)
    pause(sim, error=0x03008000)
    assert printing.session()["state"] == "WAITING_FOR_CONFIRMATION"
    printing.tick()
    assert len(resumes(sim)) == 2


@pytest.mark.parametrize("stage,expected", [(20, "HARDWARE_ERROR"), (35, "HARDWARE_ERROR"),
                                             (16, "WAITING_FOR_CONFIRMATION"), (6, "WAITING_FOR_CONFIRMATION")])
def test_critical_and_deliberate_pauses_never_resume(services, sim, printing, stage, expected):
    auto_resume(printing)
    pause(sim, stage, 0x03008000)
    assert printing.session()["state"] == expected
    printing.tick()
    assert not resumes(sim) and printing._resume_after is None


def test_conditions_are_rechecked_before_resuming(services, sim, printing):
    auto_resume(printing)
    pause(sim, error=0x03008000)
    services.manager.state.updated_at = time.time() - 1000   # stale telemetry
    due(printing)
    assert not resumes(sim) and printing.session()["state"] == "WAITING_FOR_CONFIRMATION"


def test_notifications_are_not_repeated(services, sim, printing):
    for _ in range(4):
        pause(sim, error=0x03008000)
    rows = services.db.all("SELECT message FROM events WHERE kind='recovery'")
    assert len(rows) == len({r["message"] for r in rows}) == 1


def test_classification_and_settings_validation(services):
    assert classify_pause(None, [], ["0300-8000"])[0] == "confirm"
    assert classify_pause(0, ["0300-8000", "0700-0001"], ["0300-8000"])[0] == "confirm"
    for bad in ({"max_attempts": 99}, {"approved_codes": ["rm -rf"]}, {"retry_delay_s": 1}):
        with pytest.raises(ValueError):
            services.recovery.save_settings(bad)


# -- second review ----------------------------------------------------------
def test_repeated_idle_reports_do_not_flap(services, sim, printing):
    outage(sim, gcode_state="IDLE", subtask_name="")
    before = len(states(services))
    for _ in range(5):
        report(sim)
    assert len(states(services)) == before


def test_unrecoverable_while_idle_is_closed(services, sim, printing):
    outage(sim, gcode_state="IDLE", subtask_name="", print_error=0x0300400D)
    assert services.db.one("SELECT state FROM prints")["state"] == "failed"
    assert printing.overview()["state"] == "IDLE" and services.control.pending_reason() is None


def test_reconnect_button_counts_as_a_gap(services, sim, printing):
    services.connect()
    services.manager.link.publish({"pushing": {"command": "pushall"}})
    assert printing.session()["state"] == "WAITING_FOR_CONFIRMATION"
    assert services.db.one("SELECT state FROM prints")["state"] == "printing"


def test_connection_can_be_changed_during_an_interrupted_print(services, sim, printing):
    outage(sim, gcode_state="IDLE", subtask_name="")
    services.select_direct()


def test_resume_that_leaves_the_printer_paused_times_out(services, sim, printing):
    pause(sim, error=0x03008000)
    sim.silent = True
    real = services.manager.send
    services.manager.send = lambda p, timeout=5.0: real(p, timeout=0.05)
    printing.resume(True)
    assert printing.session()["state"] == "RESUMING"
    services.db.execute("UPDATE recovery_sessions SET updated_at=?", (time.time() - 60,))
    printing.tick()
    assert printing.session()["state"] == "WAITING_FOR_CONFIRMATION"


def test_resume_waits_without_holding_the_lock(services, sim, printing):
    import threading

    pause(sim, error=0x03008000)
    free = []
    real = services.control.resume

    def probe():
        got = services.monitor._lock.acquire(timeout=1)
        free.append(got)
        if got:
            services.monitor._lock.release()

    def check(**kwargs):
        thread = threading.Thread(target=probe)
        thread.start()
        thread.join()
        return real(**kwargs)

    services.control.resume = check
    printing.resume(True)
    assert free == [True]


def test_first_layer_interruption_says_recovery_will_not_work(services, sim, add_file):
    services.jobs.start(add_file()["id"], 1, {}, plate_confirmed=True)
    report(sim, gcode_state="RUNNING", layer_num=1, stg_cur=0)
    outage(sim, gcode_state="IDLE", subtask_name="")
    assert "first layer" in services.db.all("SELECT message FROM recovery_events ORDER BY id")[-1]["message"]
