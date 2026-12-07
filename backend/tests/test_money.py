"""Tests for the money rules. Run:  docker compose exec backend pytest -q"""
from datetime import datetime, timedelta, timezone

from app.money import booking_amount, split, unused_refund

T0 = datetime(2026, 12, 6, 10, 0, tzinfo=timezone.utc)


def test_booking_amount():
    assert booking_amount(1500, 2) == 3000  # 2 h x ₹15 = ₹30


def test_split_65_35():
    assert split(3000, 65) == (1950, 1050)
    assert split(1001, 65) == (650, 351)  # host rounded down, platform gets the leftover
    assert sum(split(12345, 65)) == 12345


def test_refund_everything_if_never_started():
    assert unused_refund(3000, None, None, T0) == 3000


def test_refund_unused_half():
    end = T0 + timedelta(hours=2)
    assert unused_refund(3000, T0, end, T0 + timedelta(hours=1)) == 1500


def test_no_refund_after_end():
    end = T0 + timedelta(hours=1)
    assert unused_refund(1500, T0, end, end + timedelta(minutes=5)) == 0
