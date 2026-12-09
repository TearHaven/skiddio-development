-- Task reminders that reach you even when Skiddio is closed (Web Push), a count of
-- new shares on "Shared with me", and share links for notes.
--
-- Run after 20261210_add_calendar_activity.sql. The once-a-minute job that sends the
-- reminders holds your site address and a secret, so it is set up separately: see
-- "Reminders while Skiddio is closed" in the README.

-- =====================================================================
-- 1. "Shared with me" badge: when you last opened Shared with me
-- =====================================================================
alter table public.user_settings
  add column if not exists shared_seen_at timestamptz;

-- =====================================================================
-- 2. Devices that get push notifications
-- =====================================================================
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https://' and pg_catalog.length(endpoint) <= 2000),
  p256dh text not null check (pg_catalog.length(p256dh) between 20 and 200),
  auth text not null check (pg_catalog.length(auth) between 8 and 100),
  time_zone text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists push_subscriptions_user_idx
  on public.push_subscriptions (user_id, updated_at desc);

alter table public.push_subscriptions enable row level security;
revoke all on table public.push_subscriptions from public, anon, authenticated;
grant select, delete on table public.push_subscriptions to authenticated;

drop policy if exists push_subscriptions_own_select on public.push_subscriptions;
create policy push_subscriptions_own_select
  on public.push_subscriptions for select to authenticated
  using (user_id = auth.uid());

drop policy if exists push_subscriptions_own_delete on public.push_subscriptions;
create policy push_subscriptions_own_delete
  on public.push_subscriptions for delete to authenticated
  using (user_id = auth.uid());

-- Save this browser's push address for the signed-in person. A browser has one address,
-- so it moves to whoever turned notifications on there last.
create or replace function public.save_push_subscription(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_time_zone text,
  p_user_agent text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to turn on notifications.';
  end if;
  if p_endpoint is null or p_endpoint !~ '^https://' or pg_catalog.length(p_endpoint) > 2000 then
    raise exception 'This browser gave an invalid push address.';
  end if;
  if p_p256dh is null or p_auth is null
     or pg_catalog.length(p_p256dh) not between 20 and 200
     or pg_catalog.length(p_auth) not between 8 and 100 then
    raise exception 'This browser gave invalid push keys.';
  end if;
  if p_time_zone is null
     or not exists (select 1 from pg_catalog.pg_timezone_names tz where tz.name = p_time_zone) then
    raise exception 'Unknown time zone: %', coalesce(p_time_zone, '(none)');
  end if;

  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, time_zone, user_agent)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, p_time_zone, pg_catalog.left(p_user_agent, 300))
  on conflict (endpoint) do update
    set user_id = excluded.user_id,
        p256dh = excluded.p256dh,
        auth = excluded.auth,
        time_zone = excluded.time_zone,
        user_agent = excluded.user_agent,
        updated_at = now();
end;
$$;

-- Forget a push address: used when you turn notifications off, and by the server when
-- the push service says the address is gone. The address itself is the secret.
create or replace function public.forget_push_subscription(p_endpoint text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.push_subscriptions where endpoint = p_endpoint
$$;

revoke all on function public.save_push_subscription(text, text, text, text, text) from public;
revoke all on function public.forget_push_subscription(text) from public;
grant execute on function public.save_push_subscription(text, text, text, text, text) to authenticated;
grant execute on function public.forget_push_subscription(text) to anon, authenticated;

-- =====================================================================
-- 3. Reminders: which are due, and which have been sent
-- =====================================================================
create table if not exists public.push_reminders_sent (
  task_id text not null,
  kind text not null check (kind in ('soon', 'overdue')),
  fire_at timestamptz not null,
  sent_at timestamptz not null default now(),
  primary key (task_id, kind, fire_at)
);

alter table public.push_reminders_sent enable row level security;
revoke all on table public.push_reminders_sent from public, anon, authenticated;
-- No policies on purpose: only the functions below read or write it.

-- Reminders due right now, claimed so each is sent once:
--   soon    = a task starts within the next 15 minutes
--   overdue = a task ended 2 to 12 minutes ago and isn't done (the 2 minutes give an
--             open Skiddio time to auto-reschedule it first)
-- Task times are wall-clock times, so they are read in each person's own time zone
-- (from the device that turned notifications on most recently).
create or replace function public.skiddio_claim_due_reminders()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch jsonb;
begin
  delete from public.push_reminders_sent where sent_at < now() - interval '3 days';

  with zones as (
    select distinct on (ps.user_id) ps.user_id, ps.time_zone
      from public.push_subscriptions ps
     order by ps.user_id, ps.updated_at desc
  ),
  timed as (
    select t.id::text as task_id,
           t.user_id,
           t.title,
           z.time_zone,
           (t.task_date::date + t.start_time::time) at time zone z.time_zone as start_at,
           (coalesce(t.end_date::date, t.task_date::date) + t.end_time::time) at time zone z.time_zone as end_at
      from public.tasks t
      join zones z on z.user_id = t.user_id
     where not coalesce(t.completed, false)
       and t.start_time is not null
       and t.end_time is not null
       and coalesce(t.end_date::date, t.task_date::date) >= (now() at time zone z.time_zone)::date - 1
       and t.task_date::date <= (now() at time zone z.time_zone)::date + 1
  ),
  due as (
    select task_id, user_id, title, time_zone, 'soon'::text as kind, start_at as fire_at, start_at, end_at
      from timed
     where start_at > now() and start_at <= now() + interval '15 minutes'
    union all
    select task_id, user_id, title, time_zone, 'overdue'::text, end_at, start_at, end_at
      from timed
     where end_at <= now() - interval '2 minutes' and end_at > now() - interval '12 minutes'
  ),
  claimed as (
    insert into public.push_reminders_sent (task_id, kind, fire_at)
    select task_id, kind, fire_at from due
    on conflict do nothing
    returning task_id, kind, fire_at
  ),
  per_user as (
    select d.user_id,
           pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
             'task_id', d.task_id,
             'kind', d.kind,
             'title', d.title,
             'start_at', d.start_at,
             'end_at', d.end_at,
             'time_zone', d.time_zone
           ) order by d.fire_at) as reminders
      from claimed c
      join due d on d.task_id = c.task_id and d.kind = c.kind and d.fire_at = c.fire_at
     group by d.user_id
  ),
  devices as (
    select ps.user_id,
           pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
             'endpoint', ps.endpoint,
             'keys', pg_catalog.jsonb_build_object('p256dh', ps.p256dh, 'auth', ps.auth)
           )) as subscriptions
      from public.push_subscriptions ps
     where ps.user_id in (select pu.user_id from per_user pu)
     group by ps.user_id
  )
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'user_id', pu.user_id,
           'reminders', pu.reminders,
           'subscriptions', coalesce(dv.subscriptions, '[]'::jsonb)
         )), '[]'::jsonb)
    into v_batch
    from per_user pu
    left join devices dv on dv.user_id = pu.user_id;

  return v_batch;
