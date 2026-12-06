#!/usr/bin/env bash
# Stop and delete a notebook session started by start-notebook.sh.
# Files inside the container are lost (auto-save to storage comes in Milestone 6).
#
# Usage:  bash scripts/stop-notebook.sh [session-name]      (default name: demo)
set -uo pipefail

NAME="${1:-demo}"

docker rm -f "nb-$NAME" "tunnel-$NAME" >/dev/null 2>&1
docker network rm "net-$NAME" >/dev/null 2>&1
echo "Stopped session '$NAME'."
