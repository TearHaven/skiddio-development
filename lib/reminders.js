// Task reminders: which are due, and what the notification says.
//
// The open app (ding + pop-up) and the server (push when Skiddio is closed) both use
// this, so a reminder gets the same tag either way. Browsers replace a notification
// that has the same tag, so the two never show up twice.
//
//   soon    = a task starts within the next 15 minutes
//   overdue = a task ended within the last 10 minutes and isn't done

export const REMIND_BEFORE_MINUTES = 15;
export const OVERDUE_GRACE_MINUTES = 10;
const MINUTE = 60 * 1000;

export function taskStartDate(task) {
  return new Date(`${task.date.slice(0, 10)}T${task.startTime}:00`);
}

export function taskEndDate(task) {
  return new Date(`${(task.endDate || task.date).slice(0, 10)}T${task.endTime}:00`);
}

export function reminderTag(kind, taskId, at) {
  return `${kind}:${taskId}:${new Date(at).toISOString()}`;
}

function reminder(kind, task, startAt, endAt) {
  return {
    kind,
    taskId: task.id,
    title: task.title,
    startAt,
    endAt,
    tag: reminderTag(kind, task.id, kind === "soon" ? startAt : endAt),
  };
}

// Reminders due at `now` among the open app's tasks
export function dueReminders(tasks, now = new Date(), { includeOverdue = true } = {}) {
  const due = [];
  for (const task of tasks) {
    if (task.completed || !task.startTime || !task.endTime) continue;
    const startAt = taskStartDate(task);
    const endAt = taskEndDate(task);

    const untilStart = startAt.getTime() - now.getTime();
    if (untilStart > 0 && untilStart <= REMIND_BEFORE_MINUTES * MINUTE) due.push(reminder("soon", task, startAt, endAt));

    const sinceEnd = now.getTime() - endAt.getTime();
    if (includeOverdue && sinceEnd >= 0 && sinceEnd < OVERDUE_GRACE_MINUTES * MINUTE) due.push(reminder("overdue", task, startAt, endAt));
  }
  const firesAt = (item) => (item.kind === "soon" ? item.startAt : item.endAt).getTime();
  return due.sort((a, b) => firesAt(a) - firesAt(b));
}

export function formatClock(date, timeZone) {
  return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", ...(timeZone ? { timeZone } : {}) }).format(new Date(date));
}

// Title, text, tag and link for a reminder. `timeZone` is needed on the server, which
// doesn't run in the person's own time zone.
export function reminderMessage(item, now = new Date(), timeZone) {
  const url = `/dashboard#task=${encodeURIComponent(item.taskId)}`;
  if (item.kind === "soon") {
    const startAt = new Date(item.startAt);
    const minutes = Math.max(0, Math.round((startAt.getTime() - now.getTime()) / MINUTE));
    const clock = formatClock(startAt, timeZone);
    return {
      title: item.title,
      body: minutes === 0 ? `Starting now (${clock})` : `Starts in ${minutes} minute${minutes === 1 ? "" : "s"}, at ${clock}`,
      tag: item.tag || reminderTag("soon", item.taskId, startAt),
      url,
    };
  }
  const endAt = new Date(item.endAt);
  return {
    title: `Overdue: ${item.title}`,
    body: `It ended at ${formatClock(endAt, timeZone)} and isn't marked done. Open Skiddio to reschedule it.`,
    tag: item.tag || reminderTag("overdue", item.taskId, endAt),
    url,
  };
}
