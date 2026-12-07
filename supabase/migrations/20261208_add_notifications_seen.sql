-- Remembers when you last pressed "Mark all as read" in the notification bell,
-- so read/unread is the same on every device.
alter table public.user_settings
  add column if not exists notifications_seen_at timestamptz;
