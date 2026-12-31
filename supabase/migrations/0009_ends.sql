-- Companion: something that stops by itself.
-- Paste into the Supabase SQL editor and run once.
-- An entry can hold its end: { "on": "YYYY-MM-DD", "after": 20, "done": 7 },
-- a last day, a number of times in all with how many are done, or both.
-- Null for everything that goes on until it is removed.
-- Until this is run, an item with an end is kept on the computer running the
-- app, and changes to the lists wait there to be sent.

alter table public.companion_items
  add column ends jsonb;
