"""The booking life cycle and all money rules in one place.

Functions taking `cur` run inside the caller's database transaction.
"""
import logging
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from psycopg.errors import UniqueViolation

from app import db
from app.config import settings
from app.money import booking_amount, split, unused_refund
from app.payments import gateway

log = logging.getLogger("billing")

ACTIVE = ("pending_payment", "paid", "starting", "running")


def now() -> datetime:
    return datetime.now(timezone.utc)


def hours_to_delta(hours: int) -> timedelta:
    # HOUR_SECONDS lets you test with short "hours" (e.g. 120 s)
    return timedelta(seconds=hours * settings.hour_seconds)


def checkout_info(payment: dict) -> dict:
    """What the browser needs to open Razorpay Checkout for this payment."""
    return {"mode": settings.payments_mode, "key_id": gateway.key_id,
            "order_id": payment["razorpay_order_id"], "amount_paise": payment["amount_paise"],
            "currency": "INR", "booking_id": str(payment["booking_id"]), "kind": payment["kind"]}


# ---------------------------------------------------------------- create / extend
def create_booking(cur, user_id: str, gpu_id: str, hours: int) -> tuple[dict, dict]:
    if hours not in (1, 2, 4):
        raise HTTPException(400, "Hours must be 1, 2 or 4")
    cur.execute("""select g.*, h.status as host_status, h.owner_id from gpus g
                   join hosts h on h.id = g.host_id
                   where g.id = %s and g.enabled and h.approved and h.accepting""", (gpu_id,))
    gpu = cur.fetchone()
    if gpu is None:
        raise HTTPException(404, "GPU not found or not taking bookings")
    if gpu["owner_id"] is not None and str(gpu["owner_id"]) == str(user_id):
        raise HTTPException(409, "You can't rent your own GPU")
    if gpu["host_status"] != "online":
        raise HTTPException(409, "This GPU's host is offline right now")

    # If this user left an unpaid booking on this GPU, release it first
    cur.execute("""update bookings set status = 'expired', status_since = now()
                   where gpu_id = %s and renter_id = %s and status = 'pending_payment'""",
                (gpu_id, user_id))

    amount = booking_amount(gpu["price_per_hour_paise"], hours)
    try:
        with cur.connection.transaction():  # savepoint, so we can catch the error below
            cur.execute(
                """insert into bookings (renter_id, gpu_id, hours, price_per_hour_paise, amount_paise,
                                         host_share_percent, session_token)
                   values (%s, %s, %s, %s, %s, %s, %s) returning *""",
                (user_id, gpu_id, hours, gpu["price_per_hour_paise"], amount,
                 settings.host_share_percent, secrets.token_hex(24)),
            )
            booking = cur.fetchone()
    except UniqueViolation:
        # The one_active_booking_per_gpu index said no: someone else holds this GPU
        raise HTTPException(409, "Sorry, this GPU was just booked by someone else")

    order_id = gateway.create_order(amount, receipt=str(booking["id"]),
                                    notes={"booking_id": str(booking["id"]), "kind": "booking"})
    cur.execute("""insert into payments (booking_id, kind, hours, amount_paise, razorpay_order_id)
                   values (%s, 'booking', %s, %s, %s) returning *""",
                (booking["id"], hours, amount, order_id))
    return booking, cur.fetchone()


def create_extension(cur, booking: dict) -> dict:
    if booking["status"] != "running" or booking["end_time"] is None:
        raise HTTPException(409, "You can only extend a running notebook")
    if booking["end_time"] - now() < timedelta(seconds=60):
        raise HTTPException(409, "Too late to extend: less than a minute left")
    amount = booking_amount(booking["price_per_hour_paise"], 1)
    order_id = gateway.create_order(amount, receipt=f"ext-{booking['id']}",
                                    notes={"booking_id": str(booking["id"]), "kind": "extension"})
    cur.execute("""insert into payments (booking_id, kind, hours, amount_paise, razorpay_order_id)
                   values (%s, 'extension', 1, %s, %s) returning *""",
                (booking["id"], amount, order_id))
    return cur.fetchone()


# ---------------------------------------------------------------- payment received
def mark_paid(cur, order_id: str, payment_id: str) -> str | None:
    """Record a confirmed payment. Safe to call twice (checkout + webhook).
    Returns the booking id, or None if we don't know this order."""
    cur.execute("select * from payments where razorpay_order_id = %s for update", (order_id,))
    payment = cur.fetchone()
    if payment is None:
        return None
    if payment["status"] == "paid":
        return str(payment["booking_id"])  # already handled

    cur.execute("""update payments set status = 'paid', razorpay_payment_id = %s, paid_at = now()
                   where id = %s""", (payment_id, payment["id"]))
    cur.execute("""update bookings set total_paid_paise = total_paid_paise + %s
                   where id = %s returning *""", (payment["amount_paise"], payment["booking_id"]))
    booking = cur.fetchone()
    amount = payment["amount_paise"]

    if payment["kind"] == "booking":
        if booking["status"] in ("pending_payment", "expired"):
            try:
                with cur.connection.transaction():
                    cur.execute("""update bookings set status = 'paid', status_since = now()
                                   where id = %s""", (booking["id"],))
                log.info("booking %s paid", booking["id"])
            except UniqueViolation:
                # Paid after the hold expired and someone else took the GPU: refund all
                add_refund_due(cur, booking["id"], amount, "GPU was taken after the payment window")
                set_status(cur, booking["id"], "failed",
                           failure_reason="Payment arrived after the booking expired")
        else:
            add_refund_due(cur, booking["id"], amount, "unexpected second payment")
    else:  # extension
        if booking["status"] == "running" and booking["end_time"] > now():
            cur.execute("""update bookings set extra_hours = extra_hours + %s,
                                  end_time = end_time + %s where id = %s""",
                        (payment["hours"], hours_to_delta(payment["hours"]), booking["id"]))
            log.info("booking %s extended by %s h", booking["id"], payment["hours"])
        else:
            add_refund_due(cur, booking["id"], amount, "extension paid after the session ended")
    return str(booking["id"])


