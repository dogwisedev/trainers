-- 075: Control (owners only): which pages each member of staff can open, and locking a login. Run once (after 074).
-- Safe to run again. Until it is run, the app behaves exactly as before (every admin sees every office page).
--
--  staff_access   one row per member of staff, by sign-in email. `pages` = the pages they may open (keys in lib/access.ts).
--                 in_hubspot       an active HubSpot user at the last look (the app looks every 30 minutes)
--                 seen_in_hubspot  has ever been one. Someone who WAS a HubSpot user and no longer is loses access by
--                                  itself; a login HubSpot has never known (a shared login, say) is only flagged.
--  login_locks    a locked login (anyone: staff, trainer or client). until = when it opens again; empty = until unlocked.
--                 auto = locked by the app because they left HubSpot (it opens again by itself if they come back).
create table if not exists staff_access (
  email text primary key,
  user_id uuid,
  name text,
  pages text[] not null default '{}',
  in_hubspot boolean not null default false,
  seen_in_hubspot boolean not null default false,
  hubspot_checked_at timestamptz,
  updated_by text,
  updated_at timestamptz not null default now()
);
create table if not exists login_locks (
  user_id uuid primary key,
  email text,
  until timestamptz,
  reason text,
  auto boolean not null default false,
  locked_by text,
  locked_at timestamptz not null default now()
);
alter table staff_access enable row level security;   -- server only
alter table login_locks enable row level security;    -- server only

-- Day one: everyone who is staff today keeps exactly what they have now. Admins: every office page they could already
-- open (Pulse and the Activity log stay as they were: by the PULSE_EMAILS / LOG_VIEWERS lists, or ticked in Control).
-- Sales people: My sales.
insert into staff_access (email, user_id, name, pages, updated_by)
select lower(u.email), p.id, nullif(p.display_name, ''),
  case when p.role = 'admin' then array['todo', 'dogs', 'chats', 'sales', 'trainers', 'payslips', 'tower', 'settings'] else array['my_sales'] end, 'Migration 075'
from profiles p join auth.users u on u.id = p.id
where p.role in ('admin', 'sales') and coalesce(u.email, '') <> ''
on conflict (email) do nothing;

-- A locked login is locked in the database too, not only in the app: the two checks every table's rules are built on
-- ("is this an admin?", "which trainer is this?") now say no while a lock is in force. Otherwise they are as they were.
create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin')
    and not exists (select 1 from login_locks where user_id = auth.uid() and (until is null or until > now()))
$$;
create or replace function my_trainer_id() returns uuid
language sql stable security definer set search_path = public as $$
  select trainer_id from profiles where id = auth.uid() and role = 'trainer'
    and not exists (select 1 from login_locks where user_id = auth.uid() and (until is null or until > now()))
$$;

-- Locking a login also ends the sessions that are already open (otherwise they'd last until their token ran out)
create or replace function end_sessions(p_user uuid) returns void language sql security definer set search_path = '' as $$
  delete from auth.sessions where user_id = p_user;
$$;
revoke all on function end_sessions(uuid) from public, anon, authenticated;
grant execute on function end_sessions(uuid) to service_role;
notify pgrst, 'reload schema';
