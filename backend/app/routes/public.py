"""GPU list shown on the home page (no login needed)."""
from fastapi import APIRouter

from app import db
from app.billing import now
from app.config import settings

router = APIRouter()


@router.get("/gpus")
def list_gpus():
    with db.transaction() as cur:
        cur.execute("""
            select g.id, g.model, g.vram_gb, g.price_per_hour_paise, h.name as host_name,
                   h.status as host_status, b.status as booking_status, b.end_time
            from gpus g
            join hosts h on h.id = g.host_id
            left join bookings b on b.gpu_id = g.id
                 and b.status in ('pending_payment', 'paid', 'starting', 'running')
            -- only approved hosts that are taking bookings (paused hosts still show
            -- while one of their GPUs is rented, so the renter sees "Booked until")
            where g.enabled and h.status <> 'disabled' and h.approved
              and (h.accepting or b.id is not null)
            order by g.price_per_hour_paise, g.model""")
        rows = cur.fetchall()

    gpus = []
    for r in rows:
        if r["host_status"] != "online":
            state = "offline"
        elif r["booking_status"] is None:
            state = "available"
        elif r["booking_status"] == "running":
            state = "booked"        # show "Booked until HH:MM"
        else:
            state = "reserved"      # someone is paying / notebook is starting
        gpus.append({
            "id": str(r["id"]), "model": r["model"], "vram_gb": r["vram_gb"],
            "price_per_hour_paise": r["price_per_hour_paise"], "host_name": r["host_name"],
            "state": state,
            "booked_until": r["end_time"].isoformat() if state == "booked" and r["end_time"] else None,
        })
    # payments: "free" tells the website to say "free while testing" instead of asking to pay
    return {"gpus": gpus, "server_time": now().isoformat(), "payments": settings.payments_mode}


@router.get("/health")
def health():
    return {"ok": True}
