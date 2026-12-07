"""Checks Supabase Storage works: upload a small file with a signed URL, download it back.
    docker compose exec backend python -m scripts.storage_check
"""
import requests

from app import storage

test_id = "storage-check"
up = storage.upload_url(test_id)
assert up, "storage is off: SUPABASE_URL / SUPABASE_SERVICE_KEY not set"
r = requests.put(up, data=b"hello storage", headers={"Content-Type": "application/gzip", "x-upsert": "true"},
                 timeout=30)
print("upload:", r.status_code, r.text[:200])
down = storage.download_url(test_id, expires_seconds=60)
data = requests.get(down, timeout=30).content
print("download:", data)
assert data == b"hello storage"
print("STORAGE OK")
