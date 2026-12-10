-- Repeat on chosen weekdays (Mon, Tue, ... Sun) instead of only "every day".
-- repeat_days holds the weekdays a task repeats on: 0 = Sunday ... 6 = Saturday.
-- Tasks that were already "everyday" are set to all seven days.
alter table public.tasks
  add column if not exists repeat_days smallint[];

update public.tasks
   set repeat_days = array[0, 1, 2, 3, 4, 5, 6]::smallint[]
 where repeat_daily and repeat_days is null;

alter table public.tasks drop constraint if exists tasks_repeat_days_valid;
alter table public.tasks
  add constraint tasks_repeat_days_valid
  check (
    repeat_days is null
    or (
      pg_catalog.cardinality(repeat_days) between 1 and 7
      and repeat_days <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]
    )
  );

-- Shared calendars need to know the weekdays too, so people you share with see the same days.
-- These are the two functions from 20261212_add_private_schedules.sql, with repeat_days added.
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
                 'repeat_daily', t.repeat_daily,
                 'repeat_days', t.repeat_days
               )
             end as event
        from public.tasks t
       where t.user_id = p_owner
    ) e
$$;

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
    'repeat_daily', v_task.repeat_daily,
    'repeat_days', v_task.repeat_days
  );
end;
$$;

notify pgrst, 'reload schema';
