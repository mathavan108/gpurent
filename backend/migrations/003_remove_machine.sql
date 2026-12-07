-- Hosts can remove a machine. We keep the row (old bookings and payouts point to it) and
-- just mark it removed: hidden everywhere, agent key no longer works.
alter table hosts add column if not exists removed_at timestamptz;
