"""Small wrapper around the backend's agent API.

Every request carries the host's secret key: Authorization: Bearer <HOST_SECRET_KEY>.
"""
import requests


class BackendClient:
    def __init__(self, base_url: str, secret_key: str):
        self.base_url = base_url
        self.session = requests.Session()
        self.session.headers["Authorization"] = f"Bearer {secret_key}"

    def _post(self, path: str, body: dict) -> dict:
        resp = self.session.post(self.base_url + path, json=body, timeout=15)
        resp.raise_for_status()
        return resp.json()

    def heartbeat(self, mode: str, gpus: list[dict], running: list[str]) -> dict:
        """Tell the backend we are alive (every 30 s)."""
        return self._post("/agent/heartbeat", {"mode": mode, "gpus": gpus, "running": running})

    def get_jobs(self) -> list[dict]:
        """Bookings that should be running on this host right now."""
        resp = self.session.get(self.base_url + "/agent/jobs", timeout=15)
        resp.raise_for_status()
        return resp.json()["bookings"]

    def report(self, booking_id: str, status: str, notebook_url: str | None = None,
               error: str | None = None) -> dict:
        """Report starting / running (+ link) / failed (+ reason) / ended."""
        return self._post(f"/agent/bookings/{booking_id}/status",
                          {"status": status, "notebook_url": notebook_url, "error": error})

    def snapshot_urls(self, booking_id: str) -> dict:
        """Signed URLs to upload / download this booking's saved files.
        Returns {"upload_url": ..., "download_url": ...}; values are None if storage is off
        or (for download) no snapshot exists yet."""
        return self._post(f"/agent/bookings/{booking_id}/snapshot-urls", {})
