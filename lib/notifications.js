// Builds the bell's list from data the app already has: tasks and share rows.
// Nothing is stored per notification; "unread" means newer than the time you last
// pressed "Mark all as read" (notifications_seen_at).

export const NOTIFICATIONS_MIGRATION = "supabase/migrations/20261208_add_notifications_seen.sql";
export const SOON_MINUTES = 60;     // "starting soon" shows tasks starting within the hour
export const POPUP_MINUTES = 15;    // browser pop-ups fire 15 minutes before
const MINUTE = 60 * 1000;

function taskStart(task) {
  return new Date(`${task.date.slice(0, 10)}T${task.startTime}:00`);
}

function taskEnd(task) {
  return new Date(`${(task.endDate || task.date).slice(0, 10)}T${task.endTime}:00`);
}

function ownerOf(row) {
  return row.owner_name || row.owner_email || "Someone";
}

export function minutesUntil(date, now) {
  return Math.round((date.getTime() - now.getTime()) / MINUTE);
}

export function startsInText(minutes) {
  if (minutes <= 0) return "Starting now";
  if (minutes === 1) return "Starts in 1 minute";
  return `Starts in ${minutes} minutes`;
}

// Tasks that start within `withinMinutes` from now (and haven't started yet)
export function upcomingTasks(tasks, now, withinMinutes = SOON_MINUTES) {
  return tasks
    .filter((task) => !task.completed && task.startTime)
    .map((task) => ({ task, start: taskStart(task) }))
    .filter(({ start }) => {
      const minutes = (start.getTime() - now.getTime()) / MINUTE;
      return minutes > -1 && minutes <= withinMinutes;
    })
    .sort((a, b) => a.start - b.start);
}

export function buildNotifications({ tasks = [], overdueTasks = [], calendarShares = [], noteShares = [], noteTitles = {}, now = new Date() }) {
  const items = [];

  for (const { task, start } of upcomingTasks(tasks, now)) {
    items.push({
      id: `soon-${task.id}-${task.date.slice(0, 10)}-${task.startTime}`,
      kind: "soon",
      icon: "clock",
      title: task.title,
      body: startsInText(minutesUntil(start, now)),
      // Counts as new from the moment it enters the "within the hour" window
      time: new Date(start.getTime() - SOON_MINUTES * MINUTE),
      taskId: task.id,
    });
  }

  if (overdueTasks.length) {
    const latestEnd = new Date(Math.max(...overdueTasks.map((task) => taskEnd(task).getTime())));
    items.push({
      id: `overdue-${overdueTasks.length}-${latestEnd.getTime()}`,
      kind: "overdue",
      icon: "refresh",
      title: overdueTasks.length === 1 ? `"${overdueTasks[0].title}" is overdue` : `${overdueTasks.length} tasks are overdue`,
      body: `Press the Rescheduler to move ${overdueTasks.length === 1 ? "it" : "them"} into free time.`,
      time: latestEnd,
    });
  }

  for (const row of calendarShares) {
    if (row.via_link) continue; // you saved it yourself from a link
    items.push({
      id: `calendar-${row.id}`,
      kind: "share",
      icon: "calendar",
      title: `${ownerOf(row)} shared their calendar with you`,
      body: row.permission === "edit" ? "You can edit it." : "You can view it.",
      time: new Date(row.created_at),
    });
  }

  for (const row of noteShares) {
    const title = noteTitles[row.note_id];
    items.push({
      id: `note-${row.id}`,
      kind: "share",
      icon: "notes",
      title: `${ownerOf(row)} shared a note${title ? `: "${title}"` : " with you"}`,
      body: row.permission === "edit" ? "You can edit it." : "You can view it.",
      time: new Date(row.created_at),
    });
  }

  // "Starting soon" first (soonest first), then everything else newest first
  return items.sort((a, b) => {
    if (a.kind === "soon" && b.kind === "soon") return a.time - b.time;
    if (a.kind === "soon") return -1;
    if (b.kind === "soon") return 1;
    return b.time - a.time;
  });
}

export function isUnread(item, seenAt) {
  return !seenAt || item.time > seenAt;
}

export function timeAgo(date, now = new Date()) {
  const minutes = Math.round((now - date) / MINUTE);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} d ago`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
