"""Razorpay webhook: Razorpay's servers tell us about payments directly.

This is the backup path: if the renter closes the browser right after paying, the
checkout handler never calls /payments/verify, but the webhook still arrives.
Set it up in Razorpay Dashboard -> Settings -> Webhooks (events: payment.captured, order.paid)
with the URL https://<your-backend>/webhooks/razorpay and the secret in RAZORPAY_WEBHOOK_SECRET.
"""
import json
import logging

from fastapi import APIRouter, Header, HTTPException, Request

from app import billing, db
from app.payments import gateway

router = APIRouter()
log = logging.getLogger("webhook")


@router.post("/webhooks/razorpay")
async def razorpay_webhook(request: Request, x_razorpay_signature: str = Header("")):
    body = await request.body()  # raw bytes: the signature is over the exact body
    if not gateway.verify_webhook_signature(body, x_razorpay_signature):
        raise HTTPException(400, "Bad signature")

    event = json.loads(body)
    if event.get("event") not in ("payment.captured", "order.paid"):
        return {"ok": True, "ignored": event.get("event")}

    payment = event["payload"]["payment"]["entity"]
    if payment.get("status") != "captured":
        return {"ok": True, "ignored": "not captured"}
    with db.transaction() as cur:
        # The amount must match the order we created
        cur.execute("select amount_paise from payments where razorpay_order_id = %s",
                    (payment["order_id"],))
        row = cur.fetchone()
        if row is None or row["amount_paise"] != payment["amount"]:
            log.warning("webhook for unknown order or wrong amount: %s", payment.get("order_id"))
            return {"ok": True, "ignored": "unknown order"}
        billing.mark_paid(cur, payment["order_id"], payment["id"])
    return {"ok": True}
