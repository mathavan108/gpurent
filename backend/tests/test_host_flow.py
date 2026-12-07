"""Host self-service + admin approval, against the real local database.
Logins are faked by overriding current_user (no Supabase needed).
Run:  docker compose exec backend pytest -q tests/test_host_flow.py
"""
import uuid

import pytest
from fastapi import Request
from fastapi.testclient import TestClient

from app import db
from app.auth import User, current_user
from app.main import app

RUN = uuid.uuid4().hex[:6]
USERS = {
    "owner": User(str(uuid.uuid4()), f"owner-{RUN}@test.dev", False),
    "renter": User(str(uuid.uuid4()), f"renter-{RUN}@test.dev", False),
    "admin": User(str(uuid.uuid4()), f"admin-{RUN}@test.dev", True),
}


def fake_user(request: Request) -> User:
    return USERS[request.headers["x-test-user"]]


@pytest.fixture(scope="module")
def client():
    db.pool.open(wait=True)
    with db.transaction() as cur:
        for u in USERS.values():
            cur.execute("insert into users (id, email, is_admin) values (%s, %s, %s)",
                        (u.id, u.email, u.is_admin))
    app.dependency_overrides[current_user] = fake_user
    yield TestClient(app)  # not used as a context manager: the scheduler doesn't start
    app.dependency_overrides.clear()
    with db.transaction() as cur:  # clean up everything this test made
        ids = [u.id for u in USERS.values()]
        cur.execute("delete from refunds where booking_id in (select id from bookings where renter_id = any(%s))", (ids,))
        cur.execute("delete from payments where booking_id in (select id from bookings where renter_id = any(%s))", (ids,))
        cur.execute("delete from bookings where renter_id = any(%s)", (ids,))
        cur.execute("delete from gpus where host_id in (select id from hosts where owner_id = any(%s))", (ids,))
        cur.execute("delete from hosts where owner_id = any(%s)", (ids,))
        cur.execute("delete from users where id = any(%s)", (ids,))


def as_(who: str) -> dict:
    return {"x-test-user": who}


def listed(client, gpu_id) -> bool:
    return any(g["id"] == gpu_id for g in client.get("/gpus").json()["gpus"])


def test_host_signup_approval_and_controls(client):
    # 1. Owner adds a machine and gets the agent key once
    r = client.post("/host/machines", headers=as_("owner"),
                    json={"owner_name": "Test Owner", "name": f"laptop-{RUN}", "upi_id": "owner@okaxis", "price_rupees": 20})
    assert r.status_code == 200, r.text
    host_id, key = r.json()["machine"]["id"], r.json()["host_secret_key"]
    assert key.startswith("hk_")

    # Bad input is refused
    assert client.post("/host/machines", headers=as_("owner"), json={
        "owner_name": "Test Owner", "name": f"laptop-{RUN}", "upi_id": "owner@okaxis", "price_rupees": 20}).status_code == 409
    assert client.post("/host/machines", headers=as_("owner"), json={
        "owner_name": "Test Owner", "name": "Bad Name!", "upi_id": "owner@okaxis", "price_rupees": 20}).status_code == 400
    assert client.post("/host/machines", headers=as_("owner"), json={
        "owner_name": " ", "name": f"y-{RUN}", "upi_id": "owner@okaxis", "price_rupees": 20}).status_code == 400
    assert client.post("/host/machines", headers=as_("owner"), json={
        "owner_name": "Test Owner", "name": f"x-{RUN}", "upi_id": "not-a-upi", "price_rupees": 20}).status_code == 400

    # 2. Agent connects: its GPU appears at the host's price, but is hidden until approved
    r = client.post("/agent/heartbeat", headers={"Authorization": f"Bearer {key}"},
                    json={"mode": "fake", "gpus": [{"index": 0, "model": "RTX 3060", "vram_gb": 6}]})
    assert r.status_code == 200, r.text
    gpu = client.get("/host/machines", headers=as_("owner")).json()["machines"][0]["gpus"][0]
    assert gpu["price_per_hour_paise"] == 2000
    assert not listed(client, gpu["id"])
    r = client.post("/bookings", headers=as_("renter"), json={"gpu_id": gpu["id"], "hours": 1})
    assert r.status_code == 404  # not approved yet

    # 3. Only admins can approve
    assert client.get("/admin/hosts", headers=as_("owner")).status_code == 403
    hosts = client.get("/admin/hosts", headers=as_("admin")).json()["hosts"]
    assert any(h["id"] == host_id and not h["approved"] for h in hosts)
    # admins see the owner's full name; renters never do
    assert any(h["id"] == host_id and h["owner_name"] == "Test Owner" for h in hosts)
    assert client.post(f"/admin/hosts/{host_id}/approve", headers=as_("admin")).status_code == 200
    assert listed(client, gpu["id"])
    assert "Test Owner" not in client.get("/gpus").text

    # 4. Price limits
    assert client.patch(f"/host/gpus/{gpu['id']}", headers=as_("owner"),
                        json={"price_rupees": 1000}).status_code == 400
    assert client.patch(f"/host/gpus/{gpu['id']}", headers=as_("owner"),
                        json={"price_rupees": 18}).status_code == 200
    assert client.patch(f"/host/gpus/{gpu['id']}", headers=as_("renter"),
                        json={"price_rupees": 5}).status_code == 404  # not their GPU

    # 5. Owner can't rent their own GPU
    r = client.post("/bookings", headers=as_("owner"), json={"gpu_id": gpu["id"], "hours": 1})
    assert r.status_code == 409

    # 6. Pause hides it, resume shows it again
    client.patch(f"/host/machines/{host_id}", headers=as_("owner"), json={"accepting": False})
    assert not listed(client, gpu["id"])
    client.patch(f"/host/machines/{host_id}", headers=as_("owner"), json={"accepting": True})
    assert listed(client, gpu["id"])

    # 7. New key: the old one stops working
    new = client.post(f"/host/machines/{host_id}/new-key", headers=as_("owner")).json()["host_secret_key"]
    hb = {"mode": "fake", "gpus": []}
    assert client.post("/agent/heartbeat", headers={"Authorization": f"Bearer {key}"}, json=hb).status_code == 401
    assert client.post("/agent/heartbeat", headers={"Authorization": f"Bearer {new}"}, json=hb).status_code == 200

    # 8. Earnings page works for a host with no rentals yet
    e = client.get("/host/earnings", headers=as_("owner")).json()
    assert e["totals"]["earned_paise"] == 0 and e["host_share_percent"] == 65

    # 9. Disable: hidden and the agent is refused
    client.post(f"/admin/hosts/{host_id}/disable", headers=as_("admin"))
    assert not listed(client, gpu["id"])
    assert client.post("/agent/heartbeat", headers={"Authorization": f"Bearer {new}"}, json=hb).status_code == 403