# ---------------------------------------------------------------- status changes
def set_status(cur, booking_id, status: str, **fields) -> None:
    sets = ["status = %s", "status_since = now()"] + [f"{k} = %s" for k in fields]
    cur.execute(f"update bookings set {', '.join(sets)} where id = %s",
                [status, *fields.values(), booking_id])


def add_refund_due(cur, booking_id, amount_paise: int, reason: str) -> None:
    if amount_paise > 0:
        cur.execute("""update bookings set refund_due_paise = refund_due_paise + %s
                       where id = %s""", (amount_paise, booking_id))
        log.info("booking %s: refund due %s paise (%s)", booking_id, amount_paise, reason)


def fail_booking(cur, booking: dict, reason: str) -> None:
    """Launch failed, host went offline, notebook crashed...
    Refund everything if it never ran, or the unused time if it was running."""
    t = now()
    due = unused_refund(booking["total_paid_paise"], booking["start_time"], booking["end_time"], t)
    add_refund_due(cur, booking["id"], due, reason)
    end = min(booking["end_time"], t) if booking["end_time"] else None
    new_status = "failed" if due > 0 else "ended"
    set_status(cur, booking["id"], new_status, failure_reason=reason, end_time=end,
               notebook_url=None)
    log.warning("booking %s failed: %s (refund %s paise)", booking["id"], reason, due)
    if new_status == "ended":
        settle(cur, booking["id"])


def end_booking(cur, booking_id) -> None:
    set_status(cur, booking_id, "ended", notebook_url=None)
    settle(cur, booking_id)
    log.info("booking %s ended", booking_id)


def settle(cur, booking_id) -> None:
    """Work out the host's 65 % and the platform's 35 % of the money we keep."""
    cur.execute("select * from bookings where id = %s", (booking_id,))
    b = cur.fetchone()
    if b["settled_at"] or b["status"] not in ("ended", "refunded"):
        return
    if b["refunded_paise"] < b["refund_due_paise"]:
        return  # wait until refunds are done
    host, platform = split(b["total_paid_paise"] - b["refund_due_paise"], b["host_share_percent"])
    cur.execute("""update bookings set host_share_paise = %s, platform_fee_paise = %s,
                          settled_at = now() where id = %s""", (host, platform, booking_id))


# ---------------------------------------------------------------- refunds
def process_refunds() -> None:
    """Send every refund that is due. Called by the scheduler every few seconds,
    so a refund that fails (e.g. Razorpay down) is simply retried later."""
    with db.transaction() as cur:
        cur.execute("select id from bookings where refund_due_paise > refunded_paise")
        ids = [r["id"] for r in cur.fetchall()]
    for booking_id in ids:
        try:
            _refund_one(booking_id)
        except Exception as exc:
            log.error("refund for booking %s failed, will retry: %s", booking_id, exc)


def _refund_one(booking_id) -> None:
    with db.transaction() as cur:
        # skip locked: if another worker is refunding this booking, leave it alone
        cur.execute("select * from bookings where id = %s for update skip locked", (booking_id,))
        b = cur.fetchone()
        if b is None:
            return
        remaining = b["refund_due_paise"] - b["refunded_paise"]
        # Newest payments first (extensions before the first payment)
        cur.execute("""select * from payments where booking_id = %s and status = 'paid'
                         and refunded_paise < amount_paise order by paid_at desc""", (booking_id,))
        for p in cur.fetchall():
            if remaining <= 0:
                break
            amount = min(remaining, p["amount_paise"] - p["refunded_paise"])
            refund_id = gateway.refund(p["razorpay_payment_id"], amount,
                                       b["failure_reason"] or "refund")
            cur.execute("""insert into refunds (booking_id, payment_id, amount_paise,
                                                razorpay_refund_id, reason)
                           values (%s, %s, %s, %s, %s)""",
                        (booking_id, p["id"], amount, refund_id, b["failure_reason"]))
            cur.execute("update payments set refunded_paise = refunded_paise + %s where id = %s",
                        (amount, p["id"]))
            cur.execute("""update bookings set refunded_paise = refunded_paise + %s, refund_id = %s
                           where id = %s""", (amount, refund_id, booking_id))
            remaining -= amount
            log.info("booking %s: refunded %s paise (%s)", booking_id, amount, refund_id)
        if remaining <= 0 and b["status"] == "failed":
            set_status(cur, booking_id, "refunded")
        settle(cur, booking_id)
