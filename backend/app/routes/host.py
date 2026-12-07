"""Host API: "Rent out your GPU". Any logged-in user can register machines they own.

A new machine is hidden from renters until an admin approves it. The agent key is shown
ONCE when the machine is added (or a new key is made); we only store its hash.
"""
import re

from fastapi import APIRouter, Depends, HTTPException
from psycopg.errors import UniqueViolation
from pydantic import BaseModel

from app import db
from app.auth import User, current_user, new_host_key
from app.config import settings

router = APIRouter(prefix="/host")

NAME_RE = re.compile(r"^[a-z0-9][a-z0-9-]{2,29}$")
UPI_RE = re.compile(r"^[\w.\-]{2,256}@[a-zA-Z]{2,64}$")


class NewMachine(BaseModel):
    owner_name: str          # host's full name: only admins see it, never renters
    name: str
    upi_id: str
    price_rupees: float


class MachineUpdate(BaseModel):
    name: str | None = None
    upi_id: str | None = None
    accepting: bool | None = None


class PriceUpdate(BaseModel):
    price_rupees: float


def _check_price(rupees: float) -> int:
    paise = round(rupees * 100)
    if not settings.min_price_paise <= paise <= settings.max_price_paise:
        raise HTTPException(400, f"Price must be between ₹{settings.min_price_paise // 100} "
                                 f"and ₹{settings.max_price_paise // 100} per hour")
    return paise


def _check_owner_name(owner_name: str) -> str:
    owner_name = " ".join(owner_name.split())   # trim and squash extra spaces
    if not 2 <= len(owner_name) <= 80:
        raise HTTPException(400, "Please enter your full name (2-80 characters)")
    return owner_name


def _check_upi(upi_id: str) -> str:
    upi_id = upi_id.strip()
    if not UPI_RE.match(upi_id):
        raise HTTPException(400, "UPI ID looks wrong (example: yourname@okaxis)")
    return upi_id


def _my_host(cur, host_id: str, user: User) -> dict:
    cur.execute("""select * from hosts where id = %s and owner_id = %s and removed_at is null
                   for update""", (host_id, user.id))
    host = cur.fetchone()
    if host is None:
        raise HTTPException(404, "Machine not found")
    return host


@router.get("/config")
def host_config():
    """Price limits and the backend address, for the 'Add a machine' form."""
    return {"min_price_paise": settings.min_price_paise, "max_price_paise": settings.max_price_paise,
            "host_share_percent": settings.host_share_percent}


@router.get("/machines")
def my_machines(user: User = Depends(current_user)):
    with db.transaction() as cur:
        cur.execute("""select id, name, upi_id, status, approved, accepting, mode, last_seen,
                              default_price_paise, created_at
                       from hosts where owner_id = %s and removed_at is null
                       order by created_at""", (user.id,))
        hosts = cur.fetchall()
        for h in hosts:
            # GPUs on this machine, with the current rental (no renter details: privacy)
            cur.execute("""
                select g.id, g.model, g.vram_gb, g.price_per_hour_paise,
                       b.status as booking_status, b.end_time
                from gpus g
                left join bookings b on b.gpu_id = g.id
                     and b.status in ('pending_payment', 'paid', 'starting', 'running')
                where g.host_id = %s order by g.gpu_index""", (h["id"],))
            h["gpus"] = cur.fetchall()
    return {"machines": hosts}


@router.post("/machines")
def add_machine(body: NewMachine, user: User = Depends(current_user)):
    name = body.name.strip().lower()
    if not NAME_RE.match(name):
        raise HTTPException(400, "Name: 3-30 characters, lowercase letters, digits and '-'")
    owner_name = _check_owner_name(body.owner_name)
    upi = _check_upi(body.upi_id)
    price = _check_price(body.price_rupees)
    secret, secret_hash = new_host_key()
    try:
        with db.transaction() as cur:
            cur.execute("""insert into hosts (owner_id, owner_name, name, secret_key_hash, upi_id,
                                              default_price_paise)
                           values (%s, %s, %s, %s, %s, %s) returning id, name""",
                        (user.id, owner_name, name, secret_hash, upi, price))
            host = cur.fetchone()
    except UniqueViolation:
        raise HTTPException(409, "That machine name is taken, pick another")
    # The key is returned this one time only
    return {"machine": host, "host_secret_key": secret}


