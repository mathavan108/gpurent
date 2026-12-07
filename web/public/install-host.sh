#!/usr/bin/env bash
# GPU Rental - Linux (Ubuntu) host installer.
# The website's "Rent out your GPU" page gives you the exact line to paste:
#   curl -fsSL https://<site>/install-host.sh | GPURENT_API=... GPURENT_KEY=... GPURENT_NAME=... bash
# Needs: NVIDIA driver, Docker Engine, NVIDIA Container Toolkit (docs/gpu-host-setup.md, steps 2-4).
# Run it again any time to update. Stop renting: docker stop gpurent-agent
set -euo pipefail

AGENT_IMAGE="${GPURENT_AGENT_IMAGE:-ghcr.io/mathavan108/gpurent-agent:latest}"
GPU_IMAGE="${GPURENT_GPU_IMAGE:-ghcr.io/mathavan108/gpurent-jupyter-cuda:latest}"
TUNNEL_IMAGE="cloudflare/cloudflared:latest"

say()  { printf '\033[36m==> %s\033[0m\n' "$1"; }
fail() { printf '\n\033[31mSTOPPED: %s\033[0m\n\n' "$1"; exit 1; }

[ -n "${GPURENT_API:-}" ] && [ -n "${GPURENT_KEY:-}" ] \
  || fail "Copy the full install line from the website (Rent out your GPU page); it contains your machine key."
NAME=$(echo "${GPURENT_NAME:-$(hostname)}" | tr 'A-Z' 'a-z' | tr -c 'a-z0-9-\n' '-')

say "Checking the NVIDIA GPU..."
command -v nvidia-smi >/dev/null || fail "No NVIDIA driver found (see docs/gpu-host-setup.md step 2)."
nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader

say "Checking Docker..."
DOCKER="docker"
if ! docker info >/dev/null 2>&1; then DOCKER="sudo docker"; fi
$DOCKER info >/dev/null 2>&1 || fail "Docker is not installed or not running (see docs/gpu-host-setup.md step 3)."

say "Checking that Docker can use the GPU..."
$DOCKER run --rm --gpus all ubuntu nvidia-smi -L \
  || fail "Docker cannot use the GPU: install the NVIDIA Container Toolkit (docs/gpu-host-setup.md step 4)."

say "Downloading the programs (the notebook image is about 5 GB the first time)..."
for img in "$AGENT_IMAGE" "$GPU_IMAGE" "$TUNNEL_IMAGE"; do
  $DOCKER pull "$img" || fail "Could not download $img. Check the internet connection and try again."
done

# Give each renter about half of this machine's memory and CPU cores
RAM_GB=$(awk '/MemTotal/ {print int($2/1024/1024)}' /proc/meminfo)
MEM_GB=$(( RAM_GB / 2 - 1 )); [ "$MEM_GB" -lt 2 ] && MEM_GB=2
CPUS=$(( $(nproc) / 2 )); [ "$CPUS" -lt 2 ] && CPUS=2

say "Starting the GPU Rental agent..."
$DOCKER rm -f gpurent-agent >/dev/null 2>&1 || true
$DOCKER run -d --name gpurent-agent --restart unless-stopped --gpus all \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -e "BACKEND_URL=$GPURENT_API" -e "HOST_SECRET_KEY=$GPURENT_KEY" -e "AGENT_NAME=$NAME" \
  -e AGENT_MODE=gpu -e "GPU_IMAGE=$GPU_IMAGE" \
  -e "CONTAINER_MEMORY=${MEM_GB}g" -e "CONTAINER_CPUS=$CPUS" \
  "$AGENT_IMAGE" >/dev/null

say "Connecting to the website..."
for _ in $(seq 30); do
  sleep 3
  if $DOCKER logs gpurent-agent 2>&1 | grep -q "heartbeat ok"; then
    printf '\n\033[32mSUCCESS: %s is connected.\033[0m\n' "$NAME"
    echo "  - Your GPU shows as Online on the website; new machines are listed after admin approval."
    echo "  - Strongly recommended on Linux: block e-mail ports for renters:"
    echo "      curl -fsSL ${GPURENT_SITE:-https://gpurent-five.vercel.app}/block-smtp.sh | sudo bash"
    exit 0
  fi
done
$DOCKER logs --tail 15 gpurent-agent
fail "The agent started but could not reach the website. If it says 'heartbeat failed', make a new key on the website and run the line again."
