-- First database schema. Run with:  python -m app.migrate
-- Money is always stored in PAISE as whole numbers (₹15 = 1500) to avoid rounding errors.

-- Users who log in through Supabase Auth. id = the Supabase Auth user id.
create table users (
  id          uuid primary key,
  email       text not null,
  is_admin    boolean not null default false,
  created_at  timestamptz not null default now()
);

-- A machine that runs the agent. The agent proves who it is with a secret key;
-- we only store its SHA-256 hash, like a password.
create table hosts (
  id               uuid primary key default gen_random_uuid(),
  owner_id         uuid references users(id),
  name             text not null unique,
  secret_key_hash  text not null unique,
  upi_id           text,                                  -- where weekly payouts go
  mode             text,                                  -- 'fake' or 'gpu', reported by the agent
  status           text not null default 'offline'
                   check (status in ('online', 'offline', 'disabled')),
  last_seen        timestamptz,
  created_at       timestamptz not null default now()
);

-- One GPU on a host. Price is set by us when the host is added.
create table gpus (
  id                    uuid primary key default gen_random_uuid(),
  host_id               uuid not null references hosts(id),
  gpu_index             int not null default 0,          -- 0 = first GPU on that machine
  model                 text not null,
  vram_gb               int not null,
  price_per_hour_paise  int not null check (price_per_hour_paise > 0),
  enabled               boolean not null default true,
  created_at            timestamptz not null default now(),
  unique (host_id, gpu_index)
);

-- Weekly manual UPI payouts to hosts.
create table payouts (
  id             uuid primary key default gen_random_uuid(),
  host_id        uuid not null references hosts(id),
  amount_paise   int not null check (amount_paise > 0),
  period_start   date not null,
  period_end     date not null,
  upi_reference  text not null,                           -- UTR / transaction id from your UPI app
  created_at     timestamptz not null default now()
);

-- One rental.
--   pending_payment -> paid -> starting -> running -> ended
--   any of paid/starting/running -> failed (refund due) -> refunded
--   pending_payment -> expired (never paid in time)
create table bookings (
  id                    uuid primary key default gen_random_uuid(),
  renter_id             uuid not null references users(id),
  gpu_id                uuid not null references gpus(id),
  hours                 int not null check (hours in (1, 2, 4)),
  extra_hours           int not null default 0,           -- bought with "Extend 1 hour"
  price_per_hour_paise  int not null,                     -- price when booked
  amount_paise          int not null,                     -- first payment = price x hours
  total_paid_paise      int not null default 0,           -- all payments received
  refund_due_paise      int not null default 0,           -- what we owe back after a failure
  refunded_paise        int not null default 0,           -- what we actually refunded
  host_share_percent    int not null,                     -- 65, saved so later changes don't rewrite history
  host_share_paise      int,                              -- filled when the booking is settled
  platform_fee_paise    int,
  status                text not null default 'pending_payment'
                        check (status in ('pending_payment', 'paid', 'starting', 'running',
                                          'ended', 'failed', 'refunded', 'expired')),
  status_since          timestamptz not null default now(),
  failure_reason        text,
  session_token         text not null,                    -- Jupyter token, unique per booking
  notebook_url          text,
  refund_id             text,                             -- latest Razorpay refund id
  start_time            timestamptz,                      -- notebook became ready (clock starts)
  end_time              timestamptz,
  settled_at            timestamptz,                      -- host share calculated
  payout_id             uuid references payouts(id),      -- set when the host was paid for it
  created_at            timestamptz not null default now()
);

-- NO DOUBLE BOOKING: the database itself refuses a second active booking for the same GPU,
-- even if two people pay at the very same moment.
create unique index one_active_booking_per_gpu on bookings (gpu_id)
  where status in ('pending_payment', 'paid', 'starting', 'running');

create index bookings_renter on bookings (renter_id, created_at desc);

-- Every Razorpay order: the first payment of a booking and each 1-hour extension.
create table payments (
  id                   uuid primary key default gen_random_uuid(),
  booking_id           uuid not null references bookings(id),
  kind                 text not null check (kind in ('booking', 'extension')),
  hours                int not null,
  amount_paise         int not null,
  razorpay_order_id    text not null unique,
  razorpay_payment_id  text unique,
  status               text not null default 'created' check (status in ('created', 'paid')),
  refunded_paise       int not null default 0,
  created_at           timestamptz not null default now(),
  paid_at              timestamptz
);

-- Every refund we sent through Razorpay.
create table refunds (
  id                  uuid primary key default gen_random_uuid(),
  booking_id          uuid not null references bookings(id),
  payment_id          uuid not null references payments(id),
  amount_paise        int not null check (amount_paise > 0),
  razorpay_refund_id  text not null,
  reason              text,
  created_at          timestamptz not null default now()
);

-- Row Level Security ON with no policies: the public Supabase API (anon key) can't read
-- these tables at all. Only our backend, connecting as the database owner, can.
alter table users    enable row level security;
alter table hosts    enable row level security;
alter table gpus     enable row level security;
alter table payouts  enable row level security;
alter table bookings enable row level security;
alter table payments enable row level security;
alter table refunds  enable row level security;
