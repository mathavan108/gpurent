"""Checks the Razorpay keys work (read-only: lists at most 1 order, creates nothing).
    docker compose exec backend python -m scripts.razorpay_check
"""
from app.config import settings
from app.payments import PaymentError, gateway

print("mode:", settings.payments_mode, "| key id:", settings.razorpay_key_id)
assert settings.razorpay_key_id.startswith("rzp_test_"), "use TEST keys (rzp_test_...)"
try:
    result = gateway._call("GET", "/orders?count=1")
    print("Razorpay answered: keys OK (orders visible:", result.get("count"), ")")
except PaymentError as exc:
    print("Razorpay refused:", exc)
    print("401 = wrong key id / secret. 'IP' in the message = add your public IP in the IP whitelist.")
