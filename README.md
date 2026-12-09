# Skiddio (Next.js)

AI-assisted task & schedule manager, converted from the original HTML/CSS/JS project to Next.js (App Router, plain JavaScript).
Same Supabase backend, same features, same styles.

## Run it

```bash
npm install
npm run dev          # http://localhost:3000
```

Production: `npm run build && npm start`

### Supabase settings

The project URL and publishable key live in `.env.local` (already filled in with the values from your old `js/supabase.js`).
`.env.example` shows the format. `.env.local` is git-ignored, so on another machine / on your host (e.g. Vercel) set:

```
NEXT_PUBLIC_SUPABASE_URL=...
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
```

Existing task, settings, and note policies are in `supabase/policies.sql`; the calendar-sharing migration adds a separate owner-only policy for share settings.

Run `supabase/migrations/20261114_add_task_end_date.sql`, then `supabase/migrations/20261115_add_calendar_sharing.sql`, then `supabase/migrations/20261206_add_note_pins_and_attachments.sql`, then `supabase/migrations/20261207_add_preferences_and_sharing.sql`, then `supabase/migrations/20261208_add_daily_repeat.sql`, then `supabase/migrations/20261209_add_notifications_seen.sql`, then `supabase/migrations/20261210_add_calendar_activity.sql` in the Supabase SQL Editor.

- `20261206_add_note_pins_and_attachments.sql` adds note pinning and a private `note-attachments` storage bucket (25 MB per file, owner-only access); until it runs, notes still work but pinning and attachments are turned off.
- `20261208_add_daily_repeat.sql` adds everyday (daily repeat) tasks; until it runs, only the "Everyday task" option fails and everything else keeps working.
- `20261209_add_notifications_seen.sql` remembers when you last marked notifications as read, so read status is the same on every device; until it runs, it is saved only in each browser.
- `20261210_add_calendar_activity.sql` enables live viewer names on active share links and permanently records calendar schedule changes for the activity list. It records changes made after the migration is applied; it does not backfill older changes.

The preferences-and-sharing migration stores each person's theme, accent color and background (pictures go in a private `user-backgrounds` bucket, 5 MB), and adds sharing with people by email:

- **Calendars and notes** can be shared with an email address as Viewer or Editor. Shares are matched by the signed-in email, so an invite made before someone signs up works as soon as they do. After inviting, the owner gets an invite link (`/dashboard#shared&invite=…`) that opens sign-up with the email filled in. Skiddio doesn't send the email itself.
- **Calendar links** stay public, and people who open one while signed in can **Save to Shared with me**. They follow the link's current access and lose it while the link is revoked.
- Everything shared with you is on the **Shared with me** page (Calendars and Notes tabs). The migrations add and backfill the schedule end date, then create the protected calendar-share table and access functions.
Schedules can span up to seven calendar dates. Overnight and overlapping schedules ask for confirmation, and overlapping events are shown side by side in day and week views. Double-click a day in week view to open it. Day view supports vertical and horizontal layouts.

Calendar owners can create one share link and set it to Viewer or Editor. Anyone with an active link can access only the calendar; shared schedules include their notes. Editor links allow adding, editing, moving, and completing schedules. Links can be revoked or replaced from the calendar's Share dialog. Treat editor links as public access and share them only with people you trust.

In the Supabase dashboard, set the **Site URL / redirect URL** to your deployed address. Confirmation emails land on `/`,
which forwards them to `/dashboard` so people end up signed in.

## Rescheduling, deleting and everyday tasks

- **Auto-reschedule** runs every minute while you're signed in (toggle it with the **Auto on/off** button in the top bar; the **Rescheduler** button still runs it once on demand). Overdue tasks move into the earliest free gap in your working hours. Tasks that don't fit are retried and announced once.
- **Delete** any task (upcoming, overdue, today or done) with the trash icon on its card, or the Delete button in its details/edit dialog.
- **Everyday task** checkbox when adding or editing. An everyday task keeps one open occurrence: finishing it creates the next one at the same time on a later day, and missing it rolls it to the next day it can still be done. Deleting asks whether to delete only this one or every repeat.
- A **toast** appears at the bottom right when a task is added, updated or deleted, and when auto-reschedule moves something.

