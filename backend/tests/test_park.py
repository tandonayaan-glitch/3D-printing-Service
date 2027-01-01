"""After a finished print the head only parks; the file's own G-code removes the part."""
from test_jobs import clear_and_tick, finish, projects


def gcode(sim):
    return [m["print"]["param"] for m in sim.received if m.get("print", {}).get("command") == "gcode_line"]


def printed(services, sim, add_file):
    item = services.jobs.add(add_file()["id"], 1, 2)
    services.jobs.update(item, {"auto_next": True, "confirm": True})
    services.jobs.set_paused(False)
    clear_and_tick(services)
    sim.data["home_flag"] = 7
    finish(services, sim, park=True)


def test_it_parks_without_clearing_then_starts_the_next(services, sim, add_file):
    printed(services, sim, add_file)
    services.jobs.tick()
    park = gcode(sim)[-1]
    assert "G1 X0 Y255" in park and "G1 Z200" in park and "G1 Y0 " not in park
    assert services.control.position.get() == {"x": 0, "y": 255, "z": 200}
    services.jobs.tick()
    assert len(projects(sim)) == 1  # waits for the move to finish
    services.control._busy_until = 0
    services.jobs.tick()
    assert len(projects(sim)) == 2 and not any("G1 Y0 " in g for g in gcode(sim))


def test_parking_happens_even_with_the_queue_paused(services, sim, add_file):
    printed(services, sim, add_file)
    services.jobs.set_paused(True)
    services.jobs.tick()
    assert "G1 X0 Y255" in gcode(sim)[-1]


def test_an_unhomed_printer_is_not_moved_and_the_queue_still_runs(services, sim, add_file):
    printed(services, sim, add_file)
    sim.data["home_flag"] = 0
    sim._push()
    before = len(gcode(sim))
    services.jobs.tick()
    assert len(gcode(sim)) == before and len(projects(sim)) == 2
