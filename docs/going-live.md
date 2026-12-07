# Going live: Supabase, Razorpay test mode, file saving, deploying

Locally everything runs with **fake** payments and **test** login tokens. This guide connects
the real services, one at a time. After each part, run the check at the end of it.

---

## Part A — Supabase (login, database, file storage)

1. Create a free project at https://supabase.com. Region: **Mumbai (ap-south-1)**. Save the DB password.
2. Collect these values:

   | Where in Supabase | Copy into |
   |---|---|
   | Project Settings → API → Project URL | `SUPABASE_URL` (backend/.env) and `NEXT_PUBLIC_SUPABASE_URL` (web/.env.local) |
   | API Keys → `anon` / publishable key | `NEXT_PUBLIC_SUPABASE_ANON_KEY` (web/.env.local) |
   | API Keys → `service_role` / secret key | `SUPABASE_SERVICE_KEY` (backend/.env) — **never** in web/ |
   | JWT Keys: legacy JWT secret (only if your project uses it) | `SUPABASE_JWT_SECRET` (backend/.env); leave empty if the project uses the new signing keys |
   | Connect → **Session pooler** connection string | `DATABASE_URL` (backend/.env) |

3. Authentication → Sign In / Providers → Email: for testing, turn **Confirm email** off.
   Authentication → URL Configuration → Site URL: `http://localhost:3000`.
4. Restart the backend; it creates the tables on Supabase and the private `workspaces` bucket:
   ```bash
   docker compose up -d --force-recreate backend
   docker compose logs backend | tail      # "database is up to date", "storage=on"
   docker compose exec backend python -m app.cli create-host --name host-1 --price 15 --upi you@upi
   ```
   (The new database is empty, so register your hosts again and update `agent/.env.host*`.)
5. **Free plan limit:** Supabase Storage allows max 50 MB per file on the free plan. Set
   `SNAPSHOT_MAX_MB=45` in the agent `.env` files (bigger workspaces are skipped, with a log line).

**Check:** sign up on http://localhost:3000/login, book a GPU (fake payment), wait > 1 minute
(`SNAPSHOT_MINUTES=1` in dev), and look for `saved workspace` in `docker compose logs agent1`.
After the booking ends, **Download my files** should give you a `.tar.gz`.

> `scripts/e2e.py` makes test tokens with `SUPABASE_JWT_SECRET`. With a new-signing-key project
> it can't do that; run the e2e tests with the local dev settings instead.

---

## Part B — Razorpay TEST mode (real checkout, no real money)

1. Sign up at https://dashboard.razorpay.com and switch the toggle to **Test Mode**.
2. Account & Settings → API Keys → **Generate Test Key**. In backend/.env:
   ```
   PAYMENTS_MODE=razorpay
   RAZORPAY_KEY_ID=rzp_test_...
   RAZORPAY_KEY_SECRET=...
   ```
   `docker compose up -d --force-recreate backend`
3. Pay in the checkout with UPI ID **`success@razorpay`** (works) or **`failure@razorpay`** (fails).
4. **Webhook** (backup confirmation if the renter closes the tab right after paying). Razorpay must
   reach your backend over the internet; for local testing open a quick tunnel to it:
   ```bash
   docker run --rm --network gpurent_default cloudflare/cloudflared:latest tunnel --no-autoupdate --url http://backend:8000
   ```
   Dashboard → Account & Settings → Webhooks → Add:
   URL `https://<the-tunnel-address>/webhooks/razorpay`, a secret you make up, events
   **payment.captured** and **order.paid**. Put the same secret in `RAZORPAY_WEBHOOK_SECRET`
   and recreate the backend. (Quick tunnel addresses change each run; update the webhook URL.)

**Check:** book and pay with `success@razorpay` → notebook starts. Then book again and stop the
agent (`docker compose stop agent1`) while it runs → after ~2 minutes the booking shows a refund,
and Razorpay Dashboard → Transactions → Refunds lists it.

---

## Part C — Deploy

**Backend** needs to run all the time (it has the scheduler) and needs HTTPS. Any service that
runs a Dockerfile works, e.g. Render or Railway (point them at `backend/`, add every
`backend/.env` variable in their settings), or a small VPS with `docker compose`.
Set `HOUR_SECONDS=3600`, and `CORS_ORIGINS=https://<your-site>.vercel.app`.

**Website** on Vercel: New Project → import your GitHub repo → **Root Directory: `web`** →
add the three `NEXT_PUBLIC_*` variables (API URL = your backend's https address) → Deploy.
Then in Supabase → Authentication → URL Configuration, set Site URL to the Vercel address.

**Hosts:** set `BACKEND_URL=https://<your-backend>` in each agent's `.env`
(the RTX 3060: docs/gpu-host-setup.md).

Update the Razorpay webhook URL to `https://<your-backend>/webhooks/razorpay`.

---

## Before taking real money (later)
- Razorpay **live mode** needs KYC and a website with Terms, Privacy, Refund policy and Contact
  pages. Then swap the `rzp_test_` keys for live keys.
- Ask someone who knows Indian tax rules about GST on the platform fee.
- Write an acceptable-use rule (no crypto mining, no attacks) and watch GPU usage.
