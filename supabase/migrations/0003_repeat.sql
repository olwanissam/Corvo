-- Companion: tasks and reminders that repeat daily or weekly.
-- Paste into the Supabase SQL editor and run once.

alter table public.companion_items
  add column repeat text check (repeat in ('daily', 'weekly')),
  add column weekday smallint check (weekday between 0 and 6);
