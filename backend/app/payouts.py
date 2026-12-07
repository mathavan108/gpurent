"""Host earnings and weekly payouts (shared by the admin API and the CLI).

A booking's host share counts as "owed" once the booking is settled and until it is
attached to a payout. Recording a payout attaches all owed bookings up to a date.
"""
from datetime import date, timedelta

from fastapi import HTTPException


def owed(cur, until: date, host_id=None) -> list[dict]:
    """Money owed to each host for bookings settled up to and including `until`."""
    cur.execute("""
        select h.id, h.name, h.upi_id, h.owner_name, u.email as owner_email, count(b.id) as bookings,
               coalesce(sum(b.host_share_paise), 0) as owed_paise
        from hosts h
        join gpus g on g.host_id = h.id
        join bookings b on b.gpu_id = g.id
        left join users u on u.id = h.owner_id
        where b.settled_at < %s and b.payout_id is null and b.host_share_paise > 0
          and (%s::uuid is null or h.id = %s::uuid)
        group by h.id, h.name, h.upi_id, h.owner_name, u.email
        order by h.name""", (until + timedelta(days=1), host_id, host_id))
    return cur.fetchall()


def record(cur, host_id, until: date, upi_reference: str) -> dict:
    """You sent the money by UPI: save the payout and mark those bookings as paid out."""
    rows = owed(cur, until, host_id)
    if not rows:
        raise HTTPException(409, "Nothing owed to this host")
    r = rows[0]
    cur.execute("""select min(b.settled_at)::date as first from bookings b join gpus g on g.id = b.gpu_id
                   where g.host_id = %s and b.payout_id is null and b.settled_at < %s""",
                (host_id, until + timedelta(days=1)))
    start = cur.fetchone()["first"]
    cur.execute("""insert into payouts (host_id, amount_paise, period_start, period_end, upi_reference)
                   values (%s, %s, %s, %s, %s) returning *""",
                (host_id, r["owed_paise"], start, until, upi_reference))
    payout = cur.fetchone()
    cur.execute("""update bookings b set payout_id = %s from gpus g
                   where g.id = b.gpu_id and g.host_id = %s and b.payout_id is null
                     and b.settled_at < %s and b.host_share_paise > 0""",
                (payout["id"], host_id, until + timedelta(days=1)))
    return payout