def test_edit_remove_and_admin_bookings(client):
    r = client.post("/host/machines", headers=as_("owner"),
                    json={"owner_name": "Test Owner", "name": f"desk-{RUN}", "upi_id": "owner@okaxis", "price_rupees": 15})
    host_id, key = r.json()["machine"]["id"], r.json()["host_secret_key"]
    hb = {"mode": "fake", "gpus": [{"index": 0, "model": "RTX 3050", "vram_gb": 4}]}
    client.post("/agent/heartbeat", headers={"Authorization": f"Bearer {key}"}, json=hb)
    client.post(f"/admin/hosts/{host_id}/approve", headers=as_("admin"))

    # 1. Rename and change UPI ID; bad values and other people's machines are refused
    m = f"/host/machines/{host_id}"
    assert client.patch(m, headers=as_("owner"), json={"name": f"desk2-{RUN}", "upi_id": "new@ybl"}).status_code == 200
    mine = client.get("/host/machines", headers=as_("owner")).json()["machines"]
    assert any(x["name"] == f"desk2-{RUN}" and x["upi_id"] == "new@ybl" for x in mine)
    assert client.patch(m, headers=as_("owner"), json={"owner_name": "Test Owner", "name": f"laptop-{RUN}"}).status_code == 409  # taken
    assert client.patch(m, headers=as_("owner"), json={"name": "No Spaces"}).status_code == 400
    assert client.patch(m, headers=as_("renter"), json={"upi_id": "x@ybl"}).status_code == 404

    # 2. A renter books it: it can't be removed while the booking is active
    gpu_id = mine[-1]["gpus"][0]["id"]
    booking = client.post("/bookings", headers=as_("renter"), json={"gpu_id": gpu_id, "hours": 1}).json()["booking"]
    assert client.delete(m, headers=as_("owner")).status_code == 409

    # 3. Admin finds the booking by renter email and by id
    found = client.get(f"/admin/bookings?q=renter-{RUN}", headers=as_("admin")).json()["bookings"]
    assert any(b["id"] == booking["id"] and b["machine"] == f"desk2-{RUN}" for b in found)
    found = client.get(f"/admin/bookings?q={booking['id'][:8]}&status=pending_payment", headers=as_("admin")).json()
    assert [b["id"] for b in found["bookings"]] == [booking["id"]]
    assert client.get("/admin/bookings", headers=as_("owner")).status_code == 403

    # 4. After the booking is cancelled the machine can be removed: gone everywhere, key dead
    client.post(f"/bookings/{booking['id']}/cancel", headers=as_("renter"))
    assert client.delete(m, headers=as_("renter")).status_code == 404  # not theirs
    assert client.delete(m, headers=as_("owner")).status_code == 200
    assert all(x["id"] != host_id for x in client.get("/host/machines", headers=as_("owner")).json()["machines"])
    assert all(h["id"] != host_id for h in client.get("/admin/hosts", headers=as_("admin")).json()["hosts"])
    assert not listed(client, gpu_id)
    assert client.post("/agent/heartbeat", headers={"Authorization": f"Bearer {key}"}, json=hb).status_code in (401, 403)
    # ...and its name can be used again
    r = client.post("/host/machines", headers=as_("owner"),
                    json={"owner_name": "Test Owner", "name": f"desk2-{RUN}", "upi_id": "owner@okaxis", "price_rupees": 15})
    assert r.status_code == 200, r.text
