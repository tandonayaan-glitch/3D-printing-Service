def test_the_running_copy_only_counts_its_time_left(services, sim, add_file):
    record = add_file("pot.gcode.3mf")  # 3605 s per copy
    services.jobs.add(record["id"], 1, copies=3)
    assert services.jobs.overview()["remaining_seconds"] == 3 * 3605
    services.control.set_plate_clear(True)
    services.jobs.set_paused(False)
    services.jobs.tick()
    sim.data.update(gcode_state="RUNNING", mc_remaining_time=20)
    sim.publish({"pushing": {"command": "pushall"}})
    assert services.jobs.overview()["items"][0]["state"] == "active"
    assert services.jobs.overview()["remaining_seconds"] == 2 * 3605 + 20 * 60
