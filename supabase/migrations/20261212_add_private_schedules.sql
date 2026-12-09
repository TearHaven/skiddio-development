-- Private schedules: only the owner sees what they are.
--
-- People a calendar is shared with (by link, by invite, or saved to "Shared with me")
-- still see that the time is taken, as a "Private" block, but never its title, note,
-- status or history, and they can't open, move, edit or complete it. Only the owner
-- can make a schedule private or public again.
--
-- Run it in the Supabase SQL Editor after the earlier migrations. Safe to run more
-- than once.

alter table public.tasks
  add column if not exists is_private boolean not null default false;

-- History entries about private schedules are shown to the owner only
alter table public.calendar_activity
  add column if not exists is_private boolean not null default false;

-- =====================================================================
-- 1. Calendar members read and change only schedules that aren't private
-- =====================================================================
drop policy if exists skiddio_tasks_select_shared on public.tasks;
create policy skiddio_tasks_select_shared
  on public.tasks for select to authenticated
  using (not is_private and public.skiddio_calendar_permission(user_id) is not null);

drop policy if exists skiddio_tasks_insert_shared on public.tasks;
create policy skiddio_tasks_insert_shared
  on public.tasks for insert to authenticated
  with check (not is_private and public.skiddio_calendar_permission(user_id) = 'edit');

drop policy if exists skiddio_tasks_update_shared on public.tasks;
create policy skiddio_tasks_update_shared
  on public.tasks for update to authenticated
  using (not is_private and public.skiddio_calendar_permission(user_id) = 'edit')
  with check (not is_private and public.skiddio_calendar_permission(user_id) = 'edit');

drop policy if exists calendar_activity_member_select on public.calendar_activity;
create policy calendar_activity_member_select
  on public.calendar_activity for select to authenticated
  using (not is_private and public.skiddio_calendar_permission(owner_id) is not null);

