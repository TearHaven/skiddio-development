-- Keep a permanent, readable history of calendar schedule changes.

create table if not exists public.calendar_activity (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  task_id text not null,
  actor_id uuid references auth.users(id) on delete set null,
  actor_name text not null,
  action text not null check (action in ('created', 'updated', 'completed', 'reopened', 'deleted')),
  task_title text not null,
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz not null default now()
);

create index if not exists calendar_activity_owner_created_idx
  on public.calendar_activity (owner_id, created_at desc, id desc);

alter table public.calendar_activity enable row level security;
revoke all on table public.calendar_activity from public, anon, authenticated;
grant select on table public.calendar_activity to authenticated;

drop policy if exists calendar_activity_owner_select on public.calendar_activity;
create policy calendar_activity_owner_select
  on public.calendar_activity for select to authenticated
  using (owner_id = auth.uid());

drop policy if exists calendar_activity_member_select on public.calendar_activity;
create policy calendar_activity_member_select
  on public.calendar_activity for select to authenticated
  using (public.skiddio_calendar_permission(owner_id) is not null);

create or replace function public.calendar_presence_share_active()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select realtime.topic() ~ '^calendar-presence:[0-9a-f]{64}$'
     and exists (
       select 1
         from public.calendar_shares cs
        where cs.token_hash = pg_catalog.substr(realtime.topic(), 19)
          and cs.revoked_at is null
     )
$$;

revoke all on function public.calendar_presence_share_active() from public;
grant execute on function public.calendar_presence_share_active() to anon, authenticated;

drop policy if exists calendar_presence_active_share_select on realtime.messages;
create policy calendar_presence_active_share_select
  on realtime.messages for select to anon, authenticated
  using (public.calendar_presence_share_active());

drop policy if exists calendar_presence_active_share_insert on realtime.messages;
create policy calendar_presence_active_share_insert
  on realtime.messages for insert to anon, authenticated
  with check (public.calendar_presence_share_active());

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
      'series_id', new.series_id
    );
  elsif tg_op = 'DELETE' then
    v_owner_id := old.user_id;
    v_task_id := old.id::text;
    v_action := 'deleted';
    v_task_title := old.title;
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
      'series_id', old.series_id
    );
  else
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
      'series_id', old.series_id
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
      'series_id', new.series_id
    );
    if v_before = v_after then
      return new;
    end if;

    v_owner_id := new.user_id;
    v_task_id := new.id::text;
    v_task_title := new.title;
    if (v_before - 'completed') = (v_after - 'completed')
       and old.completed is distinct from new.completed then
      v_action := case when new.completed then 'completed' else 'reopened' end;
    else
      v_action := 'updated';
    end if;
  end if;

  insert into public.calendar_activity (
    owner_id, task_id, actor_id, actor_name, action, task_title, before_data, after_data
  ) values (
    v_owner_id, v_task_id, v_actor_id, v_actor_name, v_action, v_task_title, v_before, v_after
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
