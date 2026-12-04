-- Chat opens, for Pulse → App use: who opens their chats, when, and whether a notification brought them in.
-- Run once in Supabase → SQL editor (after 075). Safe to run again.

-- One line each time someone opens a chat screen (the app writes it; nobody can read it back but the server).
create table if not exists chat_opens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  chat_id uuid not null references chats on delete cascade,
  at timestamptz not null default now(),
  via text check (via in ('push', 'self')),      -- push = they tapped a notification; self = they opened it themselves
  installed boolean                              -- opened from the app on their home screen
);
create index if not exists chat_opens_at on chat_opens (at);
create index if not exists chat_opens_user on chat_opens (user_id, at desc);
alter table chat_opens enable row level security;
drop policy if exists chat_opens_own on chat_opens;
create policy chat_opens_own on chat_opens for insert with check (user_id = auth.uid() and chat_access(chat_id) is not null);

-- Pulse reads one row per person per day (US Eastern), added up from what the app already keeps:
--   opens = chat screens opened (this table), reads = their "read up to" mark, posts = messages they sent, acts = things they did (the activity log).
-- So the days before this migration are filled in from messages, read marks and the activity log.
create or replace function public.pulse_use(p_from timestamptz)
returns table (user_id uuid, day date, opens int, pushes int, selfs int, reads int, posts int, acts int, installed boolean, last_chat timestamptz, last_any timestamptz, hours int[])
language sql stable security definer set search_path = public as $$
  select x.user_id, x.day,
    count(*) filter (where x.src = 'o')::int, count(*) filter (where x.src = 'o' and x.via = 'push')::int, count(*) filter (where x.src = 'o' and x.via = 'self')::int,
    count(*) filter (where x.src = 'r')::int, count(*) filter (where x.src = 'm')::int, count(*) filter (where x.src = 'a')::int,
    bool_or(x.installed), max(x.at) filter (where x.src <> 'a'), max(x.at),
    coalesce(array_agg(distinct x.hr order by x.hr) filter (where x.src <> 'a'), '{}')
  from (
    select o.user_id, (o.at at time zone 'America/New_York')::date as day, extract(hour from o.at at time zone 'America/New_York')::int as hr, o.at, 'o'::text as src, o.via, o.installed
      from chat_opens o where o.at >= p_from
    union all
    select r.user_id, (r.last_read_at at time zone 'America/New_York')::date, extract(hour from r.last_read_at at time zone 'America/New_York')::int, r.last_read_at, 'r', null, null
      from chat_reads r where r.last_read_at >= p_from
    union all
    select m.sender_id, (m.created_at at time zone 'America/New_York')::date, extract(hour from m.created_at at time zone 'America/New_York')::int, m.created_at, 'm', null, null
      from chat_messages m where m.created_at >= p_from and m.sender_id is not null and m.sender_role in ('trainer', 'client', 'admin') and m.kind in ('text', 'media')
    union all
    select a.user_id, (a.at at time zone 'America/New_York')::date, extract(hour from a.at at time zone 'America/New_York')::int, a.at, 'a', null, null
      from audit_log a where a.at >= p_from and a.user_id is not null
  ) x
  group by x.user_id, x.day
  order by x.day, x.user_id
$$;
revoke all on function public.pulse_use(timestamptz) from public, anon, authenticated;
grant execute on function public.pulse_use(timestamptz) to service_role;

notify pgrst, 'reload schema';
