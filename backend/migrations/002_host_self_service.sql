-- "Rent out your GPU": hosts sign up themselves, an admin approves them.

-- New hosts are hidden from renters until an admin approves them.
alter table hosts add column approved boolean not null default false;
-- Host's own pause switch: no NEW bookings while false (running ones continue).
alter table hosts add column accepting boolean not null default true;
-- Price for GPUs the agent discovers on this machine (the host can change it later).
alter table hosts add column default_price_paise int;

-- Hosts that existed before this change were added by the admin, so they are approved.
update hosts set approved = true;

create index hosts_owner on hosts (owner_id);
