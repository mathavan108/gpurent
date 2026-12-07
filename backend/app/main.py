"""FastAPI app: wires the routes together and starts the background scheduler.

Run:  uvicorn app.main:app --reload --port 8000     API docs at http://localhost:8000/docs
"""
import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import db, storage
from app.config import settings
from app.routes import admin, agent, bookings, host, public, webhooks
from app.scheduler import scheduler_loop

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
log = logging.getLogger("app")


@asynccontextmanager
async def lifespan(app: FastAPI):
    db.pool.open(wait=True)
    try:
        storage.ensure_bucket()
    except Exception as exc:
        log.warning("could not check storage bucket: %s", exc)
    log.info("payments=%s storage=%s hour=%ss host_share=%s%%", settings.payments_mode,
             "on" if settings.storage_enabled else "off", settings.hour_seconds,
             settings.host_share_percent)
    task = asyncio.create_task(scheduler_loop())
    yield
    task.cancel()
    db.pool.close()


app = FastAPI(title="GPU Rental API", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.cors_origins),  # only our website may call the API from a browser
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(public.router)
app.include_router(bookings.router)
app.include_router(agent.router)
app.include_router(webhooks.router)
app.include_router(host.router)
app.include_router(admin.router)
