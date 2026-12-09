# RentRig — GPU rental marketplace, Phase 1

Students rent a GPU by the hour, pay with UPI (Razorpay), and get a private Jupyter notebook
in the browser. Hosts get 65 %, the platform keeps 35 %.

```
 Browser (Next.js)  â”€â”€HTTPSâ”€â”€â–¶  Backend (FastAPI)  â”€â”€â–¶  Postgres (Supabase)
   â”‚  login: Supabase Auth          â–²   â”‚  scheduler: expiry, offline hosts,
   â”‚  pay:   Razorpay Checkout      â”‚   â”‚  failover, refunds (every 10 s)
   â”‚                                â”‚   â””â”€â”€â–¶ Razorpay API (orders, refunds)
   â”‚                  heartbeat / jobs / status (host secret key)
   â”‚                                â”‚
   â”‚                        Host agent (Python) â”€â”€â–¶ Docker: Jupyter + cloudflared
   â””â”€â”€â”€â”€ notebook link â”€â”€â–¶ https://xxxx.trycloudflare.com â”€â”€â”€â”€â”€â”€â”˜
```

| Folder | What |
|---|---|
| `agent/` | Host agent: heartbeat, jobs, start/stop containers, tunnel, auto-save |
| `backend/` | FastAPI API, database schema, payments, refunds, scheduler, admin CLI |
| `web/` | Website (Next.js, TypeScript, Tailwind) |
| `templates/` | Notebook images: `jupyter-cpu` (dev) and `jupyter-cuda` (RTX 3060) |
| `scripts/` | Milestone 1 demo, failover test, firewall script |
| `docs/` | **LEARNING-GUIDE.md** (start here), going-live.md, gpu-host-setup.md |

---

## 1. One-time setup (Windows laptop)

**WSL2 + Ubuntu** â€” PowerShell as Administrator: `wsl --install -d Ubuntu`, restart, create a user.

**Docker Desktop** â€” install it, then Settings â†’ Resources â†’ WSL integration â†’ turn on Ubuntu.
Check in Ubuntu: `docker run --rm hello-world`.

**Node.js** â€” install the LTS version from https://nodejs.org on Windows (the website runs there).

**Python** â€” nothing to install: the backend and agents run inside Docker. (Optional, for
running Python directly in Ubuntu: `sudo apt install -y python3-venv python3-pip`.)

---

## 2. Run everything locally

In **Ubuntu** (WSL):
```bash
cd /mnt/c/folder1
cp backend/.env.example backend/.env        # first time only; keep PAYMENTS_MODE=fake
docker build -t gpurent/jupyter-cpu:dev templates/jupyter-cpu
docker compose up -d --build db backend     # database + API (http://localhost:8000/docs)

# first time only: register two fake hosts and copy each printed key
docker compose exec backend python -m app.cli create-host --name host-1 --price 15 --upi host1@upi
docker compose exec backend python -m app.cli create-host --name host-2 --price 15 --upi host2@upi
cp agent/.env.example agent/.env.host1      # set HOST_SECRET_KEY + AGENT_NAME=host-1
cp agent/.env.example agent/.env.host2      # set HOST_SECRET_KEY + AGENT_NAME=host-2

docker compose up -d agent1                 # one host
docker compose --profile failover up -d     # ...or both hosts
docker compose logs -f backend agent1       # watch (Ctrl+C to stop watching)
```
In **PowerShell** (website):
```powershell
cd C:\folder1\web
copy .env.example .env.local                # add your Supabase URL + anon key
npm install
npm run dev                                 # http://localhost:3000
```
Stop everything: `docker compose --profile failover down` (data is kept; add `-v` to wipe it).

Tip: with `HOUR_SECONDS=120` in `backend/.env`, one booked hour lasts 2 minutes, so you can
watch warnings, extensions and auto-stop quickly. Set it to `3600` for real hours.

---

## 3. Renters, hosts and admins

| Who | Page | What they do |
|---|---|---|
| Renter | http://localhost:3000 | pick a GPU, pay, use the notebook |
| Host | http://localhost:3000/host ("Rent out your GPU") | add a machine, copy the agent key, set price, pause, see earnings |
| Admin (you) | http://localhost:3000/admin | approve new hosts, disable bad ones, record weekly UPI payouts |

Make your account an admin (log in on the website once first):
```bash
docker compose exec backend python -m app.cli make-admin --email you@example.com
```

---

## 4. Tests

| What | Command (Ubuntu, in /mnt/c/folder1) |
|---|---|
| All backend tests (money, signatures, host signup/approval/pause/prices) | `docker compose exec backend pytest -q` |
| Supabase Storage works | `docker compose exec backend python -m scripts.storage_check` |
| Razorpay keys work | `docker compose exec backend python -m scripts.razorpay_check` |
| Full renter flow (book, pay, run, double booking blocked, extend, auto-end) | `docker compose exec backend python -m scripts.e2e full` |
| Two-host failover + automatic refund | `bash scripts/failover-test.sh` |
| Save / restore /workspace | `docker compose exec -T agent1 python - < agent/dev/snapshot_check.py` |
| Test login token for curl | `docker compose exec backend python -m scripts.e2e token` |
| Admin: hosts, payouts | `docker compose exec backend python -m app.cli list` / `payouts` / `record-payout` |

---

## 5. Milestone 1 demo (single notebook, no backend)
```bash
bash scripts/start-notebook.sh      # prints a public link with a token, open it on your phone
bash scripts/stop-notebook.sh
```

---

## 6. Going live
- Real logins, Razorpay test payments, file saving, Vercel: **docs/going-live.md**
- RTX 3060 host setup: **docs/gpu-host-setup.md**

## Secrets
Real keys only in `.env` / `.env.local` / `.env.host*` files â€” all git-ignored. Only the
`.env.example` files (placeholders) are committed.
