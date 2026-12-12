-- Companion: what the assistant remembers about the user for good.
-- Paste into the Supabase SQL editor and run once.

create table public.companion_memories (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id         text not null,
  kind       text not null default 'about',
  text       text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.companion_memories enable row level security;
create policy companion_memories_select_own on public.companion_memories for select to authenticated using (user_id = auth.uid());
create policy companion_memories_insert_own on public.companion_memories for insert to authenticated with check (user_id = auth.uid());
create policy companion_memories_update_own on public.companion_memories for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy companion_memories_delete_own on public.companion_memories for delete to authenticated using (user_id = auth.uid());
