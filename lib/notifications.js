// The bell's list, built from data the app already has: tasks starting within the hour
// and overdue tasks. Nothing is stored per notification; "unread" means newer than the
// time you last pressed "Mark all as read" (notifications_seen_at).
//
// New shares don't go in the bell: "Shared with me" in the sidebar shows how many are new.

export const NOTIFICATIONS_MIGRATION = "supabase/migrations/20261209_add_notifications_seen.sql";
export const SOON_MINUTES = 60; // the bell lists tasks starting within the hour
const MINUTE = 60 * 1000;

function taskStart(task) {
  return new Date(`${task.date.slice(0, 10)}T${task.startTime}:00`);
}

function taskEnd(task) {
  return new Date(`${(task.endDate || task.date).slice(0, 10)}T${task.endTime}:00`);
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

export function buildNotifications({ tasks = [], overdueTasks = [], now = new Date() }) {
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

  // "Starting soon" first (soonest first), then the overdue summary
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

// Calendars and notes shared with you since `since` (null = all of them). Ones you
// saved yourself from a link don't count: you already know about those.
export function countNewShares(rows, since) {
  const after = since ? new Date(since).getTime() : -Infinity;
  return rows.filter((row) => !row.via_link && new Date(row.created_at).getTime() > after).length;
}

export function isNewShare(row, since) {
  return Boolean(since) && countNewShares([row], since) === 1;
}

export function laterDate(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  return new Date(a) > new Date(b) ? a : b;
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