end;
$$;

-- Called once a minute by pg_cron: hands due reminders to the site, which sends them.
-- p_url is your site's /api/push/reminders address and p_secret its CRON_SECRET.
create or replace function public.skiddio_send_due_reminders(p_url text, p_secret text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch jsonb := public.skiddio_claim_due_reminders();
begin
  if pg_catalog.jsonb_array_length(v_batch) = 0 then
    return 0;
  end if;

  perform net.http_post(
    url := p_url,
    body := pg_catalog.jsonb_build_object('batch', v_batch),
    headers := pg_catalog.jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || p_secret
    ),
    timeout_milliseconds := 10000
  );
  return pg_catalog.jsonb_array_length(v_batch);
end;
$$;

revoke all on function public.skiddio_claim_due_reminders() from public, anon, authenticated;
revoke all on function public.skiddio_send_due_reminders(text, text) from public, anon, authenticated;

-- =====================================================================
-- 4. Share links for notes (same rules as calendar links)
-- =====================================================================
create table if not exists public.note_shares (
  note_id uuid primary key references public.notes(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  permission text not null default 'view' check (permission in ('view', 'edit')),
  revoked_at timestamptz,
  owner_name text,
  owner_email text,
  created_at timestamptz not null default now()
);

alter table public.note_shares enable row level security;
revoke all on table public.note_shares from public, anon, authenticated;
grant select, insert, update, delete on table public.note_shares to authenticated;

drop policy if exists note_shares_owner_all on public.note_shares;
create policy note_shares_owner_all
  on public.note_shares for all to authenticated
  using (owner_id = auth.uid())
  with check (
    owner_id = auth.uid()
    and exists (select 1 from public.notes n where n.id = note_id and n.user_id = auth.uid())
  );

-- People who save a note from its link follow the link's current access
alter table public.note_members
  add column if not exists via_link boolean not null default false;

create or replace function public.skiddio_note_permission(p_note uuid, p_owner uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
           when m.via_link then (
             select ns.permission
               from public.note_shares ns
              where ns.note_id = m.note_id
                and ns.revoked_at is null
           )
           else m.permission
         end
    from public.note_members m
   where m.note_id = p_note
     and m.owner_id = p_owner
     and m.member_email = public.skiddio_my_email()
   limit 1
$$;

-- Open a note from its link (anyone with the link, signed in or not). File contents
-- stay private: only names, sizes and types are returned.
create or replace function public.get_shared_note(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_share public.note_shares%rowtype;
  v_note public.notes%rowtype;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    raise exception 'This share link is invalid or has been revoked.';
  end if;

  select * into v_share
    from public.note_shares ns
   where ns.token_hash = pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_token, 'UTF8')), 'hex')
     and ns.revoked_at is null;
  if not found then
    raise exception 'This share link is invalid or has been revoked.';
  end if;

  select * into v_note from public.notes n where n.id = v_share.note_id;
  if not found then
    raise exception 'This note no longer exists.';
  end if;

  return pg_catalog.jsonb_build_object(
    'permission', v_share.permission,
    'owner_name', coalesce(v_share.owner_name, v_share.owner_email, 'Someone'),
    'is_owner', coalesce(v_share.owner_id = auth.uid(), false),
    'note', pg_catalog.jsonb_build_object(
      'id', v_note.id,
      'title', v_note.title,
      'content', v_note.content,
      'background_color', v_note.background_color,
      'drawing_data', v_note.drawing_data,
      'updated_at', v_note.updated_at,
      'attachments', coalesce((
        select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                 'name', a ->> 'name',
                 'size', a -> 'size',
                 'type', a ->> 'type'
               ))
          from pg_catalog.jsonb_array_elements(
                 case when pg_catalog.jsonb_typeof(v_note.attachments) = 'array' then v_note.attachments else '[]'::jsonb end
               ) a
      ), '[]'::jsonb)
    )
  );
