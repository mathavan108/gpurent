-- The full name of the person who adds a machine. Only admins see it (to know who
-- they are paying); renters never do.
alter table hosts add column if not exists owner_name text;
