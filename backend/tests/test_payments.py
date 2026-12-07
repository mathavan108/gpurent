"""Checks the Razorpay signature rules with known values (no network needed)."""
import hashlib
import hmac

from app.payments import FakeGateway, RazorpayGateway

gw = RazorpayGateway("rzp_test_key", "test_secret", "webhook_secret")


def test_checkout_signature():
    good = hmac.new(b"test_secret", b"order_1|pay_1", hashlib.sha256).hexdigest()
    assert gw.verify_checkout_signature("order_1", "pay_1", good)
    assert not gw.verify_checkout_signature("order_1", "pay_2", good)  # different payment
    assert not gw.verify_checkout_signature("order_1", "pay_1", "0" * 64)


def test_webhook_signature():
    body = b'{"event":"payment.captured"}'
    good = hmac.new(b"webhook_secret", body, hashlib.sha256).hexdigest()
    assert gw.verify_webhook_signature(body, good)
    assert not gw.verify_webhook_signature(body + b" ", good)  # body changed


def test_fake_gateway_round_trip():
    fake = FakeGateway()
    signed = fake.fake_checkout(fake.create_order(1500, "r", {}))
    assert fake.verify_checkout_signature(signed["razorpay_order_id"], signed["razorpay_payment_id"],
                                          signed["razorpay_signature"])
    assert fake.confirm_payment(signed["razorpay_payment_id"], signed["razorpay_order_id"], 1500)
