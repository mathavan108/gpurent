"""Agent API: used only by host agents, authenticated with the host secret key."""
from datetime import timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app import billing, db, storage
from app.auth import current_host

router = APIRouter(prefix="/agent")


class GpuInfo(BaseModel):
    index: int = 0
    model: str
    vram_gb: int


class Heartbeat(BaseModel):
    mode: str
    gpus: list[GpuInfo]
    running: list[str] = []


class StatusReport(BaseModel):
    status: Literal["starting", "running", "failed", "ended"]
    notebook_url: str | None = None
    error: str | None = None


@router.post("/heartbeat")
def heartbeat(body: Heartbeat, host: dict = Depends(current_host)):
    with db.transaction() as cur:
        cur.execute("""update hosts set last_seen = now(), mode = %s,
                              status = case when status = 'disabled' then status else 'online' end
                       where id = %s""", (body.mode, host["id"]))
        # Keep model / VRAM in sync with what the machine reports. A GPU we haven't seen
        # before (new host) is added with the host's chosen default price.
        default_price = host["default_price_paise"] or 1500
        for g in body.gpus:
            cur.execute("""insert into gpus (host_id, gpu_index, model, vram_gb, price_per_hour_paise)
                           values (%s, %s, %s, %s, %s)
                           on conflict (host_id, gpu_index)
                           do update set model = excluded.model, vram_gb = excluded.vram_gb""",
                        (host["id"], g.index, g.model, g.vram_gb, default_price))
    return {"ok": True}


@router.get("/jobs")
def jobs(host: dict = Depends(current_host)):
    """Bookings that should be running on this host now. The agent starts what's missing
    and stops anything not in this list."""
    with db.transaction() as cur:
        cur.execute("""
            select b.id, b.status, b.hours, b.extra_hours, b.end_time, b.session_token,
                   g.gpu_index
            from bookings b join gpus g on g.id = b.gpu_id
            where g.host_id = %s and b.status in ('paid', 'starting', 'running')
              and (b.end_time is null or b.end_time > now())""", (host["id"],))
        rows = cur.fetchall()
    return {"bookings": [{
        "id": str(r["id"]), "status": r["status"], "hours": r["hours"] + r["extra_hours"],
        "end_time": r["end_time"].isoformat() if r["end_time"] else None,
        "session_token": r["session_token"], "gpu_index": r["gpu_index"], "template": "jupyter",
    } for r in rows]}


def _host_booking(cur, booking_id: str, host: dict) -> dict:
    """A booking, but only if it currently belongs to one of this host's GPUs."""
    cur.execute("""select b.* from bookings b join gpus g on g.id = b.gpu_id
                   where b.id = %s and g.host_id = %s for update of b""", (booking_id, host["id"]))
    b = cur.fetchone()
    if b is None:
        raise HTTPException(404, "Booking not on this host")
    return b


@router.post("/bookings/{booking_id}/status")
def report_status(booking_id: str, body: StatusReport, host: dict = Depends(current_host)):
    with db.transaction() as cur:
        try:
            b = _host_booking(cur, booking_id, host)
        except HTTPException:
            return {"ok": False, "ignored": "booking is not on this host (moved or unknown)"}
        status = b["status"]

        if body.status == "starting" and status == "paid":
            billing.set_status(cur, b["id"], "starting")

        elif body.status == "running" and status in ("paid", "starting"):
            if not body.notebook_url:
                raise HTTPException(400, "notebook_url is required")
            # The renter's clock starts NOW, when the notebook is ready
            start = billing.now()
            end = start + billing.hours_to_delta(b["hours"] + b["extra_hours"])
            billing.set_status(cur, b["id"], "running", notebook_url=body.notebook_url,
                               start_time=start, end_time=end)

        elif body.status == "running" and status == "running":
            # Restarted (e.g. moved to another host): new link, same end time
            cur.execute("update bookings set notebook_url = %s where id = %s",
                        (body.notebook_url, b["id"]))

        elif body.status == "failed" and status in ("paid", "starting", "running"):
            billing.fail_booking(cur, b, body.error or "notebook failed on host")

        elif body.status == "ended" and status == "running":
            if b["end_time"] - billing.now() <= timedelta(seconds=60):
                billing.end_booking(cur, b["id"])  # normal end of time
            else:
                billing.fail_booking(cur, b, "notebook stopped early on host")
        else:
            return {"ok": False, "ignored": f"{body.status} not allowed when booking is {status}"}
    return {"ok": True}


@router.post("/bookings/{booking_id}/snapshot-urls")
def snapshot_urls(booking_id: str, host: dict = Depends(current_host)):
    """Signed links to save / restore this booking's /workspace.
    Only the host currently running the booking may upload, so an old host coming back
    online can't overwrite newer files."""
    with db.transaction() as cur:
        b = _host_booking(cur, booking_id, host)
    can_upload = b["status"] in ("starting", "running") or (
        b["status"] == "ended" and b["end_time"] and billing.now() - b["end_time"] < timedelta(minutes=10))
    return {"upload_url": storage.upload_url(booking_id) if can_upload else None,
            "download_url": storage.download_url(booking_id, expires_seconds=600)}