end;
$$;

-- Edit a note through an edit link: text, color and drawing (files need sign-in).
-- p_expected_updated_at is the version the edit started from: if someone else saved
-- since, nothing is written and {"conflict": true} comes back, so their changes are
-- never overwritten unseen. (Left out, the save always goes through.)
drop function if exists public.save_shared_note(text, text, text, text, text);
create or replace function public.save_shared_note(
  p_token text,
  p_title text,
  p_content text,
  p_background_color text,
  p_drawing_data text,
  p_expected_updated_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_share public.note_shares%rowtype;
  v_updated timestamptz;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    raise exception 'This share link is invalid or has been revoked.';
  end if;

  select * into v_share
    from public.note_shares ns
   where ns.token_hash = pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_token, 'UTF8')), 'hex')
     and ns.revoked_at is null;
  if not found then
    raise exception 'This share link is invalid or has been revoked.';
  end if;
  if v_share.permission <> 'edit' then
    raise exception 'This share link only allows viewing.';
  end if;

  if p_title is null or pg_catalog.length(p_title) > 120 then
    raise exception 'A note title can be at most 120 characters.';
  end if;
  if p_content is null or pg_catalog.length(p_content) > 200000 then
    raise exception 'This note is too long to save.';
  end if;
  if p_background_color is null or p_background_color !~ '^#[0-9a-fA-F]{6}$' then
    raise exception 'Choose a valid note color.';
  end if;
  if p_drawing_data is not null
     and (p_drawing_data !~ '^data:image/(png|jpeg|webp);base64,' or pg_catalog.length(p_drawing_data) > 8000000) then
    raise exception 'The drawing could not be saved.';
  end if;

  update public.notes
     set title = pg_catalog.btrim(p_title),
         content = p_content,
         background_color = pg_catalog.lower(p_background_color),
         drawing_data = p_drawing_data,
         updated_at = now()
   where id = v_share.note_id
     and (p_expected_updated_at is null or updated_at = p_expected_updated_at)
  returning updated_at into v_updated;
  if not found then
    if exists (select 1 from public.notes n where n.id = v_share.note_id) then
      return pg_catalog.jsonb_build_object('id', v_share.note_id, 'conflict', true);
    end if;
    raise exception 'This note no longer exists.';
  end if;

  return pg_catalog.jsonb_build_object('id', v_share.note_id, 'updated_at', v_updated);
end;
$$;

-- Save a note link to "Shared with me" (signed-in people only)
create or replace function public.join_shared_note(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := public.skiddio_my_email();
  v_share public.note_shares%rowtype;
begin
  if auth.uid() is null or coalesce(v_email, '') = '' then
    raise exception 'Sign in to save this note.';
  end if;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    raise exception 'This share link is invalid or has been revoked.';
  end if;

  select * into v_share
    from public.note_shares ns
   where ns.token_hash = pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_token, 'UTF8')), 'hex')
     and ns.revoked_at is null;
  if not found then
    raise exception 'This share link is invalid or has been revoked.';
  end if;
  if v_share.owner_id = auth.uid() then
    raise exception 'This is your own note.';
  end if;

  insert into public.note_members (note_id, owner_id, member_email, permission, via_link, owner_name, owner_email)
  values (v_share.note_id, v_share.owner_id, v_email, v_share.permission, true, v_share.owner_name, v_share.owner_email)
  on conflict (note_id, member_email) do nothing;

  return pg_catalog.jsonb_build_object('note_id', v_share.note_id);
end;
$$;

revoke all on function public.get_shared_note(text) from public;
revoke all on function public.save_shared_note(text, text, text, text, text, timestamptz) from public;
revoke all on function public.join_shared_note(text) from public;
grant execute on function public.get_shared_note(text) to anon, authenticated;
grant execute on function public.save_shared_note(text, text, text, text, text, timestamptz) to anon, authenticated;
grant execute on function public.join_shared_note(text) to authenticated;

notify pgrst, 'reload schema';
