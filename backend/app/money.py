"""Small money calculations, kept separate so they are easy to test.
All amounts are integer paise (₹1 = 100 paise)."""
from datetime import datetime


def booking_amount(price_per_hour_paise: int, hours: int) -> int:
    """2 hours x ₹15 = ₹30 -> 3000 paise."""
    return price_per_hour_paise * hours


def split(kept_paise: int, host_share_percent: int) -> tuple[int, int]:
    """Split money we keep (paid minus refunded) into (host share, platform fee).
    Host share is rounded down; the platform gets the leftover paisa."""
    host = kept_paise * host_share_percent // 100
    return host, kept_paise - host


def unused_refund(total_paid_paise: int, start: datetime | None, end: datetime | None,
                  now: datetime) -> int:
    """Money for the time the renter could not use.
    Not started yet -> everything back. Running -> the unused fraction, rounded down."""
    if start is None or end is None:
        return total_paid_paise
    total_seconds = (end - start).total_seconds()
    if total_seconds <= 0:
        return 0
    unused_seconds = max(0.0, (end - max(now, start)).total_seconds())
    return int(total_paid_paise * unused_seconds // total_seconds)
