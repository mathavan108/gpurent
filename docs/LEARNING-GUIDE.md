# Learning guide — how the whole thing works

Read this with the code open. It follows **one booking** from click to refund, then explains
the ideas you'll meet. Suggested pace: one section per day, running the matching test.

---

## Part 1 — The three programs

| Program | Runs where | Job |
|---|---|---|
| **Website** (`web/`) | the renter's browser | show GPUs, log in, pay, show the link + countdown |
| **Backend** (`backend/`) | a server (Docker locally) | the "brain": database, money, rules, timers |
| **Agent** (`agent/`) | every GPU machine | does what the backend says: start/stop notebooks |

They only talk over HTTP with JSON. The website and agent **never** talk to each other, and the
agent **never** touches the database. That separation is what makes the system safe and simple.

---

## Part 2 — One booking, step by step

**1. The home page lists GPUs.**
`web/src/components/GpuList.tsx` calls `GET /gpus` every 10 s.
`backend/app/routes/public.py` → `list_gpus()` joins `gpus`, `hosts` and any *active* booking
to decide: available / reserved / booked (with `end_time` → "Booked until 14:05") / offline.

**2. The renter logs in.**
`web/src/components/LoginForm.tsx` uses Supabase Auth. Supabase returns a **JWT**: a signed
note saying "this is user X". Every API call sends it (`web/src/lib/api.ts`).
The backend checks the signature in `backend/app/auth.py` → `current_user()`.

**3. Book 2 hours.** `POST /bookings` → `backend/app/billing.py` → `create_booking()`:
- price × hours → `amount_paise` (`app/money.py`),
- inserts a booking with status `pending_payment`,
- the database index `one_active_booking_per_gpu` (in `migrations/001_init.sql`) **refuses** a
  second active booking on the same GPU, even if two people click at the same millisecond,
- creates a Razorpay **order** and a row in `payments`.

**4. Pay with UPI.** `web/src/lib/checkout.ts` opens Razorpay Checkout. On success Razorpay gives
the browser `payment_id`, `order_id` and a **signature**. The browser sends them to
`POST /payments/verify` (`app/routes/bookings.py`), which:
1. recomputes the HMAC signature with our secret (`app/payments.py`) — a fake can't match it,
2. asks Razorpay's API whether the payment really captured the right amount,
3. calls `billing.mark_paid()` → booking becomes `paid`.
The **webhook** (`app/routes/webhooks.py`) does the same from Razorpay's side. Whichever comes
first wins; `mark_paid` does nothing the second time (it's **idempotent**).

**5. The agent notices.** `agent/agent/main.py` → `tick()` runs every 5 s:
`GET /agent/jobs` returns bookings that *should* run on this host. `_reconcile()` compares that
with containers really running (found by Docker **labels**) and starts what's missing.

**6. Start the notebook.** `agent/agent/containers.py` → `start()`:
private Docker network → locked-down Jupyter container (non-root, no capabilities, limits,
random token) → cloudflared container → waits until Jupyter answers and the public tunnel works.

**7. The clock starts.** The agent reports `running` + link. `app/routes/agent.py` →
`report_status()` sets `start_time = now`, `end_time = now + hours`. Only now does time count.

**8. Countdown, warnings, extend.** `web/src/components/BookingDetail.tsx` polls the booking,
corrects for clock differences using `server_time`, and shows warnings at 10 and 5 minutes.
"Extend 1 hour" → `create_extension()` → a new Razorpay order → after payment `mark_paid()`
moves `end_time` forward by an hour.

**9. Time's up.** The agent sees `end_time` passed → `_finish()`: saves `/workspace` to storage
(signed upload URL from `/agent/bookings/{id}/snapshot-urls`), removes the containers, reports
`ended`. `billing.end_booking()` → `settle()` splits the money: **65 % host, 35 % platform**.
If the agent never reports (crashed), `app/scheduler.py` ends the booking itself.

**10. When things go wrong** — `app/scheduler.py` every 10 s:
- no heartbeat for 90 s → host `offline`,
- its bookings → `move_or_fail()`: moved to another free GPU (files restored from the last
  snapshot, lost minutes given back), or failed with the **unused time refunded**
  (`money.unused_refund()`),
- paid but never started within 5 min → failed, full refund,
- refunds are recorded as "due" and sent by `process_refunds()`, so if Razorpay is down,
  it simply retries next time.

**11. Paying hosts.** `python -m app.cli payouts` shows what each host is owed;
after you send the UPI money, `record-payout --ref <UTR>` records it.

---

## Part 3 — Ideas worth understanding

| Idea | Where | In one sentence |
|---|---|---|
| Docker image vs container | `templates/` | An image is a frozen recipe; a container is a running copy you can throw away. |
| Container hardening | `containers.py` | Non-root + no capabilities + limits = a renter can't harm the host or others. |
| Tunnel | cloudflared | Gives a container a public HTTPS address without opening router ports. |
| JWT | `auth.py` | A signed login note; we check the signature instead of storing sessions. |
| Hashing secrets | `auth.hash_secret` | We store only SHA-256 of host keys, like passwords. |
| HMAC signature | `payments.py` | Proves a message came from someone who knows the shared secret. |
| Idempotency | `mark_paid` | Doing the same thing twice has the same effect as once. |
| Transactions | `db.transaction()` | A group of DB changes that all happen or none happen. |
| Unique partial index | `001_init.sql` | Lets the database enforce "one active booking per GPU". |
| Row locks (`for update`) | `billing.py` | Stops two requests changing the same booking at once. |
| Reconciling | `agent/main.py` | Compare "wanted" vs "actual" and fix the difference; survives crashes. |
| Heartbeat | agent → backend | "I'm alive" every 30 s; silence = offline. |
| Paise integers | `money.py` | Never use floats for money (0.1 + 0.2 ≠ 0.3). |
| Signed URLs | `storage.py` | A link that allows one upload/download for a short time, no key needed. |
| Fake modes | `AGENT_MODE`, `PAYMENTS_MODE` | Swap a real dependency for a pretend one with the same interface to test offline. |

---

## Part 4 — Reading order

1. `backend/migrations/001_init.sql` — the data model is the heart of everything.
2. `backend/app/money.py` + `tests/test_money.py`
3. `backend/app/billing.py` — the life cycle
4. `backend/app/routes/*.py` — the API
5. `backend/app/scheduler.py`
6. `agent/agent/main.py`, then `containers.py`
7. `web/src/lib/api.ts`, `components/GpuList.tsx`, `components/BookingDetail.tsx`

Open http://localhost:8000/docs to try every API endpoint from the browser.

---

## Part 5 — Exercises (in rising difficulty)

1. Change the warning times to 15 and 5 minutes (`BookingDetail.tsx`).
2. Add 8 hours as a choice (`HOUR_CHOICES` in the web, the `check` in the SQL — needs a new
   migration file `002_...sql`, and `create_booking`).
3. Show the host's name on each GPU card (the API already returns `host_name`).
4. Add a "host earnings" page: an endpoint that sums `host_share_paise` for hosts the user owns.
5. Add an Ollama template image and let the renter choose a template when booking.
