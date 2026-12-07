#!/usr/bin/env bash
# Gives the local backend a temporary public https address, so Razorpay can send webhooks.
# The address changes every time you run this: update it in Razorpay's webhook settings.
#   bash scripts/webhook-tunnel.sh          start (prints the webhook URL)
#   docker rm -f gpurent-webhook-tunnel     stop
set -euo pipefail

docker rm -f gpurent-webhook-tunnel >/dev/null 2>&1 || true
docker run -d --name gpurent-webhook-tunnel --network gpurent_default \
  --cap-drop ALL --security-opt no-new-privileges \
  cloudflare/cloudflared:latest tunnel --no-autoupdate --url http://backend:8000 >/dev/null

URL=""
for i in $(seq 1 30); do
  URL="$(docker logs gpurent-webhook-tunnel 2>&1 | grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' | head -n 1 || true)"
  [ -n "$URL" ] && break
  sleep 1
done
[ -n "$URL" ] || { echo "no tunnel address; see: docker logs gpurent-webhook-tunnel"; exit 1; }

echo "Waiting for the address to work..."
for i in $(seq 1 30); do
  curl -sf "$URL/health" >/dev/null && break
  sleep 2
done
echo
echo "Razorpay webhook URL:  $URL/webhooks/razorpay"
