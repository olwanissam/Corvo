-- Companion: the To consider board, the ideas of their own that the user keeps.
-- Paste into the Supabase SQL editor and run once.
-- Until it is run, the ideas are kept in a file on the computer running the app.

create table public.companion_thoughts (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id         text not null,
  title      text not null,
  stage      text not null default 'seed' check (stage in ('seed', 'exploring', 'shaped', 'project', 'dropped')),
  -- What it is, why it matters, open questions, decisions, loose thoughts, the plan and its phases, and related ideas.
  page       jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  touched_at timestamptz not null default now(),
  raised_on  date,
  primary key (user_id, id)
);

alter table public.companion_thoughts enable row level security;
create policy companion_thoughts_select_own on public.companion_thoughts for select to authenticated using (user_id = auth.uid());
create policy companion_thoughts_insert_own on public.companion_thoughts for insert to authenticated with check (user_id = auth.uid());
create policy companion_thoughts_update_own on public.companion_thoughts for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy companion_thoughts_delete_own on public.companion_thoughts for delete to authenticated using (user_id = auth.uid());
