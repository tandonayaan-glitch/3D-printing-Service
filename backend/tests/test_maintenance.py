import time


def wash(client):
    items = client.get("/api/maintenance").json()["items"]
    return next(i for i in items if i["task"].startswith("Wash build plate"))


def ran(services, count, simulated=0):
    for _ in range(count):
        services.db.insert("prints", name="p", state="success", source="studio", simulated=simulated,
                           started_at=time.time() - 60, ended_at=time.time(), duration_s=60)


def test_plate_wash_is_due_after_ten_real_prints(authed, services):
    ran(services, 20, simulated=1)
    ran(services, 9)
    assert wash(authed)["prints_since"] == 9 and not wash(authed)["due"]
    ran(services, 1)
    assert wash(authed)["due"]
    assert authed.post(f"/api/maintenance/{wash(authed)['id']}/done").status_code == 200
    assert wash(authed)["prints_since"] == 0 and not wash(authed)["due"]
