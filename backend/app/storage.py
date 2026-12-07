"""Saved notebook files in Supabase Storage.

The agent never gets our Supabase key. Instead the backend makes short-lived SIGNED URLs:
a link that allows exactly one upload (or download) of one file for a limited time.
Files live at  <bucket>/<booking_id>/workspace.tar.gz
"""
import requests

from app.config import settings


def _headers() -> dict:
    key = settings.supabase_service_key
    headers = {"apikey": key}
    if key.startswith("eyJ"):  # legacy service_role keys are JWTs and also go here
        headers["Authorization"] = f"Bearer {key}"
    return headers


def _path(booking_id) -> str:
    return f"{settings.storage_bucket}/{booking_id}/workspace.tar.gz"


def upload_url(booking_id) -> str | None:
    if not settings.storage_enabled:
        return None
    resp = requests.post(f"{settings.supabase_url}/storage/v1/object/upload/sign/{_path(booking_id)}",
                         headers={**_headers(), "x-upsert": "true"}, timeout=15)
    resp.raise_for_status()
    return f"{settings.supabase_url}/storage/v1{resp.json()['url']}"


def download_url(booking_id, expires_seconds: int = 3600) -> str | None:
    """Signed download link, or None if storage is off or nothing was saved yet."""
    if not settings.storage_enabled:
        return None
    resp = requests.post(f"{settings.supabase_url}/storage/v1/object/sign/{_path(booking_id)}",
                         headers=_headers(), json={"expiresIn": expires_seconds}, timeout=15)
    if resp.status_code in (400, 404):  # object doesn't exist
        return None
    resp.raise_for_status()
    return f"{settings.supabase_url}/storage/v1{resp.json()['signedURL']}"


def ensure_bucket() -> None:
    """Create the private bucket on startup if it doesn't exist yet."""
    if not settings.storage_enabled:
        return
    resp = requests.post(f"{settings.supabase_url}/storage/v1/bucket", headers=_headers(),
                         json={"id": settings.storage_bucket, "name": settings.storage_bucket,
                               "public": False}, timeout=15)
    if resp.status_code not in (200, 201, 400, 409):  # 400/409 = already exists
        resp.raise_for_status()
