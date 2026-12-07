"""Finds out which GPU this host has.

fake mode: pretends to have an RTX 3060 with 6 GB so the whole flow works on a laptop
without a GPU. gpu mode: asks the NVIDIA driver with nvidia-smi.
"""
import os
import subprocess

FAKE_GPUS = [{"index": 0, "model": "RTX 3060", "vram_gb": 6}]


def get_gpus(mode: str) -> list[dict]:
    if mode == "fake":
        return FAKE_GPUS

    try:
        result = subprocess.run(
            ["nvidia-smi", "--query-gpu=index,name,memory.total", "--format=csv,noheader,nounits"],
            capture_output=True, text=True, check=True, timeout=20,
        )
    except (OSError, subprocess.SubprocessError):
        # Some setups (e.g. Docker Desktop on Windows) don't put nvidia-smi inside the agent
        # container. The installer script then reads the GPU on the host and passes it here.
        if os.getenv("GPU_MODEL"):
            return [{"index": 0, "model": os.environ["GPU_MODEL"],
                     "vram_gb": int(os.getenv("GPU_VRAM_GB", "4"))}]
        raise
    gpus = []
    for line in result.stdout.strip().splitlines():
        # Example line: "0, NVIDIA GeForce RTX 3060 Laptop GPU, 6144"
        index, name, mem_mib = [part.strip() for part in line.split(",")]
        model = name.replace("NVIDIA ", "").replace("GeForce ", "")
        gpus.append({"index": int(index), "model": model, "vram_gb": round(int(mem_mib) / 1024)})
    return gpus
