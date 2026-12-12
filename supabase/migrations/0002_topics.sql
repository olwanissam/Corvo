-- Companion: things looked up on the web and saved to read into later.
-- Paste into the Supabase SQL editor and run once.

create table public.companion_topics (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id         text not null,
  title      text not null,
  note       text not null default '',
  results    jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  done_on    date,
  primary key (user_id, id)
);

alter table public.companion_topics enable row level security;
create policy companion_topics_select_own on public.companion_topics for select to authenticated using (user_id = auth.uid());
create policy companion_topics_insert_own on public.companion_topics for insert to authenticated with check (user_id = auth.uid());
create policy companion_topics_update_own on public.companion_topics for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy companion_topics_delete_own on public.companion_topics for delete to authenticated using (user_id = auth.uid());