-- =====================================================================
-- 2. A calendar's schedules as other people see them
-- =====================================================================
-- Private ones keep only their dates and times, under a stand-in id. Used by the two
-- functions below and not callable on its own. (It runs with its caller's rights, so
-- even a direct call could only return what row level security already allows.)
create or replace function public.skiddio_calendar_events(p_owner uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(pg_catalog.jsonb_agg(e.event order by e.task_date, e.start_time, e.id), '[]'::jsonb)
    from (
      select t.task_date,
             t.start_time,
             t.id,
             case
               when t.is_private then pg_catalog.jsonb_build_object(
                 'id', 'private-' || pg_catalog.row_number() over (
                   partition by t.is_private order by t.task_date, t.start_time, t.id
                 ),
                 'private_block', true,
                 'task_date', t.task_date,
                 'end_date', t.end_date,
                 'start_time', t.start_time,
                 'end_time', t.end_time
               )
               else pg_catalog.jsonb_build_object(
                 'id', t.id,
                 'title', t.title,
                 'task_date', t.task_date,
                 'end_date', t.end_date,
                 'start_time', t.start_time,
                 'end_time', t.end_time,
                 'completed', t.completed,
                 'is_rescheduled', t.is_rescheduled,
                 'reschedule_reason', t.reschedule_reason,
                 'note', t.note,
                 'repeat_daily', t.repeat_daily
               )
             end as event
        from public.tasks t
       where t.user_id = p_owner
    ) e
$$;

revoke all on function public.skiddio_calendar_events(uuid) from public, anon, authenticated;

-- People with the link
create or replace function public.get_shared_calendar(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner_id uuid;
  v_permission text;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return null;
  end if;

  select cs.owner_id, cs.permission
    into v_owner_id, v_permission
    from public.calendar_shares cs
   where cs.token_hash = pg_catalog.encode(
     pg_catalog.sha256(pg_catalog.convert_to(p_token, 'UTF8')),
     'hex'
   )
     and cs.revoked_at is null;

  if not found then
    return null;
  end if;

  return pg_catalog.jsonb_build_object(
    'permission', v_permission,
    'events', public.skiddio_calendar_events(v_owner_id)
  );
end;
$$;

-- People it was shared with by invite, or who saved the link to "Shared with me"
create or replace function public.get_member_calendar(p_owner uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_permission text;
begin
  if auth.uid() is null or p_owner is null then
    return null;
  end if;

  v_permission := public.skiddio_calendar_permission(p_owner);
  if v_permission is null then
    return null;
  end if;

  return pg_catalog.jsonb_build_object(
    'permission', v_permission,
    'events', public.skiddio_calendar_events(p_owner)
  );
end;
$$;

revoke all on function public.get_shared_calendar(text) from public;
grant execute on function public.get_shared_calendar(text) to anon, authenticated;
revoke all on function public.get_member_calendar(uuid) from public, anon;
grant execute on function public.get_member_calendar(uuid) to authenticated;

-- =====================================================================
-- 3. Edit links can't change private schedules
-- =====================================================================
create or replace function public.save_shared_task(
  p_token text,
  p_task_id text,
  p_title text,
  p_task_date date,
  p_end_date date,
  p_start_time time without time zone,
  p_end_time time without time zone,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner_id uuid;
  v_permission text;
  v_task public.tasks%rowtype;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    raise exception 'This share link is invalid or has been revoked.';
  end if;

  select cs.owner_id, cs.permission
    into v_owner_id, v_permission
    from public.calendar_shares cs
   where cs.token_hash = pg_catalog.encode(
     pg_catalog.sha256(pg_catalog.convert_to(p_token, 'UTF8')),
     'hex'
   )
     and cs.revoked_at is null
   for share;

  if not found then
    raise exception 'This share link is invalid or has been revoked.';
  end if;
  if v_permission <> 'edit' then
    raise exception 'This share link only allows viewing.';
  end if;
  if p_title is null or pg_catalog.length(pg_catalog.btrim(p_title)) = 0 or pg_catalog.length(pg_catalog.btrim(p_title)) > 120 then
    raise exception 'A schedule title must be between 1 and 120 characters.';
  end if;
  if p_task_date is null or p_end_date is null or p_start_time is null or p_end_time is null then
    raise exception 'Choose valid start and end dates and times.';
  end if;
  if p_end_date < p_task_date then
    raise exception 'The end date must be on or after the start date.';
  end if;
  if p_end_date - p_task_date > 6 then
    raise exception 'A schedule can span at most 7 calendar days.';
  end if;
  if p_end_date = p_task_date and p_end_time <= p_start_time then
    raise exception 'The end time must be after the start time.';
  end if;
  if p_note is not null and pg_catalog.length(p_note) > 500 then
    raise exception 'Schedule notes must be 500 characters or fewer.';
  end if;

  if p_task_id is null then
    insert into public.tasks (
      user_id, title, task_date, end_date, start_time, end_time, note
    ) values (
      v_owner_id, pg_catalog.btrim(p_title), p_task_date, p_end_date, p_start_time, p_end_time, p_note
    )
    returning * into v_task;
  else
    update public.tasks t
       set title = pg_catalog.btrim(p_title),
           task_date = p_task_date,
           end_date = p_end_date,
           start_time = p_start_time,
           end_time = p_end_time,
           note = p_note
     where t.id::text = p_task_id
       and t.user_id = v_owner_id
       and not t.is_private
    returning t.* into v_task;

    if not found then
      if exists (select 1 from public.tasks t where t.id::text = p_task_id and t.user_id = v_owner_id) then
        raise exception 'This schedule is private, so only its owner can change it.';
      end if;
      raise exception 'This schedule no longer exists.';
    end if;
  end if;

  return pg_catalog.jsonb_build_object(
    'id', v_task.id,
    'title', v_task.title,
    'task_date', v_task.task_date,
    'end_date', v_task.end_date,
    'start_time', v_task.start_time,
    'end_time', v_task.end_time,
    'completed', v_task.completed,
    'is_rescheduled', v_task.is_rescheduled,
    'reschedule_reason', v_task.reschedule_reason,
    'note', v_task.note,
    'repeat_daily', v_task.repeat_daily
  );
end;
$$;

create or replace function public.set_shared_task_completion(
  p_token text,
  p_task_id text,
  p_completed boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner_id uuid;
  v_permission text;
  v_task public.tasks%rowtype;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    raise exception 'This share link is invalid or has been revoked.';
  end if;
  if p_completed is null then
    raise exception 'A completion value is required.';
  end if;

  select cs.owner_id, cs.permission
    into v_owner_id, v_permission
    from public.calendar_shares cs
   where cs.token_hash = pg_catalog.encode(
     pg_catalog.sha256(pg_catalog.convert_to(p_token, 'UTF8')),
     'hex'
   )
     and cs.revoked_at is null
   for share;

  if not found then
    raise exception 'This share link is invalid or has been revoked.';
  end if;
  if v_permission <> 'edit' then
    raise exception 'This share link only allows viewing.';
  end if;

  update public.tasks t
     set completed = p_completed
   where t.id::text = p_task_id
     and t.user_id = v_owner_id
     and not t.is_private
  returning t.* into v_task;

  if not found then
    if exists (select 1 from public.tasks t where t.id::text = p_task_id and t.user_id = v_owner_id) then
      raise exception 'This schedule is private, so only its owner can change it.';
    end if;
    raise exception 'This schedule no longer exists.';
  end if;

  return pg_catalog.jsonb_build_object(
    'id', v_task.id,
    'completed', v_task.completed
  );
end;
$$;

revoke all on function public.save_shared_task(text, text, text, date, date, time without time zone, time without time zone, text) from public;
revoke all on function public.set_shared_task_completion(text, text, boolean) from public;
grant execute on function public.save_shared_task(text, text, text, date, date, time without time zone, time without time zone, text) to anon, authenticated;
grant execute on function public.set_shared_task_completion(text, text, boolean) to anon, authenticated;

-- =====================================================================
-- 4. History: entries about private schedules are for the owner only
-- =====================================================================
-- Making a schedule private also hides its earlier entries from others. Making it
-- public again doesn't bring those back.
create or replace function public.log_calendar_task_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner_id uuid;
  v_task_id text;
  v_actor_id uuid := auth.uid();
  v_actor_name text;
  v_action text;
  v_task_title text;
  v_before jsonb;
  v_after jsonb;
  v_private boolean;
begin
  v_actor_name := nullif(pg_catalog.btrim(auth.jwt() -> 'user_metadata' ->> 'full_name'), '');
  if v_actor_name is null then
    v_actor_name := nullif(pg_catalog.split_part(auth.jwt() ->> 'email', '@', 1), '');
  end if;
  if v_actor_name is null then
    v_actor_name := 'Guest';
  end if;

  if tg_op = 'INSERT' then
    v_owner_id := new.user_id;
    v_task_id := new.id::text;
    v_action := 'created';
    v_task_title := new.title;
    v_private := new.is_private;
    v_after := pg_catalog.jsonb_build_object(
      'title', new.title,
      'task_date', new.task_date,
      'end_date', new.end_date,
      'start_time', new.start_time,
      'end_time', new.end_time,
      'note_changed', false,
      'completed', new.completed,
      'is_rescheduled', new.is_rescheduled,
      'reschedule_reason', new.reschedule_reason,
      'repeat_daily', new.repeat_daily,
      'series_id', new.series_id,
      'is_private', new.is_private
    );
  elsif tg_op = 'DELETE' then
    v_owner_id := old.user_id;
    v_task_id := old.id::text;
    v_action := 'deleted';
    v_task_title := old.title;
    v_private := old.is_private;
    v_before := pg_catalog.jsonb_build_object(
      'title', old.title,
      'task_date', old.task_date,
      'end_date', old.end_date,
      'start_time', old.start_time,
      'end_time', old.end_time,
      'note_changed', false,
      'completed', old.completed,
      'is_rescheduled', old.is_rescheduled,
      'reschedule_reason', old.reschedule_reason,
      'repeat_daily', old.repeat_daily,
      'series_id', old.series_id,
      'is_private', old.is_private
    );
  else
    if new.is_private and not old.is_private then
      update public.calendar_activity a
         set is_private = true
       where a.owner_id = new.user_id
         and a.task_id = new.id::text
         and not a.is_private;
    end if;

    v_before := pg_catalog.jsonb_build_object(
      'title', old.title,
      'task_date', old.task_date,
      'end_date', old.end_date,
      'start_time', old.start_time,
      'end_time', old.end_time,
      'note_changed', false,
      'completed', old.completed,
      'is_rescheduled', old.is_rescheduled,
      'reschedule_reason', old.reschedule_reason,
      'repeat_daily', old.repeat_daily,
      'series_id', old.series_id,
      'is_private', old.is_private
    );
    v_after := pg_catalog.jsonb_build_object(
      'title', new.title,
      'task_date', new.task_date,
      'end_date', new.end_date,
      'start_time', new.start_time,
      'end_time', new.end_time,
      'note_changed', old.note is distinct from new.note,
      'completed', new.completed,
      'is_rescheduled', new.is_rescheduled,
      'reschedule_reason', new.reschedule_reason,
      'repeat_daily', new.repeat_daily,
      'series_id', new.series_id,
      'is_private', new.is_private
    );
    if v_before = v_after then
      return new;
    end if;

    v_owner_id := new.user_id;
    v_task_id := new.id::text;
    v_task_title := new.title;
    -- Private before or after: the entry would show what it was, so it stays the owner's
    v_private := old.is_private or new.is_private;
    if (v_before - 'completed') = (v_after - 'completed')
       and old.completed is distinct from new.completed then
      v_action := case when new.completed then 'completed' else 'reopened' end;
    else
      v_action := 'updated';
    end if;
  end if;

  insert into public.calendar_activity (
    owner_id, task_id, actor_id, actor_name, action, task_title, before_data, after_data, is_private
  ) values (
    v_owner_id, v_task_id, v_actor_id, v_actor_name, v_action, v_task_title, v_before, v_after, v_private
  );

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists calendar_task_activity on public.tasks;
create trigger calendar_task_activity
  after insert or update or delete on public.tasks
  for each row execute function public.log_calendar_task_change();

create or replace function public.get_calendar_activity(p_owner uuid, p_offset integer default 0)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_activity jsonb;
begin
  if auth.uid() is null
     or p_owner is null
     or (auth.uid() <> p_owner and public.skiddio_calendar_permission(p_owner) is null) then
    raise exception 'You do not have access to this calendar history.';
  end if;
  if p_offset is null or p_offset < 0 then
    raise exception 'The activity offset must be zero or greater.';
  end if;
  if p_offset > 100000 then
    raise exception 'The activity offset is too large.';
  end if;

  select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(page) order by page.created_at desc, page.id desc), '[]'::jsonb)
    into v_activity
    from (
      select id, task_id, actor_name, action, task_title, before_data, after_data, created_at
        from public.calendar_activity
       where owner_id = p_owner
         and (p_owner = auth.uid() or not is_private)
       order by created_at desc, id desc
       offset p_offset
       limit 50
    ) page;

  return v_activity;
end;
$$;

create or replace function public.get_shared_calendar_activity(p_token text, p_offset integer default 0)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner_id uuid;
  v_activity jsonb;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    raise exception 'This share link is invalid or has been revoked.';
  end if;
  if p_offset is null or p_offset < 0 then
    raise exception 'The activity offset must be zero or greater.';
  end if;
  if p_offset > 100000 then
    raise exception 'The activity offset is too large.';
  end if;

  select cs.owner_id
    into v_owner_id
    from public.calendar_shares cs
   where cs.token_hash = pg_catalog.encode(
     pg_catalog.sha256(pg_catalog.convert_to(p_token, 'UTF8')),
     'hex'
   )
     and cs.revoked_at is null;
  if not found then
    raise exception 'This share link is invalid or has been revoked.';
  end if;

  select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(page) order by page.created_at desc, page.id desc), '[]'::jsonb)
    into v_activity
    from (
      select id, task_id, actor_name, action, task_title, before_data, after_data, created_at
        from public.calendar_activity
       where owner_id = v_owner_id
         and not is_private
       order by created_at desc, id desc
       offset p_offset
       limit 50
    ) page;

  return v_activity;
end;
$$;

revoke all on function public.log_calendar_task_change() from public;
revoke all on function public.get_calendar_activity(uuid, integer) from public;
revoke all on function public.get_shared_calendar_activity(text, integer) from public;
grant execute on function public.get_calendar_activity(uuid, integer) to authenticated;
grant execute on function public.get_shared_calendar_activity(text, integer) to anon, authenticated;

notify pgrst, 'reload schema';
