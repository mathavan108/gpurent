"""All backend settings, read once from environment variables / backend/.env."""
import os
from dataclasses import dataclass

from dotenv import load_dotenv

load_dotenv()


def _get(name: str, default: str = "") -> str:
    return os.getenv(name, default).strip()


@dataclass(frozen=True)
class Settings:
    database_url: str = _get("DATABASE_URL")
    supabase_url: str = _get("SUPABASE_URL").rstrip("/")
    supabase_jwt_secret: str = _get("SUPABASE_JWT_SECRET")
    supabase_service_key: str = _get("SUPABASE_SERVICE_KEY")
    storage_bucket: str = _get("STORAGE_BUCKET", "workspaces")

    # "razorpay" = real checkout, "fake" = pretend checkout (dev), "free" = no payment step at all
    # while testing with friends (bookings are confirmed at once; amounts are not real money)
    payments_mode: str = _get("PAYMENTS_MODE", "fake")
    razorpay_key_id: str = _get("RAZORPAY_KEY_ID")
    razorpay_key_secret: str = _get("RAZORPAY_KEY_SECRET")
    razorpay_webhook_secret: str = _get("RAZORPAY_WEBHOOK_SECRET")

    host_share_percent: int = int(_get("HOST_SHARE_PERCENT", "65"))
    pending_payment_minutes: int = int(_get("PENDING_PAYMENT_MINUTES", "15"))
    host_offline_seconds: int = int(_get("HOST_OFFLINE_SECONDS", "90"))
    launch_timeout_minutes: int = int(_get("LAUNCH_TIMEOUT_MINUTES", "5"))
    hour_seconds: int = int(_get("HOUR_SECONDS", "3600"))
    # Hosts may only set prices inside this range (rupees per hour)
    min_price_paise: int = int(_get("MIN_PRICE_RUPEES", "5")) * 100
    max_price_paise: int = int(_get("MAX_PRICE_RUPEES", "100")) * 100

    cors_origins: tuple = tuple(o.strip() for o in _get("CORS_ORIGINS", "http://localhost:3000").split(",") if o.strip())

    @property
    def storage_enabled(self) -> bool:
        return bool(self.supabase_url and self.supabase_service_key)


settings = Settings()

if settings.payments_mode not in ("fake", "free", "razorpay"):
    raise SystemExit("PAYMENTS_MODE must be 'fake', 'free' or 'razorpay'")
