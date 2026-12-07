"""End-to-end test of the booking flow, acting like a renter's browser.
Needs PAYMENTS_MODE=fake and SUPABASE_JWT_SECRET set (to make test login tokens).
Run inside the backend container:

  docker compose exec backend python -m scripts.e2e full          whole flow, waits for the end
  docker compose exec backend python -m scripts.e2e book          book + pay, wait until running
  docker compose exec backend python -m scripts.e2e show <id>     print a booking
  docker compose exec backend python -m scripts.e2e token [email] print a test login token
  docker compose exec backend python -m scripts.e2e wait <id> <status> [<status>...]
"""
import sys
import time
import uuid
from datetime import datetime, timedelta, timezone

import jwt
import requests

from app.config import settings

API = "http://localhost:8000"


def token_for(email: str) -> str:
    """A login token like Supabase would issue (signed with the dev JWT secret)."""
    user_id = str(uuid.uuid5(uuid.NAMESPACE_DNS, email))  # same email -> same user id
    claims = {"sub": user_id, "email": email, "aud": "authenticated", "role": "authenticated",
              "exp": datetime.now(timezone.utc) + timedelta(hours=1)}
    return jwt.encode(claims, settings.supabase_jwt_secret, algorithm="HS256")


def client(email: str) -> requests.Session:
    s = requests.Session()
    s.headers["Authorization"] = f"Bearer {token_for(email)}"
    return s


def call(s, method, path, ok=(200,), **kw):
    r = s.request(method, API + path, timeout=30, **kw)
    if r.status_code not in ok:
        raise SystemExit(f"{method} {path} -> {r.status_code} {r.text}")
    return r.json()


def pay(s, checkout: dict) -> dict:
    """Pretend to pay in Razorpay Checkout, then verify like the website does."""
    signed = call(s, "POST", "/payments/fake-checkout", json={"order_id": checkout["order_id"]})
    return call(s, "POST", "/payments/verify", json=signed)


def wait(s, booking_id: str, statuses: tuple, timeout: int = 300) -> dict:
    start = time.time()
    while time.time() - start < timeout:
        b = call(s, "GET", f"/bookings/{booking_id}")
        if b["status"] in statuses:
            return b
        time.sleep(3)
    raise SystemExit(f"timeout waiting for {statuses}; last status {b['status']}")


def book(s, hours=1) -> dict:
    gpus = call(s, "GET", "/gpus")["gpus"]
    free = [g for g in gpus if g["state"] == "available"]
    if not free:
        raise SystemExit(f"no available GPU: {gpus}")
    created = call(s, "POST", "/bookings", json={"gpu_id": free[0]["id"], "hours": hours})
    bid = created["booking"]["id"]
    print(f"booked {bid} on {free[0]['host_name']}: â‚¹{created['checkout']['amount_paise'] / 100}")
    pay(s, created["checkout"])
    print("paid; waiting for notebook...")
    b = wait(s, bid, ("running", "failed", "refunded"))
    print(f"status={b['status']} url={b['notebook_url']}")
    return b


def full() -> None:
    alice, bob = client("alice@test.dev"), client("bob@test.dev")
    print("me:", call(alice, "GET", "/me"))

    b = book(alice)
    assert b["status"] == "running", b
    r = requests.get(b["notebook_url"].replace("/lab?", "/api/status?"), timeout=20)
    print("notebook reachable through tunnel:", r.status_code)
    assert requests.get(b["notebook_url"].split("?")[0].replace("/lab", "/api/status"),
                        timeout=20).status_code == 403, "notebook must need the token"

    # No double booking: Bob tries Alice's GPU
    gpus = call(bob, "GET", "/gpus")["gpus"]
    mine = next(g for g in gpus if g["state"] == "booked")
    print("GPU list shows:", mine["state"], "until", mine["booked_until"])
    r = bob.post(API + "/bookings", json={"gpu_id": mine["id"], "hours": 1}, timeout=30)
    print("Bob booking the same GPU ->", r.status_code, r.json().get("detail"))
    assert r.status_code == 409

    # Extend by 1 hour
    end_before = datetime.fromisoformat(b["end_time"])
    ext = call(alice, "POST", f"/bookings/{b['id']}/extend")
    b = pay(alice, ext["checkout"])
    added = datetime.fromisoformat(b["end_time"]) - end_before
    print(f"extended: end moved by {added.total_seconds():.0f}s, paid â‚¹{b['total_paid_paise'] / 100}")
    assert added.total_seconds() == settings.hour_seconds

    print("waiting for the session to end by itself...")
    b = wait(alice, b["id"], ("ended", "failed", "refunded"), timeout=settings.hour_seconds * 2 + 240)
    print(f"final status={b['status']} paid={b['total_paid_paise']} refunded={b['refunded_paise']}")
    assert b["status"] == "ended"
    print("E2E OK")


def main() -> None:
    cmd = sys.argv[1] if len(sys.argv) > 1 else "full"
    alice = client("alice@test.dev")
    if cmd == "full":
        full()
    elif cmd == "book":
        book(alice, hours=int(sys.argv[2]) if len(sys.argv) > 2 else 1)
    elif cmd == "token":  # print a test login token, e.g. for curl
        print(token_for(sys.argv[2] if len(sys.argv) > 2 else "alice@test.dev"))
    elif cmd == "show":
        print(call(alice, "GET", f"/bookings/{sys.argv[2]}"))
    elif cmd == "wait":
        b = wait(alice, sys.argv[2], tuple(sys.argv[3:]), timeout=600)
        print(b)
    else:
        raise SystemExit(__doc__)


if __name__ == "__main__":
    main()
