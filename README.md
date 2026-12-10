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

Run `supabase/migrations/20261114_add_task_end_date.sql`, then `supabase/migrations/20261115_add_calendar_sharing.sql`, then `supabase/migrations/20261206_add_note_pins_and_attachments.sql`, then `supabase/migrations/20261207_add_preferences_and_sharing.sql`, then `supabase/migrations/20261208_add_daily_repeat.sql`, then `supabase/migrations/20261209_add_notifications_seen.sql`, then `supabase/migrations/20261210_add_calendar_activity.sql`, then `supabase/migrations/20261211_add_push_reminders_and_note_links.sql`, then `supabase/migrations/20261212_add_private_schedules.sql`, then `supabase/migrations/20261213_add_repeat_days.sql` in the Supabase SQL Editor.

- `20261206_add_note_pins_and_attachments.sql` adds note pinning and a private `note-attachments` storage bucket (25 MB per file, owner-only access); until it runs, notes still work but pinning and attachments are turned off.
- `20261208_add_daily_repeat.sql` adds everyday (daily repeat) tasks; until it runs, only the "Everyday task" option fails and everything else keeps working.
- `20261209_add_notifications_seen.sql` remembers when you last marked notifications as read, so read status is the same on every device; until it runs, it is saved only in each browser.
- `20261210_add_calendar_activity.sql` enables live viewer names on active share links and permanently records calendar schedule changes for the activity list. It records changes made after the migration is applied; it does not backfill older changes.
- `20261211_add_push_reminders_and_note_links.sql` adds share links for notes, the count of new shares on **Shared with me**, and what push reminders need (saved devices and a once-a-minute reminder check, see [Notifications](#notifications)). Until it runs, note links show a setup message and reminders only reach you while Skiddio is open.
- `20261213_add_repeat_days.sql` lets a task repeat on chosen weekdays (Mon to Sun) instead of only every day, and passes those weekdays to shared calendars. Tasks that were already "everyday" become all seven days. Until it runs, only the weekday picker fails to save and everything else keeps working.
- `20261212_add_private_schedules.sql` adds **private schedules** (see below). Until it runs, the Private option and calendars on **Shared with me** show a setup message; everything else keeps working.

The preferences-and-sharing migration stores each person's theme, accent color and background (pictures go in a private `user-backgrounds` bucket, 5 MB), and adds sharing with people by email:

- **Calendars and notes** can be shared with an email address as Viewer or Editor. Shares are matched by the signed-in email, so an invite made before someone signs up works as soon as they do. After inviting, the owner gets an invite link (`/dashboard#shared&invite=…`) that opens sign-up with the email filled in. Skiddio doesn't send the email itself.
- **Calendar links** stay public, and people who open one while signed in can **Save to Shared with me**. They follow the link's current access and lose it while the link is revoked.
- **Note links** work the same way: a note's Share dialog has a **Link** section (Viewer or Editor). Anyone with the link can open the note at `/share/note#…` without an account; an Editor link also lets them change the text, color and drawing. Files need sign-in: people who save the note to **Shared with me** can open them.
- **Editing a note at the same time** as someone else never overwrites their changes unseen. An open note picks up newer versions on its own when you have nothing unsaved. If you do, it asks whether to keep your version or use theirs.
- **Shared with me** in the sidebar shows how many calendars and notes were shared with you since you last opened it, and new ones are labelled **New** there.
- Everything shared with you is on the **Shared with me** page (Calendars and Notes tabs). The migrations add and backfill the schedule end date, then create the protected calendar-share table and access functions.
Schedules can span up to seven calendar dates. Overnight and overlapping schedules ask for confirmation, and overlapping events are shown side by side in day and week views. Double-click a day in week view to open it. Day view supports vertical and horizontal layouts.

Calendar owners can create one share link and set it to Viewer or Editor. Anyone with an active link can access only the calendar; shared schedules include their notes. Editor links allow adding, editing, moving, and completing schedules. Links can be revoked or replaced from the calendar's Share dialog. Treat editor links as public access and share them only with people you trust.

**Private schedules**: tick **Private** when adding a card or editing a schedule. Only you see what it is. People you share your calendar with (by link, invite or **Shared with me**) see a blurred "Private" block at that time, with no title, note or history, and can't open, move, edit or complete it; editors still get the overlap warning. The database never sends them the details. An everyday task's other days follow its setting. Making a schedule private also hides its earlier activity from others.

**Sidebar**: the button left of the logo hides or shows it. The choice is remembered in that browser and applies on every page, including the share pages, where signed-in people get the sidebar too (signed-out visitors see the page on its own). Links like `/dashboard#calendar` open that page of the dashboard directly.

In the Supabase dashboard, set the **Site URL / redirect URL** to your deployed address. Confirmation emails land on `/`,
which forwards them to `/dashboard` so people end up signed in.

## Rescheduling, deleting and everyday tasks

- **Auto-reschedule** runs every minute while you're signed in (toggle it with the **Auto on/off** button in the top bar; the **Rescheduler** button still runs it once on demand). Overdue tasks move into the earliest free gap in your working hours. Tasks that don't fit are retried and announced once.
- **Delete** any task (upcoming, overdue, today or done) with the trash icon on its card, or the Delete button in its details/edit dialog.
- **Repeat on** (Mon, Tue, Wed, Thu, Fri, Sat, Sun, plus Every day / Weekdays shortcuts) when adding or editing. Pick no days for a one-off task. A repeating task starts on the first chosen weekday on or after its date and keeps one open occurrence: finishing it creates the next one at the same time on the next chosen weekday, and missing it rolls it to the next chosen weekday it can still be done. The calendar shows it on every chosen weekday from the open occurrence onward: solid green with a ↻ for real ones, dashed for the days still to come (clicking a dashed one opens the real task). Deleting asks whether to delete only this one or every repeat.
- A **toast** appears at the bottom right when a task is added, updated or deleted, and when auto-reschedule moves something.

## Notifications

- **Reminders**: 15 minutes before a task starts, Skiddio plays a ding and shows a pop-up. When the tab is in the background you also get a system notification and the tab title shows a count, e.g. `(1) Skiddio`. A task that runs late also gets a reminder, unless **Auto-reschedule** is on and moves it first.
- The **bell** lists tasks starting within the hour and overdue tasks.
- **Settings → Notifications** turns notifications on for the device you're on, sends a test, and turns the ding on or off.

### Reminders while Skiddio is closed (Web Push)

This part needs a one-time setup. Without it, reminders still work while Skiddio is open in a tab.

1. **Keys.** `.env.local` holds `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `CRON_SECRET`. To make new ones, run `npx web-push generate-vapid-keys` and pick any long random `CRON_SECRET`. Add the same three to Vercel (**Settings → Environment Variables**), then **redeploy**: `NEXT_PUBLIC_` values are built into the app. Never commit them. Optionally set `VAPID_SUBJECT` to `mailto:you@example.com` or your site's `https://` address; push services use it to contact you about problems.
2. **Once-a-minute check.** In the Supabase SQL Editor, run the snippet below with your deployed address and the same `CRON_SECRET`. Keep it out of git, because it contains the secret.

   ```sql
   create extension if not exists pg_net;
   create extension if not exists pg_cron;

   select cron.schedule(
     'skiddio-reminders',
     '* * * * *',
     $$ select public.skiddio_send_due_reminders('https://YOUR-SITE.vercel.app/api/push/reminders', 'YOUR_CRON_SECRET') $$
   );
   ```

   To see whether it runs, use `select * from cron.job_run_details order by start_time desc limit 5;`. To see the site's replies, use `select status_code, content from net._http_response order by created desc limit 5;`. To stop it, use `select cron.unschedule('skiddio-reminders');`, and run the `cron.schedule` again to change the address or secret.
3. On each device, open **Settings → Notifications → Turn on notifications**, then **Send a test**. Times use the time zone of the device that most recently turned notifications on.

Reminders that are due are found in Supabase (`skiddio_claim_due_reminders`, sent once each) and sent by `/api/push/reminders` with the `web-push` package. `public/sw.js` shows them. A reminder pushed while Skiddio is open on screen dings inside the app instead, and each reminder only dings once.

## Routes

| Route | What it is |
|---|---|
| `/` | Homepage |
| `/dashboard` | Sign in / sign up, then the app (board, calendar, notes, shared with me, profile, settings) |
| `/share#token` | A Viewer or Editor calendar link (token stays in the URL fragment) |
| `/share/note#token` | A Viewer or Editor note link |
| `/api/push/reminders` | Sends due reminders (called by the Supabase cron job, needs `CRON_SECRET`) |
| `/api/push/test` | Sends a test notification to your own device (Settings → Notifications) |

## Structure

```
app/
  layout.js               Page metadata + theme script (no dark-mode flash)
  page.js                 Homepage
  dashboard/page.js       Renders <SkiddioApp />
  share/page.js           Renders a shared calendar link
  share/note/page.js      Renders a shared note link
  api/push/               Push routes: reminders (from the cron job) and test
  globals.css             Your styles.css, unchanged (+ a few classes that replace old inline styles)
components/
  SkiddioApp.jsx          Session, tasks, settings, rescheduler, drag-and-drop saving (was js/app.js)
  AuthCard.jsx            Sign in / sign up
  Sidebar.jsx             Navigation (board, calendar, notes, shared with me + its new count, profile, settings), logout, hide/show button
  SharePageShell.jsx      The sidebar around the share pages for signed-in people
  PrivateCheck.jsx        The Private option on schedules
  RepeatPicker.jsx        Weekday chooser for repeating tasks
  AppHeader.jsx           Top bar: Auto toggle, Rescheduler, notification bell, profile avatar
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
  notes/NoteShareDialog.jsx  Share a note with people or by link (notes/NoteLinkSection.jsx)
  SharedNotePage.jsx      A note opened from its link
  NotificationBell.jsx    Bell: tasks starting soon and overdue tasks
  NotificationSettings.jsx  Settings → Notifications (turn on, test, ding)
  TaskEditDialog.jsx / ScheduleDetailsDialog.jsx / ConflictDialog.jsx
  home/                   HomeNav, AuthLinkForwarder
hooks/useTheme.js         Light / dark theme
hooks/useReminders.js     Ding, pop-up and tab-title count for due reminders
hooks/useNewShares.js     Count of new shares on Shared with me
hooks/useSidebar.js       Whether the sidebar is hidden (remembered in this browser)
hooks/useSessionUser.js   Who is signed in on a share page
lib/
  calendarSharing.js      Share-token generation and hashing
  rescheduler.js          AutoRescheduler engine for single-day tasks
  supabase.js             Supabase client (reads .env.local)
  tasks.js                Shared helpers (dates, times, row -> task, topTasksToFinish)
  recurring.js            Repeating-task rules (chosen weekdays, next occurrence, roll-forward, calendar previews)
  weather.js              Forecast + city lookup via Open-Meteo
  reminders.js            Which reminders are due and what they say (app and server)
  notifications.js        The bell's list and the new-shares count
  pushClient.js / pushServer.js  Web Push in the browser / on the server
  sound.js                The ding (Web Audio)
  noteSync.js             Versions for notes edited by several people at once
public/sw.js              Service worker that shows push notifications
supabase/policies.sql
```

## Notes on the conversion

- `js/ notes.js` (the file with a leading space in its name) was **not** converted: `index.html` never loaded it, only `js/notes.js`.
  If you meant to use that version (it tracks unsaved changes), tell me and I'll switch the notes over to it.
- The schedule-details dialog in the old project read an element (`schedule-details-note-text`) that didn't exist in the HTML, so
  opening details for a schedule with a note would throw. That is fixed here.
- The theme is saved only when you press the toggle, so first-time visitors follow their system setting.
- Moving the calendar forward a month from the 31st no longer skips a month.
