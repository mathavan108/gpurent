# GPU Rental Marketplace (Phase 1) — project notes for Claude

Students in India rent a GPU by the hour and get a private Jupyter notebook in the browser.
The owner is a student: explain what each part does, give exact commands, prefer simple readable
code with short comments. Work milestone by milestone; after each one give test steps and STOP
until the user says "next".

## Product rules
- Renter picks a GPU, chooses 1, 2 or 4 hours, pays upfront with UPI via Razorpay (TEST mode only).
- No wallet. Price = price_per_hour × hours (e.g. 2 h × ₹15 = ₹30).
- The clock starts when the notebook is READY, not at payment.
- Countdown in the UI, warnings at 10 and 5 min left, "Extend 1 hour" button = another payment.
- At end time: save files, stop the container automatically.
- Host offline or launch fails after payment → automatic refund of unused time (Razorpay refund API).
- Revenue split: **host 65%, platform 35%**. Host payouts are manual weekly UPI — just record them.
- One GPU = one active booking at a time (no double booking).

## Repo layout
```
agent/      Python host agent: heartbeat (30s), poll jobs, start/stop Docker containers,
            open cloudflared tunnel, report link + status. Has a fake/CPU mode.
backend/    FastAPI + Supabase Postgres + Supabase Auth. Booking API + agent API
            (agents authenticate with a per-host secret key).
web/        Next.js (App Router, TypeScript, Tailwind), deployed to Vercel later.
templates/  Docker images renters get. jupyter-cpu now; jupyter-cuda in M7; Ollama/ComfyUI later.
scripts/    Helper shell scripts (run them inside WSL).
```

## Dev environment
- All development on a Windows laptop with WSL2 Ubuntu + Docker Desktop (no GPU).
  Repo lives at C:\folder1 = /mnt/c/folder1 in WSL. Run shell scripts from WSL.
- Production host later: RTX 3060 laptop (6 GB VRAM), Ubuntu + NVIDIA Container Toolkit.
- Fake mode: agent uses the CPU Jupyter image and reports fake GPU info "RTX 3060, 6GB".
  Must be able to run two agent instances on one machine to test failover.

## Data model (planned for M3)
- Money is stored as integer **paise** (₹15 = 1500). Never floats.
- users (Supabase Auth), hosts (owner, name, secret_key_hash, last_seen, status),
  gpus (host, model, vram_gb, price_per_hour_paise, status),
  bookings (renter, gpu, hours, amount_paise, host_share_paise, platform_fee_paise,
  status: pending_payment/paid/starting/running/ended/refunded/failed,
  start_time, end_time, notebook_url, session_token, razorpay_order_id,
  razorpay_payment_id, refund_id),
  booking_extensions (booking, hours, amount_paise, razorpay ids, status) — each extension is its own payment,
  payouts (host, amount_paise, period, upi_reference).
- Save host/platform split on each booking so changing the % later doesn't rewrite history.
- Enforce one active booking per GPU in the database (partial unique index), not just in code.

## Container security rules (every renter container)
- Never `--privileged`, no host folder mounts, run as non-root (uid 1000).
- `--cap-drop ALL`, `--security-opt no-new-privileges`.
- Limits: memory, CPU, pids; disk limit on the real Ubuntu host (`--storage-opt` doesn't work on Docker Desktop).
- Random Jupyter token per booking (passed via JUPYTER_TOKEN env var).
- Block outgoing TCP 25/465/587 (scripts/block-smtp.sh, DOCKER-USER iptables chain on the Ubuntu host).
- No ports published on the host; only the cloudflared container on the same private Docker network reaches Jupyter.
- Stop the container at end_time.

## Secrets
Keep in `.env` files (git-ignored). Commit only `.env.example` with placeholders.

## Milestones (in order)
1. Repo scaffold, CLAUDE.md, README; CPU Jupyter container with token exposed via cloudflared. ← done
2. Host agent v1 (fake mode): heartbeat, poll jobs, start/stop container, report link.
3. Backend + Supabase schema; booking API; agent API (per-host secret key).
4. Web: login, GPU list (Available / Booked until HH:MM), choose hours, booking page with link + countdown.
5. Razorpay test payments: order → checkout → signature + webhook verify → launch. Auto-stop, extend, auto refunds.
6. Reliability: auto-save /workspace every 5 min (R2 or Supabase Storage), host offline detection, refund unused time, 2-agent failover test.
7. GPU mode for RTX 3060: Ubuntu + NVIDIA Container Toolkit guide + CUDA template.
