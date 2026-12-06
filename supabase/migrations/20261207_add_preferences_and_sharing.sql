-- Appearance preferences, background pictures, and sharing calendars/notes with people.
-- Run in the Supabase SQL Editor after the earlier migrations. Safe to run more than once.

-- =====================================================================
-- 1. Appearance preferences
-- =====================================================================
alter table public.user_settings
  add column if not exists theme text not null default 'system',
  add column if not exists accent_color text not null default '#2563eb',
  add column if not exists background_preset text,
  add column if not exists background_path text,
  add column if not exists background_blur smallint not null default 0,
  add column if not exists background_dim smallint not null default 35;

alter table public.user_settings drop constraint if exists user_settings_theme_check;
alter table public.user_settings add constraint user_settings_theme_check
  check (theme in ('system', 'light', 'dark'));
alter table public.user_settings drop constraint if exists user_settings_accent_check;
alter table public.user_settings add constraint user_settings_accent_check
  check (accent_color ~ '^#[0-9a-fA-F]{6}$');
alter table public.user_settings drop constraint if exists user_settings_background_check;
alter table public.user_settings add constraint user_settings_background_check
  check (background_blur between 0 and 20 and background_dim between 0 and 80);

-- Private bucket for background pictures: 5 MB, images only, owner-only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('user-backgrounds', 'user-backgrounds', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists skiddio_backgrounds_select_own on storage.objects;
create policy skiddio_backgrounds_select_own
  on storage.objects for select to authenticated
  using (bucket_id = 'user-backgrounds' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists skiddio_backgrounds_insert_own on storage.objects;
create policy skiddio_backgrounds_insert_own
  on storage.objects for insert to authenticated
  with check (bucket_id = 'user-backgrounds' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists skiddio_backgrounds_delete_own on storage.objects;
create policy skiddio_backgrounds_delete_own
  on storage.objects for delete to authenticated
  using (bucket_id = 'user-backgrounds' and (storage.foldername(name))[1] = auth.uid()::text);

-- =====================================================================
-- 2. Sharing helpers
-- =====================================================================
-- The signed-in person's email, lower-cased. Shares are matched by email so an
-- invite made before someone signs up starts working as soon as they do.
create or replace function public.skiddio_my_email()
returns text
language sql
stable
set search_path = ''
as $$
  select pg_catalog.lower(coalesce(auth.jwt() ->> 'email', ''))
$$;

-- Owner name/email shown to people who join through the calendar link
alter table public.calendar_shares
  add column if not exists owner_name text,
  add column if not exists owner_email text;

-- =====================================================================
-- 3. Calendar members (invited by email, or saved from the share link)
-- =====================================================================
create table if not exists public.calendar_members (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  member_email text not null check (member_email = pg_catalog.lower(member_email) and member_email like '_%@_%'),
  permission text not null default 'view' check (permission in ('view', 'edit')),
  via_link boolean not null default false,
  owner_name text,
  owner_email text,
  created_at timestamptz not null default now(),
  unique (owner_id, member_email)
);

alter table public.calendar_members enable row level security;
revoke all on table public.calendar_members from public, anon, authenticated;
grant select, insert, update, delete on table public.calendar_members to authenticated;

drop policy if exists calendar_members_owner_all on public.calendar_members;
create policy calendar_members_owner_all
  on public.calendar_members for all to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop policy if exists calendar_members_member_select on public.calendar_members;
create policy calendar_members_member_select
  on public.calendar_members for select to authenticated
  using (member_email = public.skiddio_my_email());

-- Members can take a calendar off their own list
drop policy if exists calendar_members_member_delete on public.calendar_members;
create policy calendar_members_member_delete
  on public.calendar_members for delete to authenticated
  using (member_email = public.skiddio_my_email());

-- The signed-in person's access to someone's calendar: 'view', 'edit' or null.
-- People who joined through the link follow the link's current access, and lose
-- access while the link is revoked.
create or replace function public.skiddio_calendar_permission(p_owner uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
           when m.via_link then (
             select cs.permission
               from public.calendar_shares cs
              where cs.owner_id = m.owner_id
                and cs.revoked_at is null
           )
           else m.permission
         end
    from public.calendar_members m
   where m.owner_id = p_owner
     and m.member_email = public.skiddio_my_email()
   limit 1
$$;

revoke all on function public.skiddio_calendar_permission(uuid) from public;
grant execute on function public.skiddio_calendar_permission(uuid) to authenticated;

drop policy if exists skiddio_tasks_select_shared on public.tasks;
create policy skiddio_tasks_select_shared
  on public.tasks for select to authenticated
  using (public.skiddio_calendar_permission(user_id) is not null);

drop policy if exists skiddio_tasks_insert_shared on public.tasks;
create policy skiddio_tasks_insert_shared
  on public.tasks for insert to authenticated
  with check (public.skiddio_calendar_permission(user_id) = 'edit');

drop policy if exists skiddio_tasks_update_shared on public.tasks;
create policy skiddio_tasks_update_shared
  on public.tasks for update to authenticated
  using (public.skiddio_calendar_permission(user_id) = 'edit')
  with check (public.skiddio_calendar_permission(user_id) = 'edit');

-- Save a calendar link to "Shared with me" (signed-in people only)
create or replace function public.join_shared_calendar(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := public.skiddio_my_email();
  v_share public.calendar_shares%rowtype;
begin
  if auth.uid() is null or v_email = '' then
    raise exception 'Sign in to save this calendar.';
  end if;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    raise exception 'This share link is invalid or has been revoked.';
  end if;

  select * into v_share
    from public.calendar_shares cs
   where cs.token_hash = pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_token, 'UTF8')), 'hex')
     and cs.revoked_at is null;
  if not found then
    raise exception 'This share link is invalid or has been revoked.';
  end if;
  if v_share.owner_id = auth.uid() then
    raise exception 'This is your own calendar.';
  end if;

  insert into public.calendar_members (owner_id, member_email, permission, via_link, owner_name, owner_email)
  values (v_share.owner_id, v_email, v_share.permission, true, v_share.owner_name, v_share.owner_email)
  on conflict (owner_id, member_email) do nothing;

  return pg_catalog.jsonb_build_object('owner_id', v_share.owner_id);
end;
$$;

revoke all on function public.join_shared_calendar(text) from public;
grant execute on function public.join_shared_calendar(text) to authenticated;

-- =====================================================================
-- 4. Note members (invited by email)
-- =====================================================================
create table if not exists public.note_members (
  id uuid primary key default gen_random_uuid(),
  note_id uuid not null references public.notes(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  member_email text not null check (member_email = pg_catalog.lower(member_email) and member_email like '_%@_%'),
  permission text not null default 'view' check (permission in ('view', 'edit')),
  owner_name text,
  owner_email text,
  created_at timestamptz not null default now(),
  unique (note_id, member_email)
);

alter table public.note_members enable row level security;
revoke all on table public.note_members from public, anon, authenticated;
grant select, insert, update, delete on table public.note_members to authenticated;

drop policy if exists note_members_owner_all on public.note_members;
create policy note_members_owner_all
  on public.note_members for all to authenticated
  using (owner_id = auth.uid())
  with check (
    owner_id = auth.uid()
    and exists (select 1 from public.notes n where n.id = note_id and n.user_id = auth.uid())
  );

drop policy if exists note_members_member_select on public.note_members;
create policy note_members_member_select
  on public.note_members for select to authenticated
  using (member_email = public.skiddio_my_email());

drop policy if exists note_members_member_delete on public.note_members;
create policy note_members_member_delete
  on public.note_members for delete to authenticated
  using (member_email = public.skiddio_my_email());

-- The signed-in person's access to a note: 'view', 'edit' or null
create or replace function public.skiddio_note_permission(p_note uuid, p_owner uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select m.permission
    from public.note_members m
   where m.note_id = p_note
     and m.owner_id = p_owner
     and m.member_email = public.skiddio_my_email()
   limit 1
$$;

revoke all on function public.skiddio_note_permission(uuid, uuid) from public;
grant execute on function public.skiddio_note_permission(uuid, uuid) to authenticated;

drop policy if exists skiddio_notes_select_shared on public.notes;
create policy skiddio_notes_select_shared
  on public.notes for select to authenticated
  using (public.skiddio_note_permission(id, user_id) is not null);

drop policy if exists skiddio_notes_update_shared on public.notes;
create policy skiddio_notes_update_shared
  on public.notes for update to authenticated
  using (public.skiddio_note_permission(id, user_id) = 'edit')
  with check (public.skiddio_note_permission(id, user_id) = 'edit');

-- Attachment files of shared notes: path is <owner id>/<note id>/<file>
create or replace function public.skiddio_note_file_permission(p_name text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_parts text[] := storage.foldername(p_name);
  v_uuid text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if coalesce(pg_catalog.array_length(v_parts, 1), 0) < 2 or v_parts[1] !~ v_uuid or v_parts[2] !~ v_uuid then
    return null;
  end if;
  return public.skiddio_note_permission(v_parts[2]::uuid, v_parts[1]::uuid);
end;
$$;

revoke all on function public.skiddio_note_file_permission(text) from public;
grant execute on function public.skiddio_note_file_permission(text) to authenticated;

drop policy if exists skiddio_note_files_select_shared on storage.objects;
create policy skiddio_note_files_select_shared
  on storage.objects for select to authenticated
  using (bucket_id = 'note-attachments' and public.skiddio_note_file_permission(name) is not null);

drop policy if exists skiddio_note_files_insert_shared on storage.objects;
create policy skiddio_note_files_insert_shared
  on storage.objects for insert to authenticated
  with check (bucket_id = 'note-attachments' and public.skiddio_note_file_permission(name) = 'edit');

drop policy if exists skiddio_note_files_delete_shared on storage.objects;
create policy skiddio_note_files_delete_shared
  on storage.objects for delete to authenticated
  using (bucket_id = 'note-attachments' and public.skiddio_note_file_permission(name) = 'edit');

notify pgrst, 'reload schema';
