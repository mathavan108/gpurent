#!/usr/bin/env bash
# Milestone 1: start a CPU Jupyter notebook and expose it on the internet with a
# Cloudflare quick tunnel. The Python host agent (Milestone 2) will do these same steps.
#
# Usage:  bash scripts/start-notebook.sh [session-name]     (default name: demo)
set -euo pipefail

NAME="${1:-demo}"                 # lets you run several sessions side by side
NB="nb-$NAME"                     # Jupyter container
TUN="tunnel-$NAME"                # cloudflared container
NET="net-$NAME"                   # private network shared by just these two
IMAGE="gpurent/jupyter-cpu:dev"
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"

echo "==> Building image $IMAGE (fast if nothing changed)"
docker build -q -t "$IMAGE" "$REPO_ROOT/templates/jupyter-cpu" >/dev/null

# Remove any old session with the same name
bash "$REPO_ROOT/scripts/stop-notebook.sh" "$NAME" >/dev/null 2>&1 || true

# Random 48-character token: this is the notebook's password
TOKEN="$(openssl rand -hex 24)"

echo "==> Creating private network $NET"
docker network create "$NET" >/dev/null

echo "==> Starting Jupyter container $NB"
# Security rules (see CLAUDE.md):
#   --user 1000:1000                 non-root user inside
#   --cap-drop ALL, no-new-privileges  no special Linux powers, can't gain them later
#   --memory/--cpus/--pids-limit     can't eat the whole machine or fork-bomb it
#   no -p / no -v                    no ports on the laptop, no host folders
# Disk limit (--storage-opt size=10G) is added on the real Ubuntu host; Docker Desktop doesn't support it.
docker run -d --name "$NB" \
  --network "$NET" \
  --user 1000:1000 \
  --cap-drop ALL \
  --security-opt no-new-privileges \
  --memory 2g --memory-swap 2g \
  --cpus 2 \
  --pids-limit 256 \
  --env JUPYTER_TOKEN="$TOKEN" \
  --label gpurent.session="$NAME" \
  "$IMAGE" >/dev/null

echo "==> Starting Cloudflare quick tunnel $TUN"
# cloudflared runs in its own container and reaches Jupyter by container name on the private network.
docker run -d --name "$TUN" \
  --network "$NET" \
  --cap-drop ALL \
  --security-opt no-new-privileges \
  --label gpurent.session="$NAME" \
  cloudflare/cloudflared:latest \
  tunnel --no-autoupdate --url "http://$NB:8888" >/dev/null

echo "==> Waiting for Jupyter to be ready"
for i in $(seq 1 60); do
  # /api answers without a token once the server is up
  if docker exec "$NB" python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8888/api')" 2>/dev/null; then
    break
  fi
  [ "$i" -eq 60 ] && { echo "Jupyter did not start. See: docker logs $NB"; exit 1; }
  sleep 1
done

echo "==> Waiting for the tunnel address"
URL=""
for i in $(seq 1 60); do
  URL="$(docker logs "$TUN" 2>&1 | grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' | head -n 1 || true)"
  [ -n "$URL" ] && break
  [ "$i" -eq 60 ] && { echo "No tunnel address. See: docker logs $TUN"; exit 1; }
  sleep 1
done

echo
echo "Notebook is ready (the tunnel can take ~30 s more before the page loads):"
echo
echo "    $URL/lab?token=$TOKEN"
echo
echo "Stop it with:  bash scripts/stop-notebook.sh $NAME"
