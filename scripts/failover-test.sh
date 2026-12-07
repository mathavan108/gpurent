#!/usr/bin/env bash
# Milestone 6 failover test with two fake hosts. Needs PAYMENTS_MODE=fake.
#   1. book a 4-"hour" notebook (lands on host-1 or host-2)
#   2. stop that host's agent  -> backend notices (~90 s) -> booking moves to the other host
#   3. stop the other agent too -> no GPU left -> booking fails and unused time is refunded
# Usage:  bash scripts/failover-test.sh
set -euo pipefail
cd "$(dirname "$0")/.."

e2e() { docker compose exec -T backend python -m scripts.e2e "$@"; }
sql() { docker compose exec -T db psql -U postgres -d gpurent -tA -c "$1"; }

echo "==> Starting both agents"
docker compose --profile failover up -d --build agent1 agent2 >/dev/null
sleep 35   # let both heartbeat

echo "==> Booking"
e2e book 4 | tee /tmp/book.txt
BID=$(grep -o 'booked [0-9a-f-]*' /tmp/book.txt | cut -d' ' -f2)
HOST=$(sql "select h.name from bookings b join gpus g on g.id=b.gpu_id join hosts h on h.id=g.host_id where b.id='$BID'")
OTHER=$([ "$HOST" = host-1 ] && echo host-2 || echo host-1)
svc() { [ "$1" = host-1 ] && echo agent1 || echo agent2; }
echo "booking $BID runs on $HOST"
END1=$(sql "select end_time from bookings where id='$BID'")

echo "==> Simulating $HOST going offline (stopping its agent)"
docker compose stop "$(svc "$HOST")" >/dev/null
echo "waiting for the booking to move to $OTHER (about 2 minutes)..."
for i in $(seq 1 60); do
  NOW_HOST=$(sql "select h.name from bookings b join gpus g on g.id=b.gpu_id join hosts h on h.id=g.host_id where b.id='$BID'")
  URL=$(sql "select coalesce(notebook_url,'') from bookings where id='$BID'")
  [ "$NOW_HOST" = "$OTHER" ] && [ -n "$URL" ] && break
  sleep 5
done
echo "booking now on: $NOW_HOST"
echo "new link: ${URL%%\?*}"
echo "end time before: $END1"
echo "end time after:  $(sql "select end_time from bookings where id='$BID'")  (lost minutes given back)"
[ "$NOW_HOST" = "$OTHER" ] || { echo "FAILOVER FAILED"; exit 1; }

echo "==> Now $OTHER goes offline too: nowhere to move, so unused time must be refunded"
docker compose stop "$(svc "$OTHER")" >/dev/null
e2e wait "$BID" refunded ended failed | tail -n 1
sql "select status, failure_reason, total_paid_paise, refund_due_paise, refunded_paise, host_share_paise, platform_fee_paise from bookings where id='$BID'"

echo "==> Bringing both agents back (they clean up their old containers)"
docker compose --profile failover up -d agent1 agent2 >/dev/null
echo "FAILOVER TEST DONE"
