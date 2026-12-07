"""Starts and stops renter notebooks with Docker.

For each booking we create three things (same as scripts/start-notebook.sh):
  network  gpurent-net-<id>     private network only these two containers share
  notebook gpurent-nb-<id>      Jupyter, locked down (see CLAUDE.md security rules)
  tunnel   gpurent-tun-<id>     cloudflared quick tunnel -> public https link
All of them carry Docker labels so the agent can find its own containers again
after a restart, and two agents on one machine never touch each other's.
"""
import gzip
import logging
import re
import shutil
import tempfile
import time

import docker
import requests
from docker.errors import NotFound

from agent.config import Config

log = logging.getLogger("agent")

TUNNEL_URL_RE = re.compile(r"https://[a-z0-9-]+\.trycloudflare\.com")
WORKSPACE = "/workspace"


class LaunchError(Exception):
    """The notebook could not be started. The message is shown to the backend."""


def _short(booking_id: str) -> str:
    return booking_id.replace("-", "")[:12]


class ContainerManager:
    def __init__(self, cfg: Config):
        self.cfg = cfg
        self.client = docker.from_env()

    # ---------- names and labels ----------
    def _names(self, booking_id: str) -> tuple[str, str, str]:
        s = _short(booking_id)
        return f"gpurent-nb-{s}", f"gpurent-tun-{s}", f"gpurent-net-{s}"

    def _labels(self, booking_id: str, role: str) -> dict:
        return {"gpurent.agent": self.cfg.agent_name, "gpurent.booking": booking_id,
                "gpurent.role": role}

    # ---------- what is running here ----------
    def list_local(self) -> dict[str, str]:
        """Return {booking_id: docker status} for this agent's notebook containers."""
        found = {}
        filters = {"label": [f"gpurent.agent={self.cfg.agent_name}", "gpurent.role=notebook"]}
        for c in self.client.containers.list(all=True, filters=filters):
            found[c.labels["gpurent.booking"]] = c.status  # "running", "exited", ...
        return found

    def ensure_image(self, image: str) -> None:
        """Download the image if this host doesn't have it yet (first start, new version)."""
        try:
            self.client.images.get(image)
        except NotFound:
            log.info("downloading image %s (can take a while the first time)", image)
            self.client.images.pull(image)
            log.info("image %s ready", image)

    # ---------- start ----------
    def start(self, booking_id: str, token: str, restore_file: str | None = None) -> str:
        """Start notebook + tunnel. Returns the public notebook URL (with token).
        Raises LaunchError if anything fails; everything is cleaned up in that case."""
        nb_name, tun_name, net_name = self._names(booking_id)
        deadline = time.time() + self.cfg.launch_timeout_seconds
        self.stop(booking_id)  # remove leftovers from an earlier failed try

        try:
            self.ensure_image(self.cfg.image)
            self.ensure_image(self.cfg.cloudflared_image)
        except Exception as exc:
            raise LaunchError(f"could not get image: {exc}") from exc

        try:
            self.client.networks.create(net_name, labels=self._labels(booking_id, "network"))

            # Security rules: non-root, no capabilities, no privilege escalation,
            # memory/CPU/process limits, no published ports, no host folders.
            run_args = dict(
                name=nb_name,
                detach=True,
                network=net_name,
                user="1000:1000",
                cap_drop=["ALL"],
                security_opt=["no-new-privileges:true"],
                mem_limit=self.cfg.container_memory,
                memswap_limit=self.cfg.container_memory,  # no extra swap
                nano_cpus=int(self.cfg.container_cpus * 1e9),
                pids_limit=self.cfg.container_pids,
                shm_size=self.cfg.container_shm,  # PyTorch DataLoader needs shared memory
                environment={"JUPYTER_TOKEN": token},
                labels=self._labels(booking_id, "notebook"),
            )
            if self.cfg.container_disk:
                run_args["storage_opt"] = {"size": self.cfg.container_disk}
            if self.cfg.mode == "gpu":
                # Give the container the GPU (needs NVIDIA Container Toolkit)
                run_args["device_requests"] = [
                    docker.types.DeviceRequest(count=-1, capabilities=[["gpu"]])
                ]
            notebook = self.client.containers.run(self.cfg.image, **run_args)

            if restore_file:
                self._restore(notebook, restore_file)

            self.client.containers.run(
                self.cfg.cloudflared_image,
                ["tunnel", "--no-autoupdate", "--url", f"http://{nb_name}:8888"],
                name=tun_name,
                detach=True,
                network=net_name,
                cap_drop=["ALL"],
                security_opt=["no-new-privileges:true"],
                mem_limit="256m",
                labels=self._labels(booking_id, "tunnel"),
            )

            self._wait_for_jupyter(notebook, deadline)
            base_url = self._wait_for_tunnel_url(tun_name, deadline)
            self._wait_until_public(base_url, deadline)
            return f"{base_url}/lab?token={token}"
        except LaunchError:
            self.stop(booking_id)
            raise
        except Exception as exc:  # Docker errors, timeouts, ...
            self.stop(booking_id)
            raise LaunchError(f"{type(exc).__name__}: {exc}") from exc

    def _wait_for_jupyter(self, notebook, deadline: float) -> None:
        check = ["python", "-c",
                 "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8888/api')"]
        while time.time() < deadline:
            notebook.reload()
            if notebook.status != "running":
                logs = notebook.logs(tail=20).decode(errors="replace")
                raise LaunchError(f"notebook container stopped: {logs}")
            if notebook.exec_run(check).exit_code == 0:
                return
            time.sleep(1)
        raise LaunchError("Jupyter did not start in time")

    def _wait_for_tunnel_url(self, tun_name: str, deadline: float) -> str:
        tunnel = self.client.containers.get(tun_name)
        while time.time() < deadline:
            match = TUNNEL_URL_RE.search(tunnel.logs().decode(errors="replace"))
            if match:
                return match.group(0)
            time.sleep(1)
        raise LaunchError("Cloudflare tunnel did not give an address in time")

    def _wait_until_public(self, base_url: str, deadline: float) -> None:
        """Quick tunnels need a few seconds before the public address works.
        The renter's clock starts when we report 'running', so wait until it really works."""
        # Give the public check at most 60 s; some networks cache DNS failures, so if it
        # still fails we log a warning instead of failing a notebook that is probably fine.
        until = min(deadline, time.time() + 60)
        while time.time() < until:
            try:
                if requests.get(f"{base_url}/api", timeout=5).status_code == 200:
                    return
            except requests.RequestException:
                pass
            time.sleep(2)
        log.warning("tunnel %s not reachable from this host yet; reporting it anyway", base_url)

    def current_url(self, booking_id: str) -> str | None:
        """Rebuild the notebook link of a running booking (used after an agent restart)."""
        nb_name, tun_name, _ = self._names(booking_id)
        try:
            notebook = self.client.containers.get(nb_name)
            tunnel = self.client.containers.get(tun_name)
        except NotFound:
            return None
        match = TUNNEL_URL_RE.search(tunnel.logs().decode(errors="replace"))
        env = dict(e.split("=", 1) for e in notebook.attrs["Config"]["Env"])
        if not match or "JUPYTER_TOKEN" not in env:
            return None
        return f"{match.group(0)}/lab?token={env['JUPYTER_TOKEN']}"

    # ---------- stop ----------
    def stop(self, booking_id: str) -> None:
        """Remove notebook, tunnel and network. Safe to call if they don't exist."""
        nb_name, tun_name, net_name = self._names(booking_id)
        for name in (tun_name, nb_name):
            try:
                self.client.containers.get(name).remove(force=True)
            except NotFound:
                pass
        try:
            self.client.networks.get(net_name).remove()
        except NotFound:
            pass

    # ---------- save / restore /workspace ----------
    def snapshot(self, booking_id: str) -> str | None:
        """Pack /workspace into a .tar.gz temp file and return its path.
        Returns None if the container is gone or the archive is too big."""
        nb_name, _, _ = self._names(booking_id)
        try:
            notebook = self.client.containers.get(nb_name)
        except NotFound:
            return None
        limit = self.cfg.snapshot_max_mb * 1024 * 1024
        stream, _stat = notebook.get_archive(WORKSPACE)  # tar stream of /workspace
        tmp = tempfile.NamedTemporaryFile(suffix=".tar.gz", delete=False)
        with gzip.GzipFile(fileobj=tmp, mode="wb") as gz:
            for chunk in stream:
                gz.write(chunk)
                if tmp.tell() > limit:
                    tmp.close()
                    log.warning("booking %s: workspace bigger than %s MB, not saved",
                                booking_id, self.cfg.snapshot_max_mb)
                    return None
        tmp.close()
        return tmp.name

    def _restore(self, notebook, tar_gz_path: str) -> None:
        """Unpack a saved workspace into a fresh container."""
        with tempfile.NamedTemporaryFile(suffix=".tar") as plain:
            with gzip.open(tar_gz_path, "rb") as gz:
                shutil.copyfileobj(gz, plain)
            plain.flush()
            plain.seek(0)
            # Archive entries start with "workspace/", so extract at "/"
            notebook.put_archive("/", plain)
        log.info("restored saved files into %s", notebook.name)
