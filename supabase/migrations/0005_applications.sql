-- Companion: job applications, and longer texts kept whole (the résumé).
-- Paste into the Supabase SQL editor and run once.

create table public.companion_applications (
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id           text not null,
  company      text not null,
  role         text not null,
  url          text,
  posting      text not null default '',
  resume       text not null default '',
  note         text not null default '',
  status       text not null default 'drafted',
  applied_on   date,
  follow_up_on date,
  reminder_id  text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.companion_applications enable row level security;
create policy companion_applications_select_own on public.companion_applications for select to authenticated using (user_id = auth.uid());
create policy companion_applications_insert_own on public.companion_applications for insert to authenticated with check (user_id = auth.uid());
create policy companion_applications_update_own on public.companion_applications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy companion_applications_delete_own on public.companion_applications for delete to authenticated using (user_id = auth.uid());

create table public.companion_documents (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id         text not null,
  name       text not null default '',
  text       text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.companion_documents enable row level security;
create policy companion_documents_select_own on public.companion_documents for select to authenticated using (user_id = auth.uid());
create policy companion_documents_insert_own on public.companion_documents for insert to authenticated with check (user_id = auth.uid());
create policy companion_documents_update_own on public.companion_documents for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy companion_documents_delete_own on public.companion_documents for delete to authenticated using (user_id = auth.uid());
