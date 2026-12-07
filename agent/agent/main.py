"""The agent's main loop.

Every few seconds the agent:
  1. sends a heartbeat (every HEARTBEAT_SECONDS) so the backend knows this host is online,
  2. asks the backend which bookings should be running here ("jobs"),
  3. compares that list with the containers really running here and fixes differences:
       - booking should run but no container  -> start it (restoring saved files if any)
       - container runs but booking is over   -> save files, stop it, report "ended"
  4. saves each running notebook's /workspace every SNAPSHOT_MINUTES.

This "compare and fix" style (called reconciling) means a crashed or restarted agent
simply picks up where it left off. Slow work (starting, saving) runs in background
threads so heartbeats never stop.
"""
import logging
import os
import time
from concurrent.futures import Future, ThreadPoolExecutor
from datetime import datetime, timezone

import requests

from agent.api_client import BackendClient
from agent.config import Config, load_config
from agent.containers import ContainerManager, LaunchError
from agent.gpu_info import get_gpus

log = logging.getLogger("agent")

MAX_RESTARTS = 2  # how many times we restart a crashed notebook before giving up


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Agent:
    def __init__(self, cfg: Config):
        self.cfg = cfg
        self.api = BackendClient(cfg.backend_url, cfg.host_secret_key)
        self.docker = ContainerManager(cfg)
        self.gpus = get_gpus(cfg.mode)
        self.pool = ThreadPoolExecutor(max_workers=4)
        self.busy: dict[str, Future] = {}         # booking_id -> background task
        self.end_times: dict[str, datetime] = {}  # last end times the backend told us
        self.last_heartbeat = 0.0
        self.last_snapshot: dict[str, float] = {}
        self.restarts: dict[str, int] = {}

    # ---------- main loop ----------
    def run_forever(self) -> None:
        log.info("agent started: mode=%s gpus=%s backend=%s",
                 self.cfg.mode, self.gpus, self.cfg.backend_url)
        # Download the notebook images in the background so the first rental starts fast
        for image in (self.cfg.image, self.cfg.cloudflared_image):
            self.pool.submit(self._prefetch, image)
        while True:
            try:
                self.tick()
            except Exception:
                log.exception("unexpected error in main loop")
            time.sleep(self.cfg.job_poll_seconds)

    def _prefetch(self, image: str) -> None:
        try:
            self.docker.ensure_image(image)
        except Exception as exc:
            log.warning("could not download %s yet: %s", image, exc)

    def tick(self) -> None:
        self._forget_finished_tasks()
        local = self.docker.list_local()

        if time.time() - self.last_heartbeat >= self.cfg.heartbeat_seconds:
            try:
                running = [b for b, s in local.items() if s == "running"]
                self.api.heartbeat(self.cfg.mode, self.gpus, running)
                self.last_heartbeat = time.time()
                log.info("heartbeat ok (%d running)", len(running))
            except requests.RequestException as exc:
                log.warning("heartbeat failed: %s", exc)

        try:
            jobs = self.api.get_jobs()
        except requests.RequestException as exc:
            # Backend unreachable: still stop notebooks whose time is up.
            log.warning("cannot reach backend (%s); only enforcing known end times", exc)
            for booking_id in local:
                end = self.end_times.get(booking_id)
                if end and end <= utcnow():
                    self._submit(booking_id, self._finish, booking_id)
            return

        self._reconcile(jobs, local)
        self._autosave(local)

    # ---------- compare wanted vs. actual ----------
    def _reconcile(self, jobs: list[dict], local: dict[str, str]) -> None:
        wanted = {job["id"]: job for job in jobs}
        self.end_times = {
            bid: datetime.fromisoformat(job["end_time"])
            for bid, job in wanted.items() if job.get("end_time")
        }
        now = utcnow()

        for bid, job in wanted.items():
            if bid in self.busy:
                continue
            end = self.end_times.get(bid)
            state = local.get(bid)  # None = no container here
            if end and end <= now:
                if state is not None:
                    self._submit(bid, self._finish, bid)  # time is up
                continue
            if state == "running":
                if job["status"] != "running":
                    # Container is up but the backend never got the link (e.g. it was down)
                    self._submit(bid, self._report_running, bid)
                continue
            if state is not None:  # container exists but crashed
                self.restarts[bid] = self.restarts.get(bid, 0) + 1
                if self.restarts[bid] > MAX_RESTARTS:
                    self._submit(bid, self._give_up, bid, "notebook kept crashing")
                    continue
                log.warning("booking %s: container %s, restarting", bid, state)
            self._submit(bid, self._launch, job)

        for bid in local:
            if bid not in wanted and bid not in self.busy:
                # Booking ended, was cancelled, or moved: clean up
                self._submit(bid, self._finish, bid)

    def _autosave(self, local: dict[str, str]) -> None:
        every = self.cfg.snapshot_minutes * 60
        for bid, state in local.items():
            if state != "running" or bid in self.busy:
                continue
            last = self.last_snapshot.setdefault(bid, time.time())  # first save after 5 min
            if time.time() - last >= every:
                self._submit(bid, self._save, bid)

    # ---------- background tasks ----------
    def _submit(self, booking_id: str, fn, *args) -> None:
        self.busy[booking_id] = self.pool.submit(fn, *args)

    def _forget_finished_tasks(self) -> None:
        for bid, fut in list(self.busy.items()):
            if fut.done():
                del self.busy[bid]
                if fut.exception():
                    log.error("booking %s: task failed: %r", bid, fut.exception())

    def _launch(self, job: dict) -> None:
        bid = job["id"]
        restoring = job["status"] == "running"  # it ran before: bring back saved files
        if job["status"] == "paid":
            self.api.report(bid, "starting")
        log.info("booking %s: starting notebook%s", bid, " (restoring files)" if restoring else "")

        restore_file = self._download_snapshot(bid) if restoring else None
        try:
            url = self.docker.start(bid, job["session_token"], restore_file)
        except LaunchError as exc:
            log.error("booking %s: launch failed: %s", bid, exc)
            self.api.report(bid, "failed", error=str(exc)[:500])
            return
        finally:
            if restore_file:
                os.remove(restore_file)
        self.last_snapshot[bid] = time.time()
        self.api.report(bid, "running", notebook_url=url)
        log.info("booking %s: running at %s", bid, url.split("?")[0])

    def _report_running(self, bid: str) -> None:
        url = self.docker.current_url(bid)
        if url:
            self.api.report(bid, "running", notebook_url=url)

    def _finish(self, bid: str) -> None:
        """Save files, stop the containers, tell the backend."""
        log.info("booking %s: stopping (saving files first)", bid)
        try:
            self._save(bid)
        except Exception as exc:
            log.warning("booking %s: final save failed: %s", bid, exc)
        self.docker.stop(bid)
        self.last_snapshot.pop(bid, None)
        self.restarts.pop(bid, None)
        try:
            self.api.report(bid, "ended")
        except requests.RequestException as exc:
            log.warning("booking %s: could not report end: %s", bid, exc)
        log.info("booking %s: stopped", bid)

    def _give_up(self, bid: str, reason: str) -> None:
        try:
            self._save(bid)
        except Exception:
            pass
        self.docker.stop(bid)
        self.api.report(bid, "failed", error=reason)

    def _save(self, bid: str) -> None:
        """Upload /workspace to storage (if storage is configured in the backend)."""
        self.last_snapshot[bid] = time.time()
        upload_url = self.api.snapshot_urls(bid).get("upload_url")
        if not upload_url:
            return  # storage not configured
        path = self.docker.snapshot(bid)
        if not path:
            return
        try:
            size_mb = os.path.getsize(path) / 1e6
            with open(path, "rb") as f:
                resp = requests.put(upload_url, data=f, timeout=600,
                                    headers={"Content-Type": "application/gzip",
                                             "x-upsert": "true"})
            resp.raise_for_status()
            log.info("booking %s: saved workspace (%.1f MB)", bid, size_mb)
        finally:
            os.remove(path)

    def _download_snapshot(self, bid: str) -> str | None:
        try:
            url = self.api.snapshot_urls(bid).get("download_url")
            if not url:
                return None
            resp = requests.get(url, stream=True, timeout=600)
            if resp.status_code != 200:
                return None
            path = f"/tmp/restore-{bid}.tar.gz"
            with open(path, "wb") as f:
                for chunk in resp.iter_content(1 << 20):
                    f.write(chunk)
            return path
        except requests.RequestException as exc:
            log.warning("booking %s: could not download saved files: %s", bid, exc)
            return None


def main() -> None:
    cfg = load_config()
    logging.basicConfig(level=logging.INFO,
                        format=f"%(asctime)s [{cfg.agent_name}] %(levelname)s %(message)s")
    logging.getLogger("urllib3").setLevel(logging.WARNING)
    try:
        Agent(cfg).run_forever()
    except KeyboardInterrupt:
        # Containers keep running; the agent adopts them again when it restarts.
        log.info("agent stopped by user")
