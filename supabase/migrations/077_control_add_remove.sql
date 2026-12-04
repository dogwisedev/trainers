-- Control: add a person by hand (someone who isn't a HubSpot user), and take a person off the list.
-- Run once in Supabase → SQL editor (after 076). Safe to run again.
alter table staff_access add column if not exists added_by text;            -- added (or kept) by hand in Control: who did it
alter table staff_access add column if not exists removed_at timestamptz;   -- taken off Control: hidden until they're added again
alter table staff_access add column if not exists removed_by text;
notify pgrst, 'reload schema';
