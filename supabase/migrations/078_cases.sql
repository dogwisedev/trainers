-- 078: Cases. A copy of each HubSpot ticket (Support Pipeline), kept in step both ways: what the team changes in the app
-- is written to the HubSpot ticket at once, and what they change in HubSpot is read back on the next HubSpot check (and
-- when a case is opened in the app). HubSpot stays the record; this table is what To do, the dog page, the Tower and Pulse
-- read, so none of them has to call HubSpot to draw a page.
-- Server only. Run once (after 077).
create table if not exists cases (
  ticket_id text primary key,                  -- the HubSpot ticket id
  deal_id text, booking_id uuid references bookings(id) on delete set null,
  subject text not null default '',
  tag text,                                    -- from the subject's [..]: Sean, FU, Refund…
  for_sean boolean not null default false,     -- the subject starts with [Sean]
  sean_since timestamptz,                      -- when it became Sean's
  stage text,                                  -- HubSpot "Current Stage" (New, Investigating, Waiting for client reply…)
  stage_since timestamptz,
  priority text, reason text, resolution text, source text,
  trainer text, trainer_id uuid references trainers(id) on delete set null,
  client text, dog text,
  owner_id text,
  content text,                                -- the ticket's description: the running log
  next_step text,                              -- the last "Next step: …" in it (so To do needn't read the whole log)
  open boolean not null default true,
  created_at timestamptz, modified_at timestamptz, closed_at timestamptz,
  opened_by text,                              -- set when the case was opened from the app
  synced_at timestamptz not null default now()
);
create index if not exists cases_open on cases (open, for_sean);
create index if not exists cases_deal on cases (deal_id);
create index if not exists cases_booking on cases (booking_id);
create index if not exists cases_trainer on cases (trainer_id, created_at desc);
alter table cases enable row level security;
notify pgrst, 'reload schema';
