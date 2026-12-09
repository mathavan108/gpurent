# RentRig — GPU rental marketplace (Phase 1) — project notes for Claude

Students in India rent a GPU by the hour and get a private Jupyter notebook in the browser.
The owner is a student: explain what each part does, give exact commands, prefer simple readable
code with short comments. All 7 milestones are built; see docs/LEARNING-GUIDE.md for the tour.

## Product rules
- Renter picks a GPU, chooses 1, 2 or 4 hours, pays upfront with UPI via Razorpay (TEST mode only).
  **Live site currently runs PAYMENTS_MODE=free** (testing with friends: no payment step, amounts
  are not real money). Switch back with PAYMENTS_MODE=razorpay on Render + render.yaml.
- No wallet. Price = price_per_hour × hours (e.g. 2 h × ₹15 = ₹30).
- The clock starts when the notebook is READY (agent reports "running"), not at payment.
- Countdown in the UI, warnings at 10 and 5 min left, "Extend 1 hour" = another payment.
- At end time: agent saves /workspace, stops the containers.
- Launch fails / host offline after payment → automatic refund of unused time.
- Revenue split: **host 65%, platform 35%** (HOST_SHARE_PERCENT, saved per booking).
- Host payouts: manual weekly UPI, recorded with `python -m app.cli record-payout`.
- One GPU = one active booking (partial unique index `one_active_booking_per_gpu`).

## Two sides of the marketplace
- Renters: `/` GPU list → book → `/bookings/[id]`.
- Hosts: `/host` "Rent out your GPU": add machine (agent key shown once), status, price within
  MIN/MAX_PRICE_RUPEES, pause, new key, earnings + payouts. Agent heartbeat auto-creates the GPU row.
- New hosts have `approved=false` and are hidden until an admin approves on `/admin`
  (hosts list with 30-day host-failure count, approve/disable, record UPI payouts).
- `accepting=false` (paused) hides a host from new bookings; running rentals continue.
- Owners can't rent their own GPU. Make an admin: `python -m app.cli make-admin --email ...`.

## Layout
```
agent/       Python host agent (runs in Docker in dev, systemd on the GPU host)
  agent/main.py        reconcile loop: heartbeat, jobs, start/stop, autosave
  agent/containers.py  Docker: notebook + cloudflared + private network per booking
  deploy/              systemd units for the GPU host
backend/     FastAPI + Postgres (Supabase in prod)
  migrations/*.sql     schema, applied by `python -m app.migrate`
  app/billing.py       booking life cycle + all money rules (paid, fail, refund, settle)
  app/scheduler.py     every 10 s: expire unpaid, host offline, failover, timeouts, refunds
  app/routes/          public (/gpus), bookings (renter), agent (/agent/*), webhooks,
                       host (/host/*, machine owners), admin (/admin/*, is_admin only)
  app/payouts.py       owed / record payout (used by admin API and CLI)
  app/cli.py           make-admin, create-host, list, payouts, record-payout
  scripts/e2e.py       end-to-end test acting as a renter (fake payments)
web/         Next.js 16 App Router + Tailwind; client components, Supabase Auth in browser
templates/   jupyter-cpu (dev/fake), jupyter-cuda (RTX 3060)
scripts/     M1 demo scripts, failover-test.sh, block-smtp.sh
docs/        LEARNING-GUIDE.md, going-live.md, gpu-host-setup.md
```

## Dev environment (Windows + WSL2 + Docker Desktop)
- Repo at C:\folder1 (= /mnt/c/folder1 in WSL). WSL Ubuntu has no pip/venv and no sudo for
  Claude, so Python services run in Docker Compose: `docker compose up -d --build`.
- Web runs on Windows Node: `cd web; npm run dev` (http://localhost:3000).
- backend/.env (git-ignored, holds the owner's secrets: don't read it): connected to Supabase
  project keghtidtbxfaukdniuev (Auth with ES256/JWKS + Storage; DB is still local Postgres) and
  Razorpay TEST mode. scripts/e2e.py can't mint tokens with ES256; API tests override
  current_user instead (tests/test_host_flow.py). scripts/storage_check.py, razorpay_check.py,
  scripts/webhook-tunnel.sh (temporary public URL for the Razorpay webhook).
- agent/.env.host1 and .env.host2 (git-ignored) hold the two dev host keys.
- Tests: `docker compose exec backend pytest -q`, `... python -m scripts.e2e full`,
  `bash scripts/failover-test.sh`, `docker compose exec -T agent1 python - < agent/dev/snapshot_check.py`.
- web/AGENTS.md: Next 16 differs from older versions; read node_modules/next/dist/docs before
  changing web code. cacheComponents is on: client hooks (useParams/useSearchParams) need Suspense.

## Key design decisions
- Money in integer paise. `payments` table holds every Razorpay order (booking + each extension);
  `refunds` table every refund. Booking keeps totals: total_paid, refund_due, refunded.
- Statuses: pending_payment → paid → starting → running → ended; failed (refund due) → refunded;
  pending_payment → expired after PENDING_PAYMENT_MINUTES.
- Payment confirmed by checkout signature + Razorpay API fetch, OR webhook; `mark_paid` is idempotent.
- Refunds are "due" amounts processed by the scheduler, so failures retry automatically.
- Failover: booking on an offline host moves to a free GPU with ≥ VRAM and ≤ price; running
  bookings keep end_time + lost minutes and restore the last /workspace snapshot. No free GPU →
  fail + refund unused time.
- Agent is stateless: compares backend's wanted bookings with labelled local containers.
  Only the booking's current host may upload snapshots.
- Fake modes for dev: AGENT_MODE=fake (CPU image, "RTX 3060, 6GB"), PAYMENTS_MODE=fake.

## Container security rules (every renter container)
Non-root uid 1000, `--cap-drop ALL`, no-new-privileges, memory/CPU/pids/shm limits, disk limit
via CONTAINER_DISK on XFS hosts, random token per booking, no published ports, no host mounts,
SMTP ports blocked via DOCKER-USER (gpu host), stopped at end_time.

## Secrets
Real values only in git-ignored .env files; commit .env.example files with placeholders.

## Status (2026-12-07) and next steps
Done + tested locally: all 7 milestones, host self-service (/host) and admin (/admin),
9 backend tests pass, a real Razorpay TEST payment ran end to end, Supabase Storage tested.
Only Milestone 1 is committed in git; everything else is uncommitted until the owner says commit.
Next, in order:
1. Owner: turn off "Confirm email" in Supabase (built-in mailer only emails team members),
   re-sign-up, run `make-admin`, try /host and /admin logged in; optionally add Razorpay webhook.
2. Deploy: private GitHub repo, DB to Supabase Postgres (session pooler URL), backend on an
   always-on host (Render/Railway/VPS), web on Vercel, HOUR_SECONDS=3600, update URLs.
3. Real RTX 3060 host via docs/gpu-host-setup.md; retire fake hosts host-1/host-2.
4. Before live money: domain + SMTP (Resend/Brevo), Terms/Privacy/Refund/Contact pages,
   Razorpay KYC + live keys, GST advice, acceptable-use rule.
Optional later: host pairing code + one-line installer, Ollama/ComfyUI templates, email notifications.

## Still needs the owner
Supabase project keys, Razorpay test keys + webhook, backend hosting, Vercel deploy,
setting up the 3060 host (docs/going-live.md, docs/gpu-host-setup.md).
