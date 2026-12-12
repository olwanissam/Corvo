-- Companion: the assistant's own tables, in the same Supabase project as the
-- expense tracker. Paste into the Supabase SQL editor and run once.
-- Every row is owned per user (user_id default auth.uid()) and protected by RLS.

-- Medications, tasks and reminders the assistant keeps track of.
create table public.companion_items (
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id           text not null,
  kind         text not null check (kind in ('medication', 'task', 'reminder')),
  text         text not null,
  time         text check (time ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  date         date,
  important    boolean,
  done_on      date,
  announced_on date,
  created_at   timestamptz not null default now(),
  primary key (user_id, id)
);

-- Everything said to the assistant and everything it answered, on any channel.
create table public.companion_exchanges (
  id       uuid primary key default gen_random_uuid(),
  user_id  uuid not null default auth.uid() references auth.users (id) on delete cascade,
  at       timestamptz not null,
  channel  text not null,
  voice    boolean not null default false,
  heard    text not null,
  said     text not null default '',
  did      jsonb not null default '[]'::jsonb,
  problem  text
);
create index companion_exchanges_user_at_idx on public.companion_exchanges (user_id, at);

do $$
declare
  t text;
begin
  foreach t in array array['companion_items', 'companion_exchanges']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (user_id = auth.uid())',
                   t || '_select_own', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (user_id = auth.uid())',
                   t || '_insert_own', t);
    execute format('create policy %I on public.%I for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())',
                   t || '_update_own', t);
    execute format('create policy %I on public.%I for delete to authenticated using (user_id = auth.uid())',
                   t || '_delete_own', t);
  end loop;
end
$$;
