"""Admin API: approve hosts, disable bad ones, see who is owed, record UPI payouts.
Only users with users.is_admin = true (make one: python -m app.cli make-admin --email ...).
"""
from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app import db, payouts
from app.auth import User, require_admin

router = APIRouter(prefix="/admin", dependencies=[Depends(require_admin)])


class RecordPayout(BaseModel):
    host_id: str
    until: date
    upi_reference: str


@router.get("/hosts")
def all_hosts():
    with db.transaction() as cur:
        cur.execute("""
            select h.id, h.name, h.status, h.approved, h.accepting, h.mode, h.upi_id, h.last_seen,
                   h.created_at, h.owner_name, u.email as owner_email,
                   (select json_agg(json_build_object('model', g.model, 'vram_gb', g.vram_gb,
                                    'price_per_hour_paise', g.price_per_hour_paise) order by g.gpu_index)
                    from gpus g where g.host_id = h.id) as gpus,
                   -- reliability over the last 30 days: how many rentals failed because of the host
                   (select count(*) from bookings b join gpus g on g.id = b.gpu_id
                    where g.host_id = h.id and b.created_at > now() - interval '30 days'
                      and b.status not in ('pending_payment', 'expired')) as bookings_30d,
                   (select count(*) from bookings b join gpus g on g.id = b.gpu_id
                    where g.host_id = h.id and b.created_at > now() - interval '30 days'
                      and (b.failure_reason like 'host went offline%'
                           or b.failure_reason like 'notebook did not start%'
                           or b.failure_reason like 'notebook kept crashing%')) as host_failures_30d
            from hosts h left join users u on u.id = h.owner_id
            where h.removed_at is null
            order by h.approved, h.created_at desc""")
        return {"hosts": cur.fetchall()}


def _set(host_id: str, sql: str) -> dict:
    with db.transaction() as cur:
        cur.execute(sql + " where id = %s", (host_id,))
        if cur.rowcount == 0:
            raise HTTPException(404, "Host not found")
    return {"ok": True}


@router.post("/hosts/{host_id}/approve")
def approve(host_id: str):
    return _set(host_id, "update hosts set approved = true")


@router.post("/hosts/{host_id}/disable")
def disable(host_id: str):
    """Hide the host and reject its agent. Running bookings get moved or refunded by the
    scheduler once the host counts as offline."""
    return _set(host_id, "update hosts set status = 'disabled'")


@router.post("/hosts/{host_id}/enable")
def enable(host_id: str):
    return _set(host_id, "update hosts set status = 'offline'")  # online again at next heartbeat


@router.get("/bookings")
def all_bookings(q: str = "", status: str = ""):
    """Latest 100 bookings, for answering "I paid but...". q = renter email or booking id start."""
    q = q.strip().lower()
    with db.transaction() as cur:
        cur.execute("""
            select b.id, b.status, b.failure_reason, b.hours + b.extra_hours as hours,
                   b.price_per_hour_paise, b.total_paid_paise, b.refund_due_paise, b.refunded_paise,
                   b.host_share_paise, b.start_time, b.end_time, b.created_at,
                   u.email as renter_email, g.model, h.name as machine
            from bookings b
            join users u on u.id = b.renter_id
            join gpus g on g.id = b.gpu_id
            join hosts h on h.id = g.host_id
            where (%(q)s = '' or lower(u.email) like '%%' || %(q)s || '%%' or b.id::text like %(q)s || '%%')
              and (%(status)s = '' or b.status = %(status)s)
            order by b.created_at desc limit 100""", {"q": q, "status": status})
        return {"bookings": cur.fetchall()}


@router.get("/payouts")
def owed(until: date | None = None):
    until = until or date.today()
    with db.transaction() as cur:
        rows = payouts.owed(cur, until)
        cur.execute("""select p.*, h.name from payouts p join hosts h on h.id = p.host_id
                       order by p.created_at desc limit 50""")
        history = cur.fetchall()
    return {"until": until, "owed": rows, "history": history}


@router.post("/payouts")
def record_payout(body: RecordPayout, admin: User = Depends(require_admin)):
    if not body.upi_reference.strip():
        raise HTTPException(400, "Enter the UPI transaction reference (UTR)")
    with db.transaction() as cur:
        return payouts.record(cur, body.host_id, body.until, body.upi_reference.strip())
