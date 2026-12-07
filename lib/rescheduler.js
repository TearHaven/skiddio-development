import { addDaysToDate, dateString, localDateString } from "./tasks.js";

// Moves overdue tasks into free time inside your working hours.
//
// A task is overdue once its END has passed and it isn't completed. Overdue tasks are
// placed oldest first, each into the earliest gap that fits it ("first fit"), searching
// from now through the next few days. A gap must leave `bufferMinutes` free before AND
// after the task. Tasks keep their length; anything that can't be placed is reported.

const MINUTES_PER_DAY = 1440;
const ROUND_TO = 5; // start times snap to the next 5 minutes

function dayNumber(date) {
  const [year, month, day] = dateString(date).split("-").map(Number);
  return Math.floor(Date.UTC(year, month - 1, day) / 86400000);
}

function dateFromDayNumber(day) {
  return new Date(day * 86400000).toISOString().slice(0, 10);
}

export function timeToMinutes(time) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

export function minutesToTime(totalMinutes) {
  const hours = Math.floor(totalMinutes / 60);
  return `${String(hours).padStart(2, "0")}:${String(totalMinutes % 60).padStart(2, "0")}`;
}

// A task as absolute minutes, so tasks that cross midnight or span days compare correctly
function taskSpan(task) {
  const startDay = dayNumber(task.date);
  const endDay = dayNumber(task.endDate || task.date);
  return {
    start: startDay * MINUTES_PER_DAY + timeToMinutes(task.startTime),
    end: endDay * MINUTES_PER_DAY + timeToMinutes(task.endTime),
  };
}

function nowInMinutes(now) {
  return dayNumber(localDateString(now)) * MINUTES_PER_DAY + now.getHours() * 60 + now.getMinutes();
}

function friendlyTime(minutes) {
  const hours = Math.floor(minutes / 60) % 24;
  const period = hours >= 12 ? "PM" : "AM";
  return `${hours % 12 || 12}:${String(minutes % 60).padStart(2, "0")} ${period}`;
}

export function friendlyDay(date, today) {
  if (date === today) return "today";
  if (date === addDaysToDate(today, 1)) return "tomorrow";
  return new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

export default class AutoRescheduler {
  constructor(config = {}) {
    this.dayStart = config.dayStart || "08:00";
    this.dayEnd = config.dayEnd || "18:00";
    const buffer = Number(config.bufferMinutes);
    // 0 is a real choice ("no buffer"), so only fall back when it's missing or invalid
    this.bufferMinutes = Number.isFinite(buffer) && buffer >= 0 ? buffer : 15;
    this.searchDays = config.searchDays || 7;
  }

  isOverdue(task, now = new Date()) {
    // Everyday tasks aren't moved into free time: they roll to their next daily slot (lib/recurring.js)
    if (task.completed || task.repeatDaily || !task.startTime || !task.endTime) return false;
    return taskSpan(task).end <= nowInMinutes(now);
  }

  getOverdueTasks(tasks, now = new Date()) {
    return tasks
      .filter((task) => this.isOverdue(task, now))
      .sort((a, b) => taskSpan(a).start - taskSpan(b).start);
  }

  // Earliest start (absolute minutes) where `duration` fits, or null
  findSlot(duration, busy, now) {
    const today = dayNumber(localDateString(now));
    const current = nowInMinutes(now);
    const dayStart = timeToMinutes(this.dayStart);
    const dayEnd = timeToMinutes(this.dayEnd);
    const buffer = this.bufferMinutes;
    if (dayEnd <= dayStart || duration > dayEnd - dayStart) return null;

    // Busy time grows by the buffer on both sides, so a placed task keeps clear of its neighbours
    const blocked = busy
      .map((span) => ({ start: span.start - buffer, end: span.end + buffer }))
      .sort((a, b) => a.start - b.start);

    for (let day = today; day < today + this.searchDays; day += 1) {
      const windowStart = Math.max(day * MINUTES_PER_DAY + dayStart, current);
      const windowEnd = day * MINUTES_PER_DAY + dayEnd;
      let pointer = Math.ceil(windowStart / ROUND_TO) * ROUND_TO;

      for (const span of blocked) {
        if (span.end <= pointer) continue;
        if (span.start >= windowEnd) break;
        if (span.start - pointer >= duration) return pointer;
        pointer = Math.max(pointer, Math.ceil(span.end / ROUND_TO) * ROUND_TO);
      }
      if (windowEnd - pointer >= duration) return pointer;
    }
    return null;
  }

  // Returns { updatedTasks, moved: [{ task, from, to }], unplaced: [task], rescheduledCount }
  rescheduleOverdueTasks(allTasks, now = new Date()) {
    const overdue = this.getOverdueTasks(allTasks, now);
    if (!overdue.length) return { updatedTasks: allTasks, moved: [], unplaced: [], rescheduledCount: 0 };

    const overdueIds = new Set(overdue.map((task) => task.id));
    const busy = allTasks
      .filter((task) => !task.completed && !overdueIds.has(task.id) && task.startTime && task.endTime)
      .map(taskSpan);

    const today = localDateString(now);
    const replacements = new Map();
    const moved = [];
    const unplaced = [];

    for (const task of overdue) {
      const span = taskSpan(task);
      const duration = Math.max(span.end - span.start, ROUND_TO);
      const start = this.findSlot(duration, busy, now);
      if (start === null) {
        unplaced.push(task);
        continue;
      }

      const end = start + duration;
      const startDay = Math.floor(start / MINUTES_PER_DAY);
      const endDay = Math.floor(end / MINUTES_PER_DAY);
      const date = dateFromDayNumber(startDay);
      const updated = {
        ...task,
        date: `${date}T00:00:00`,
        endDate: `${dateFromDayNumber(endDay)}T00:00:00`,
        startTime: minutesToTime(start - startDay * MINUTES_PER_DAY),
        endTime: minutesToTime(end - endDay * MINUTES_PER_DAY),
        isRescheduled: true,
        rescheduleReason: `Moved to ${friendlyDay(date, today)} at ${friendlyTime(start % MINUTES_PER_DAY)}`,
      };
      busy.push({ start, end });
      replacements.set(task.id, updated);
      moved.push({ task, to: updated });
    }

    return {
      updatedTasks: allTasks.map((task) => replacements.get(task.id) || task),
      moved,
      unplaced,
      rescheduledCount: moved.length,
    };
  }
}

// A one-line summary for the board
export function describeReschedule({ moved, unplaced }, searchDays = 7) {
  if (!moved.length && !unplaced.length) return "Nothing is overdue. You're on track!";
  const parts = [];
  if (moved.length === 1) parts.push(`Moved "${moved[0].task.title}": ${moved[0].to.rescheduleReason.replace(/^Moved to /, "")}.`);
  else if (moved.length > 1) parts.push(`Moved ${moved.length} overdue tasks into free time.`);
  if (unplaced.length) {
    parts.push(`${unplaced.length === 1 ? `"${unplaced[0].title}" doesn't` : `${unplaced.length} tasks don't`} fit in your working hours over the next ${searchDays} days. Try longer working hours or a smaller buffer.`);
  }
  return parts.join(" ");
}
