-- Companion: the gallery. Photos the user posts, each with what they wrote
-- about it and the moment it was posted.
-- Paste into the Supabase SQL editor and run once.
-- Until it is run, the gallery is kept on the computer running the app:
-- the words in a file, the pictures beside it.

-- What is written about each photo, and when it was posted.
create table public.companion_photos (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id         text not null,
  caption    text not null default '',
  -- When it was posted: its date in the gallery.
  created_at timestamptz not null default now(),
  -- When the caption was last changed.
  edited_at  timestamptz not null default now(),
  -- The kept copy: its size in pixels, what it and its thumbnail weigh together, and the kind of picture.
  width      integer not null check (width > 0),
  height     integer not null check (height > 0),
  bytes      integer not null default 0,
  kind       text not null check (kind in ('webp', 'jpeg')),
  primary key (user_id, id)
);

alter table public.companion_photos enable row level security;
create policy companion_photos_select_own on public.companion_photos for select to authenticated using (user_id = auth.uid());
create policy companion_photos_insert_own on public.companion_photos for insert to authenticated with check (user_id = auth.uid());
create policy companion_photos_update_own on public.companion_photos for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy companion_photos_delete_own on public.companion_photos for delete to authenticated using (user_id = auth.uid());

-- The pictures themselves: a private bucket, in which each user has a folder
-- named by their own id and can reach no other. Only the small copies the app
-- makes are put here, never the originals; 2 MB a file is far more than one needs.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('companion-photos', 'companion-photos', false, 2097152, array['image/webp', 'image/jpeg'])
on conflict (id) do nothing;

create policy companion_photos_files_select_own on storage.objects for select to authenticated
  using (bucket_id = 'companion-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy companion_photos_files_insert_own on storage.objects for insert to authenticated
  with check (bucket_id = 'companion-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy companion_photos_files_update_own on storage.objects for update to authenticated
  using (bucket_id = 'companion-photos' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'companion-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy companion_photos_files_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'companion-photos' and (storage.foldername(name))[1] = auth.uid()::text);
