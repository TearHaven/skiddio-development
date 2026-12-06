-- Keep-style notes: pinning and file attachments.
-- Run in the Supabase SQL Editor after the earlier migrations.

alter table public.notes
  add column if not exists pinned boolean not null default false;

-- Each entry: { "path": "<user id>/<note id>/<file>", "name": "...", "size": 123, "type": "image/png" }
alter table public.notes
  add column if not exists attachments jsonb not null default '[]'::jsonb;

-- Private bucket for attachment files, 25 MB per file, any file type.
insert into storage.buckets (id, name, public, file_size_limit)
values ('note-attachments', 'note-attachments', false, 26214400)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit;

-- Files live under a folder named after the owner's user id; only the owner can touch them.
drop policy if exists skiddio_note_files_select_own on storage.objects;
create policy skiddio_note_files_select_own
  on storage.objects for select to authenticated
  using (bucket_id = 'note-attachments' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists skiddio_note_files_insert_own on storage.objects;
create policy skiddio_note_files_insert_own
  on storage.objects for insert to authenticated
  with check (bucket_id = 'note-attachments' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists skiddio_note_files_update_own on storage.objects;
create policy skiddio_note_files_update_own
  on storage.objects for update to authenticated
  using (bucket_id = 'note-attachments' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'note-attachments' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists skiddio_note_files_delete_own on storage.objects;
create policy skiddio_note_files_delete_own
  on storage.objects for delete to authenticated
  using (bucket_id = 'note-attachments' and (storage.foldername(name))[1] = auth.uid()::text);

notify pgrst, 'reload schema';
