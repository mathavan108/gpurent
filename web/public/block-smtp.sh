#!/usr/bin/env bash
# Block renter containers from sending email (spam) on ports 25, 465, 587.
# Run once on the real Ubuntu GPU host (Milestone 7) after Docker starts:
#   sudo bash scripts/block-smtp.sh
#
# DOCKER-USER is a firewall chain Docker leaves for our own rules; it applies to
# traffic going out of containers. On Docker Desktop (WSL) the firewall lives in
# Docker's hidden VM, so running this in Ubuntu-on-WSL has no effect there.
set -euo pipefail

for PORT in 25 465 587; do
  # -C checks if the rule already exists, so running this twice doesn't add duplicates
  if ! iptables -C DOCKER-USER -p tcp --dport "$PORT" -j REJECT 2>/dev/null; then
    iptables -I DOCKER-USER -p tcp --dport "$PORT" -j REJECT
    echo "Blocked outgoing TCP port $PORT from containers"
  fi
done
