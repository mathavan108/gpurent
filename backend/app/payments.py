"""Talking to the payment provider.

RazorpayGateway: the real Razorpay API (use TEST keys: rzp_test_...).
FakeGateway:     pretends to be Razorpay so the whole flow works without an account.
Both have the same methods, so the rest of the code doesn't care which one is used.

How a Razorpay payment is checked (never trust the browser alone):
 1. We create an ORDER on Razorpay for the exact amount.
 2. The browser pays it in Razorpay Checkout (UPI) and gets back
    payment_id, order_id and a SIGNATURE = HMAC-SHA256(order_id|payment_id, key_secret).
 3. We recompute the signature with our secret. Only Razorpay and we know the secret,
    so a matching signature proves Razorpay really sent it.
 4. We also ask Razorpay's API for the payment and check order id, amount and status.
 5. Separately, Razorpay calls our WEBHOOK; its body is signed with the webhook secret.
    Whichever arrives first marks the booking paid; the second one changes nothing.
"""
import hashlib
import hmac
import secrets

import requests

from app.config import settings


def _hmac_hex(secret: str, message: bytes) -> str:
    return hmac.new(secret.encode(), message, hashlib.sha256).hexdigest()


class PaymentError(Exception):
    pass


class RazorpayGateway:
    API = "https://api.razorpay.com/v1"

    def __init__(self, key_id: str, key_secret: str, webhook_secret: str):
        if not key_id or not key_secret:
            raise SystemExit("Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET (or PAYMENTS_MODE=fake)")
        self.key_id = key_id
        self.key_secret = key_secret
        self.webhook_secret = webhook_secret

    def _call(self, method: str, path: str, json: dict | None = None) -> dict:
        resp = requests.request(method, self.API + path, json=json, timeout=20,
                                auth=(self.key_id, self.key_secret))
        if resp.status_code >= 400:
            raise PaymentError(f"Razorpay {method} {path} -> {resp.status_code}: {resp.text[:300]}")
        return resp.json()

    def create_order(self, amount_paise: int, receipt: str, notes: dict) -> str:
        order = self._call("POST", "/orders", {"amount": amount_paise, "currency": "INR",
                                               "receipt": receipt[:40], "notes": notes})
        return order["id"]

    def verify_checkout_signature(self, order_id: str, payment_id: str, signature: str) -> bool:
        expected = _hmac_hex(self.key_secret, f"{order_id}|{payment_id}".encode())
        return hmac.compare_digest(expected, signature)

    def verify_webhook_signature(self, body: bytes, signature: str) -> bool:
        if not self.webhook_secret:
            return False
        return hmac.compare_digest(_hmac_hex(self.webhook_secret, body), signature)

    def confirm_payment(self, payment_id: str, order_id: str, amount_paise: int) -> bool:
        """Ask Razorpay if this payment really paid this order. Captures it if needed."""
        payment = self._call("GET", f"/payments/{payment_id}")
        if payment.get("order_id") != order_id or payment.get("amount") != amount_paise:
            return False
        if payment["status"] == "authorized":
            payment = self._call("POST", f"/payments/{payment_id}/capture",
                                 {"amount": amount_paise, "currency": "INR"})
        return payment["status"] == "captured"

    def refund(self, payment_id: str, amount_paise: int, note: str) -> str:
        refund = self._call("POST", f"/payments/{payment_id}/refund",
                            {"amount": amount_paise, "speed": "normal", "notes": {"reason": note[:200]}})
        return refund["id"]


class FakeGateway:
    """Behaves like Razorpay for local testing. Payment ids are derived from order ids
    and signed with a fixed dev secret, so the real verification code path is used."""
    key_id = "rzp_fake"
    SECRET = "fake-razorpay-secret"

    def create_order(self, amount_paise: int, receipt: str, notes: dict) -> str:
        return "order_fake_" + secrets.token_hex(8)

    def fake_checkout(self, order_id: str) -> dict:
        """What Razorpay Checkout would hand to the browser after a successful UPI payment."""
        payment_id = "pay_fake_" + order_id.removeprefix("order_fake_")
        return {"razorpay_order_id": order_id, "razorpay_payment_id": payment_id,
                "razorpay_signature": _hmac_hex(self.SECRET, f"{order_id}|{payment_id}".encode())}

    def verify_checkout_signature(self, order_id: str, payment_id: str, signature: str) -> bool:
        expected = _hmac_hex(self.SECRET, f"{order_id}|{payment_id}".encode())
        return hmac.compare_digest(expected, signature)

    def verify_webhook_signature(self, body: bytes, signature: str) -> bool:
        return hmac.compare_digest(_hmac_hex(self.SECRET, body), signature)

    def confirm_payment(self, payment_id: str, order_id: str, amount_paise: int) -> bool:
        return payment_id == "pay_fake_" + order_id.removeprefix("order_fake_")

    def refund(self, payment_id: str, amount_paise: int, note: str) -> str:
        return "rfnd_fake_" + secrets.token_hex(8)


def make_gateway():
    if settings.payments_mode == "razorpay":
        return RazorpayGateway(settings.razorpay_key_id, settings.razorpay_key_secret,
                               settings.razorpay_webhook_secret)
    return FakeGateway()


gateway = make_gateway()
