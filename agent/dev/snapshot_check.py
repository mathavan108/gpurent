"""Checks that saving and restoring /workspace works with real Docker containers.
Run inside an agent container:
    docker compose exec -T agent1 python - < agent/dev/snapshot_check.py
"""
import os
import uuid

from agent.config import load_config
from agent.containers import ContainerManager

cfg = load_config([])
cfg.agent_name = "snapshot-check"  # keep these containers apart from real bookings
docker = ContainerManager(cfg)
a, b = str(uuid.uuid4()), str(uuid.uuid4())

try:
    print("starting notebook A...")
    docker.start(a, "tok-a")
    nb_a = docker.client.containers.get(docker._names(a)[0])
    nb_a.exec_run(["sh", "-c", "mkdir -p /workspace/data && echo hello-from-A > /workspace/data/note.txt"])

    path = docker.snapshot(a)
    print(f"snapshot: {os.path.getsize(path)} bytes")

    print("starting notebook B from the snapshot...")
    docker.start(b, "tok-b", restore_file=path)
    nb_b = docker.client.containers.get(docker._names(b)[0])
    out = nb_b.exec_run(["sh", "-c", "cat /workspace/data/note.txt; stat -c '%U' /workspace/data/note.txt"])
    print(out.output.decode().strip())
    assert b"hello-from-A" in out.output and b"student" in out.output
    print("SNAPSHOT/RESTORE OK")
finally:
    docker.stop(a)
    docker.stop(b)
