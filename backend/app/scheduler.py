"""Background jobs, run every 10 seconds inside the backend.

  1. Release GPUs held by bookings that were never paid.
  2. Mark hosts offline when their heartbeats stop.
  3. Bookings on an offline host: move them to another free GPU (failover),
     or fail them and refund the unused time.
  4. Paid bookings whose notebook never started: fail + full refund.
  5. Running bookings past their end time that the agent didn't report: end them.
  6. Send any refunds that are due (retries automatically if Razorpay fails).
"""
import asyncio
import logging
from datetime import timedelta

from psycopg.errors import UniqueViolation

from app import billing, db
from app.config import settings

log = logging.getLogger("scheduler")
INTERVAL_SECONDS = 10
LOCK_ID = 4242  # any number; makes sure only one backend copy runs these jobs at a time


def run_once() -> None:
    with db.transaction() as cur:
        cur.execute("select pg_try_advisory_xact_lock(%s) as ok", (LOCK_ID,))
        if not cur.fetchone()["ok"]:
            return

        # 1. unpaid holds
        cur.execute("""update bookings set status = 'expired', status_since = now()
                       where status = 'pending_payment' and created_at < now() - %s""",
                    (timedelta(minutes=settings.pending_payment_minutes),))

        # 2. silent hosts
        cur.execute("""update hosts set status = 'offline'
                       where status = 'online' and (last_seen is null or last_seen < now() - %s)
                       returning name""", (timedelta(seconds=settings.host_offline_seconds),))
        for row in cur.fetchall():
            log.warning("host %s went offline", row["name"])

        # 3. bookings stuck on offline hosts
        cur.execute("""select b.*, h.last_seen as host_last_seen from bookings b
                       join gpus g on g.id = b.gpu_id join hosts h on h.id = g.host_id
                       where h.status = 'offline' and b.status in ('paid', 'starting', 'running')
                       for update of b""")
        for b in cur.fetchall():
            move_or_fail(cur, b, "host went offline")

        # 4. never started
        timeout = timedelta(minutes=settings.launch_timeout_minutes)
        cur.execute("""select * from bookings
                       where (status in ('paid', 'starting')
                              or (status = 'running' and notebook_url is null))
                         and status_since < now() - %s for update""", (timeout,))
        for b in cur.fetchall():
            billing.fail_booking(cur, b, "notebook did not start in time")

        # 5. time is up but the agent never said so (e.g. agent crashed)
        cur.execute("""select id from bookings where status = 'running'
                       and end_time < now() - interval '2 minutes' for update""")
        for b in cur.fetchall():
            billing.end_booking(cur, b["id"])

    billing.process_refunds()


def move_or_fail(cur, b: dict, reason: str) -> None:
    """Failover: put the booking on another free GPU that is at least as good and costs
    no more. If none is free, fail it (which refunds unused time)."""
    cur.execute("select vram_gb from gpus where id = %s", (b["gpu_id"],))
    vram = cur.fetchone()["vram_gb"]
    cur.execute("""
        select g.id from gpus g join hosts h on h.id = g.host_id
        where g.enabled and h.status = 'online' and h.approved and h.accepting and g.id <> %s
          and g.vram_gb >= %s and g.price_per_hour_paise <= %s
          and not exists (select 1 from bookings x where x.gpu_id = g.id
                          and x.status in ('pending_payment', 'paid', 'starting', 'running'))
        order by g.price_per_hour_paise limit 1""", (b["gpu_id"], vram, b["price_per_hour_paise"]))
    target = cur.fetchone()
    if target:
        try:
            with cur.connection.transaction():
                if b["status"] == "running":
                    # Give back the minutes lost while the old host was silent
                    lost = billing.now() - (b["host_last_seen"] or billing.now())
                    billing.set_status(cur, b["id"], "running", gpu_id=target["id"],
                                       notebook_url=None, end_time=b["end_time"] + lost)
                else:
                    billing.set_status(cur, b["id"], "paid", gpu_id=target["id"], notebook_url=None)
            log.warning("booking %s moved to gpu %s (%s)", b["id"], target["id"], reason)
            return
        except UniqueViolation:
            pass  # someone grabbed that GPU at the same moment
    billing.fail_booking(cur, b, reason)


async def scheduler_loop() -> None:
    while True:
        try:
            await asyncio.to_thread(run_once)
        except Exception:
            log.exception("scheduler error")
        await asyncio.sleep(INTERVAL_SECONDS)
