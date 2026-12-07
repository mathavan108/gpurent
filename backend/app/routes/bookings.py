"""Renter API: book, pay, extend, view, download files. All need a Supabase login."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app import billing, db, storage
from app.auth import User, current_user
from app.config import settings
from app.payments import gateway

router = APIRouter()


class CreateBooking(BaseModel):
    gpu_id: str
    hours: int


class VerifyPayment(BaseModel):
    razorpay_order_id: str
    razorpay_payment_id: str
    razorpay_signature: str


class FakeCheckout(BaseModel):
    order_id: str


def booking_view(cur, b: dict) -> dict:
    """What the renter sees about one booking."""
    cur.execute("select model, vram_gb from gpus where id = %s", (b["gpu_id"],))
    gpu = cur.fetchone()
    cur.execute("""select * from payments where booking_id = %s and status = 'created'
                   order by created_at desc limit 1""", (b["id"],))
    open_payment = cur.fetchone()
    iso = lambda t: t.isoformat() if t else None
    return {
        "id": str(b["id"]), "status": b["status"], "failure_reason": b["failure_reason"],
        "gpu": gpu, "hours": b["hours"], "extra_hours": b["extra_hours"],
        "price_per_hour_paise": b["price_per_hour_paise"], "amount_paise": b["amount_paise"],
        "total_paid_paise": b["total_paid_paise"], "refund_due_paise": b["refund_due_paise"],
        "refunded_paise": b["refunded_paise"],
        "start_time": iso(b["start_time"]), "end_time": iso(b["end_time"]),
        "created_at": iso(b["created_at"]),
        # The private link is only shown while the notebook is running
        "notebook_url": b["notebook_url"] if b["status"] == "running" else None,
        "checkout": billing.checkout_info(open_payment) if open_payment
                    and b["status"] in ("pending_payment", "running") else None,
        "server_time": billing.now().isoformat(),
    }


def _my_booking(cur, booking_id: str, user: User, lock: bool = False) -> dict:
    cur.execute("select * from bookings where id = %s and renter_id = %s"
                + (" for update" if lock else ""), (booking_id, user.id))
    b = cur.fetchone()
    if b is None:
        raise HTTPException(404, "Booking not found")
    return b


@router.get("/me")
def me(user: User = Depends(current_user)):
    return {"id": user.id, "email": user.email, "is_admin": user.is_admin}


@router.post("/bookings")
def create_booking(body: CreateBooking, user: User = Depends(current_user)):
    with db.transaction() as cur:
        booking, payment = billing.create_booking(cur, user.id, body.gpu_id, body.hours)
        return {"booking": booking_view(cur, booking), "checkout": billing.checkout_info(payment)}


@router.get("/bookings")
def my_bookings(user: User = Depends(current_user)):
    with db.transaction() as cur:
        cur.execute("select * from bookings where renter_id = %s order by created_at desc limit 50",
                    (user.id,))
        return {"bookings": [booking_view(cur, b) for b in cur.fetchall()]}


@router.get("/bookings/{booking_id}")
def get_booking(booking_id: str, user: User = Depends(current_user)):
    with db.transaction() as cur:
        return booking_view(cur, _my_booking(cur, booking_id, user))


@router.post("/bookings/{booking_id}/cancel")
def cancel_unpaid(booking_id: str, user: User = Depends(current_user)):
    with db.transaction() as cur:
        b = _my_booking(cur, booking_id, user, lock=True)
        if b["status"] != "pending_payment":
            raise HTTPException(409, "Only unpaid bookings can be cancelled")
        billing.set_status(cur, b["id"], "expired")
        return {"ok": True}


@router.post("/bookings/{booking_id}/extend")
def extend(booking_id: str, user: User = Depends(current_user)):
    """Start paying for one more hour. Time is added once the payment is confirmed."""
    with db.transaction() as cur:
        b = _my_booking(cur, booking_id, user, lock=True)
        return {"checkout": billing.checkout_info(billing.create_extension(cur, b))}


@router.post("/payments/verify")
def verify_payment(body: VerifyPayment, user: User = Depends(current_user)):
    """Called by the browser after Razorpay Checkout succeeds."""
    if not gateway.verify_checkout_signature(body.razorpay_order_id, body.razorpay_payment_id,
                                             body.razorpay_signature):
        raise HTTPException(400, "Payment signature is wrong")
    with db.transaction() as cur:
        cur.execute("""select p.*, b.renter_id from payments p join bookings b on b.id = p.booking_id
                       where p.razorpay_order_id = %s""", (body.razorpay_order_id,))
        payment = cur.fetchone()
        if payment is None or str(payment["renter_id"]) != user.id:
            raise HTTPException(404, "Unknown order")
    # Double check with Razorpay itself (outside the DB transaction: it's a network call)
    if not gateway.confirm_payment(body.razorpay_payment_id, body.razorpay_order_id,
                                   payment["amount_paise"]):
        raise HTTPException(400, "Razorpay did not confirm this payment")
    with db.transaction() as cur:
        booking_id = billing.mark_paid(cur, body.razorpay_order_id, body.razorpay_payment_id)
        cur.execute("select * from bookings where id = %s", (booking_id,))
        return booking_view(cur, cur.fetchone())


@router.post("/payments/fake-checkout")
def fake_checkout(body: FakeCheckout, user: User = Depends(current_user)):
    """FAKE / FREE MODE ONLY: pretend the user paid with UPI. Returns what Razorpay would."""
    if settings.payments_mode not in ("fake", "free"):
        raise HTTPException(404, "Not available")
    return gateway.fake_checkout(body.order_id)


@router.get("/bookings/{booking_id}/files")
def download_files(booking_id: str, user: User = Depends(current_user)):
    """Link to download the saved /workspace (tar.gz)."""
    with db.transaction() as cur:
        _my_booking(cur, booking_id, user)
    url = storage.download_url(booking_id)
    if url is None:
        raise HTTPException(404, "No saved files for this booking")
    return {"url": url}
