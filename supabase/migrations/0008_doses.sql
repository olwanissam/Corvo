-- Companion: a medication taken more than once a day.
-- Paste into the Supabase SQL editor and run once.
-- One entry holds its doses: a list of { "time": "HH:MM", "doneOn": "YYYY-MM-DD" },
-- each ticked off by itself. Null for everything else.
-- Until this is run, a medication with several doses is kept on the computer
-- running the app, and changes to the lists wait there to be sent.

alter table public.companion_items
  add column doses jsonb;
