"""Reads agent settings from a .env file and environment variables."""
import argparse
import os
from dataclasses import dataclass

from dotenv import load_dotenv


@dataclass
class Config:
    backend_url: str
    host_secret_key: str
    agent_name: str
    mode: str  # "fake" or "gpu"
    heartbeat_seconds: int
    job_poll_seconds: int
    snapshot_minutes: int
    launch_timeout_seconds: int
    cpu_image: str
    gpu_image: str
    cloudflared_image: str
    container_memory: str
    container_cpus: float
    container_pids: int
    container_shm: str
    container_disk: str
    snapshot_max_mb: int

    @property
    def image(self) -> str:
        return self.gpu_image if self.mode == "gpu" else self.cpu_image


def load_config(argv=None) -> Config:
    parser = argparse.ArgumentParser(description="GPU rental host agent")
    parser.add_argument("--env", default=".env", help="settings file (default: .env)")
    args = parser.parse_args(argv)
    # Values in the file win over values already in the environment
    load_dotenv(args.env, override=True)

    def env(name, default=None):
        value = os.getenv(name, default)
        if value is None or value == "":
            if default is None:
                raise SystemExit(f"Missing setting {name} (see agent/.env.example)")
            return default
        return value

    mode = env("AGENT_MODE", "fake")
    if mode not in ("fake", "gpu"):
        raise SystemExit("AGENT_MODE must be 'fake' or 'gpu'")

    return Config(
        backend_url=env("BACKEND_URL").rstrip("/"),
        host_secret_key=env("HOST_SECRET_KEY"),
        agent_name=env("AGENT_NAME", "host-1"),
        mode=mode,
        heartbeat_seconds=int(env("HEARTBEAT_SECONDS", "30")),
        job_poll_seconds=int(env("JOB_POLL_SECONDS", "5")),
        snapshot_minutes=int(env("SNAPSHOT_MINUTES", "5")),
        launch_timeout_seconds=int(env("LAUNCH_TIMEOUT_SECONDS", "120")),
        cpu_image=env("CPU_IMAGE", "gpurent/jupyter-cpu:dev"),
        gpu_image=env("GPU_IMAGE", "gpurent/jupyter-cuda:dev"),
        cloudflared_image=env("CLOUDFLARED_IMAGE", "cloudflare/cloudflared:latest"),
        container_memory=env("CONTAINER_MEMORY", "2g"),
        container_cpus=float(env("CONTAINER_CPUS", "2")),
        container_pids=int(env("CONTAINER_PIDS", "256")),
        container_shm=env("CONTAINER_SHM", "512m"),
        container_disk=os.getenv("CONTAINER_DISK", ""),
        snapshot_max_mb=int(env("SNAPSHOT_MAX_MB", "500")),
    )