## Routes

| Route | What it is |
|---|---|
| `/` | Homepage |
| `/dashboard` | Sign in / sign up, then the app (board, calendar, notes, shared with me, profile, settings) |
| `/share#token` | A Viewer or Editor calendar link (token stays in the URL fragment) |

## Structure

```
app/
  layout.js               Page metadata + theme script (no dark-mode flash)
  page.js                 Homepage
  dashboard/page.js       Renders <SkiddioApp />
  share/page.js           Renders a shared calendar link
  globals.css             Your styles.css, unchanged (+ a few classes that replace old inline styles)
components/
  SkiddioApp.jsx          Session, tasks, settings, rescheduler, drag-and-drop saving (was js/app.js)
  AuthCard.jsx            Sign in / sign up
  Sidebar.jsx             Navigation (board, calendar, notes, profile, settings), logout
  AppHeader.jsx           Top bar: Rescheduler, theme toggle, profile avatar
  Toaster.jsx             Bottom-right notifications
  DeleteDialog.jsx        Delete confirmation (this one / every repeat)
  BoardInsights.jsx       Weather forecast (Open-Meteo, no API key) + top 3 tasks to finish, above the board
  BoardView.jsx           Board with Overdue / Today / Upcoming / Done lists and add-card forms
  ProfileView.jsx         Profile page: display name and working hours
  Icon.jsx                Inline line icons
  SkiddioCalendar.jsx     Month / week / day calendar with drag-and-drop (was js/calendar.js)
  SharedCalendarPage.jsx  View-only or editable shared calendar
  CalendarShareDialog.jsx Owner controls for link access and revocation
  NotesView.jsx           Notes grid: search, composer, pinned/other sections, note cards
  notes/NoteEditor.jsx    Note popup with auto-save, colors, drawing and attachments
  notes/DrawingPad.jsx    Drawing canvas (hidden until you press Draw)
  notes/ColorMenu.jsx     Note color palette
  notes/attachments.jsx   File chips and attachment helpers
  SettingsView.jsx        Settings page: theme, accent color, background picture, buffer
  SharedView.jsx          Shared with me page (calendars and notes shared with you)
  SharedCalendar.jsx      Someone else's calendar, reached by link or by membership
  SharePeople.jsx         "People with access" list and invite-by-email form
  notes/NoteShareDialog.jsx  Share a note with people
  TaskEditDialog.jsx / ScheduleDetailsDialog.jsx / ConflictDialog.jsx
  home/                   HomeNav, AuthLinkForwarder
hooks/useTheme.js         Light / dark theme
lib/
  calendarSharing.js      Share-token generation and hashing
  rescheduler.js          AutoRescheduler engine for single-day tasks
  supabase.js             Supabase client (reads .env.local)
  tasks.js                Shared helpers (dates, times, row -> task, topTasksToFinish)
  recurring.js            Everyday-task rules (next occurrence, roll-forward)
  weather.js              Forecast + city lookup via Open-Meteo
supabase/policies.sql
```

## Notes on the conversion

- `js/ notes.js` (the file with a leading space in its name) was **not** converted: `index.html` never loaded it, only `js/notes.js`.
  If you meant to use that version (it tracks unsaved changes), tell me and I'll switch the notes over to it.
- The schedule-details dialog in the old project read an element (`schedule-details-note-text`) that didn't exist in the HTML, so
  opening details for a schedule with a note would throw. That is fixed here.
- The theme is saved only when you press the toggle, so first-time visitors follow their system setting.
- Moving the calendar forward a month from the 31st no longer skips a month.
