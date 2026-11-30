-- 073: Trainer streaks and badges (lib/badges.ts, lib/badgeData.ts). Run once (after 072). Safe to run again.
-- Nothing is counted from before the day this is run (app_state badges_from): no backlog. The one exception is time with
-- Dogwise, from trainers.started_on, which an admin sets on the trainer's page.
alter table trainers add column if not exists started_on date;                              -- when they started training with Dogwise
alter table trainers add column if not exists badges_hidden boolean not null default false; -- the trainer folded streaks and badges away
alter table trainers add column if not exists badge_news_off boolean not null default false; -- no "new badge" card on Today

-- One row per chat (a client's dog or dogs) per day in care, written by the 10-minute job for today and yesterday.
create table if not exists trainer_dog_days (
  trainer_id uuid not null references trainers on delete cascade,
  chat_id uuid not null,
  day date not null,                                   -- US Eastern day
  dogs text, dog_count int not null default 1,
  updates int not null default 0,                      -- the trainer's messages in the dog's chat that day (a message counts)
  photo boolean not null default false, video boolean not null default false,
  text_len int not null default 0,                     -- the longest message's length (a save needs a photo or video and a few words)
  first_at timestamptz,                                -- the first update of the day
  fast_replies int not null default 0,                 -- client answered inside an hour
  instant_replies int not null default 0,              -- ... inside a minute
  signals int not null default 0,                      -- a client who wrote twice in a row, answered inside 30 minutes
  late_night boolean not null default false,           -- an update between midnight and 5 am Eastern
  updated_at timestamptz not null default now(),
  primary key (trainer_id, chat_id, day)
);
create index if not exists trainer_dog_days_day on trainer_dog_days (trainer_id, day);
alter table trainer_dog_days enable row level security;   -- server only

-- A level of a badge a trainer has earned. Never deleted: a badge earned stays earned.
create table if not exists trainer_badges (
  trainer_id uuid not null references trainers on delete cascade,
  badge text not null, level int not null check (level between 1 and 4),
  earned_at timestamptz not null default now(), seen_at timestamptz,
  primary key (trainer_id, badge, level)
);
alter table trainer_badges enable row level security;     -- server only

insert into app_state (key, value) values ('badges_from', to_char(now() at time zone 'America/New_York', 'YYYY-MM-DD')) on conflict (key) do nothing;
notify pgrst, 'reload schema';