@router.patch("/machines/{host_id}")
def update_machine(host_id: str, body: MachineUpdate, user: User = Depends(current_user)):
    with db.transaction() as cur:
        _my_host(cur, host_id, user)
        if body.name is not None:
            name = body.name.strip().lower()
            if not NAME_RE.match(name):
                raise HTTPException(400, "Name: 3-30 characters, lowercase letters, digits and '-'")
            cur.execute("select 1 from hosts where name = %s and id <> %s", (name, host_id))
            if cur.fetchone():
                raise HTTPException(409, "That machine name is taken, pick another")
            cur.execute("update hosts set name = %s where id = %s", (name, host_id))
        if body.upi_id is not None:
            cur.execute("update hosts set upi_id = %s where id = %s", (_check_upi(body.upi_id), host_id))
        if body.accepting is not None:  # pause / resume new bookings
            cur.execute("update hosts set accepting = %s where id = %s", (body.accepting, host_id))
    return {"ok": True}


@router.delete("/machines/{host_id}")
def remove_machine(host_id: str, user: User = Depends(current_user)):
    """Remove a machine. Not while someone is renting it. Old rentals and payouts stay on
    record; the machine disappears everywhere and its agent key stops working."""
    with db.transaction() as cur:
        host = _my_host(cur, host_id, user)
        cur.execute("""select 1 from bookings b join gpus g on g.id = b.gpu_id
                       where g.host_id = %s and b.status in ('pending_payment', 'paid', 'starting', 'running')
                       limit 1""", (host_id,))
        if cur.fetchone():
            raise HTTPException(409, "Someone is renting this machine right now. Pause it, and remove "
                                     "it after the rental ends.")
        _, dead_hash = new_host_key()  # nobody knows this key, so the old agent is locked out
        # Free the name so it can be used again (the row stays for old bookings and payouts)
        cur.execute("""update hosts set removed_at = now(), status = 'disabled', accepting = false,
                              secret_key_hash = %s, name = left(name, 20) || '-removed-' || left(id::text, 6)
                       where id = %s""", (dead_hash, host["id"]))
        cur.execute("update gpus set enabled = false where host_id = %s", (host["id"],))
    return {"ok": True}


@router.post("/machines/{host_id}/new-key")
def new_key(host_id: str, user: User = Depends(current_user)):
    """Replace the agent key (e.g. if it leaked). The old key stops working immediately."""
    secret, secret_hash = new_host_key()
    with db.transaction() as cur:
        _my_host(cur, host_id, user)
        cur.execute("update hosts set secret_key_hash = %s where id = %s", (secret_hash, host_id))
    return {"host_secret_key": secret}


@router.patch("/gpus/{gpu_id}")
def set_price(gpu_id: str, body: PriceUpdate, user: User = Depends(current_user)):
    """New price applies to new bookings only (each booking keeps the price it was made at)."""
    price = _check_price(body.price_rupees)
    with db.transaction() as cur:
        cur.execute("""update gpus g set price_per_hour_paise = %s from hosts h
                       where g.id = %s and h.id = g.host_id and h.owner_id = %s""",
                    (price, gpu_id, user.id))
        if cur.rowcount == 0:
            raise HTTPException(404, "GPU not found")
    return {"ok": True}


@router.get("/earnings")
def earnings(user: User = Depends(current_user)):
    """Totals and recent rentals across all of this user's machines."""
    with db.transaction() as cur:
        cur.execute("""
            select coalesce(sum(b.host_share_paise), 0) as earned_paise,
                   coalesce(sum(b.host_share_paise) filter (where b.payout_id is null), 0) as owed_paise,
                   count(b.id) as bookings
            from bookings b join gpus g on g.id = b.gpu_id join hosts h on h.id = g.host_id
            where h.owner_id = %s and b.settled_at is not null""", (user.id,))
        totals = cur.fetchone()
        cur.execute("""
            select coalesce(sum(p.amount_paise), 0) as paid_out_paise from payouts p
            join hosts h on h.id = p.host_id where h.owner_id = %s""", (user.id,))
        totals.update(cur.fetchone())

        cur.execute("""
            select b.id, h.name as machine, g.model, b.hours + b.extra_hours as hours, b.status,
                   b.total_paid_paise, b.refunded_paise, b.host_share_paise, b.created_at,
                   b.payout_id is not null as paid_out
            from bookings b join gpus g on g.id = b.gpu_id join hosts h on h.id = g.host_id
            where h.owner_id = %s and b.status not in ('pending_payment', 'expired')
            order by b.created_at desc limit 30""", (user.id,))
        recent = cur.fetchall()

        cur.execute("""
            select p.id, h.name as machine, p.amount_paise, p.period_start, p.period_end,
                   p.upi_reference, p.created_at
            from payouts p join hosts h on h.id = p.host_id
            where h.owner_id = %s order by p.created_at desc""", (user.id,))
        payouts = cur.fetchall()
    return {"totals": totals, "recent": recent, "payouts": payouts,
            "host_share_percent": settings.host_share_percent}
