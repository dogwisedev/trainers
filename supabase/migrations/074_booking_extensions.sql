-- 074: Extensions with their money. Run once (after 073). Safe to run again.
-- One row per extension of a stay: the extra days, what the client pays for them, and how that was (or will be) paid.
-- Shown under Payment on the dog's page; made by the Extend pop-up, or picked up from HubSpot when the end date or
-- "Extension cost" is changed there (those wait on To do until someone says how they're paid).
--  price        what the client pays for these days. Empty = not set yet.
--  charge       'link' = a Stripe link made by the app, 'paid' = paid some other way, 'free' = no charge. Empty = not decided.
--  pro_bono     the trainer isn't paid for these days (bookings.unpaid_days holds the number the payslip uses)
--  paid_amount  what has come in for it, and paid_on the day
--  source       'app' = made in the Extend pop-up, 'hubspot' = found on the deal
create table if not exists booking_extensions (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references bookings on delete cascade,
  deal_id text,
  from_date date not null,
  to_date date not null,
  days integer not null check (days between 1 and 60),
  price numeric(10,2) check (price is null or price >= 0),
  charge text check (charge is null or charge in ('link', 'paid', 'free')),
  pro_bono boolean not null default false,
  paid_amount numeric(10,2) not null default 0,
  paid_on date,
  link_url text,
  link_id text,
  link_sent_at timestamptz,
  link_sent_to text,
  source text not null default 'app' check (source in ('app', 'hubspot')),
  created_by text,
  created_at timestamptz not null default now(),
  settled_by text,
  settled_at timestamptz
);
-- One line per booking per span of days (stops two syncs, or the sync and the pop-up, making the same one twice)
create unique index if not exists booking_extensions_one_per_span on booking_extensions (booking_id, from_date, to_date);
create index if not exists booking_extensions_deal on booking_extensions (deal_id);
alter table booking_extensions enable row level security;   -- server only
notify pgrst, 'reload schema';
