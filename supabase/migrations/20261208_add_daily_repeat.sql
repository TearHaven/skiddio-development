-- Everyday (daily repeat) tasks.
-- repeat_daily marks a task as repeating; series_id ties its occurrences together.
alter table public.tasks
  add column if not exists repeat_daily boolean not null default false,
  add column if not exists series_id uuid;

create index if not exists tasks_series_idx
  on public.tasks (user_id, series_id)
  where series_id is not null;

notify pgrst, 'reload schema';
