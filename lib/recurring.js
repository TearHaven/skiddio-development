import { addDaysToDate, dateOrdinal, dateString, localDateString, taskPlacement, timeToMinutes } from "./tasks.js";

// Repeating tasks keep exactly one open occurrence at a time, on one of the weekdays chosen for them:
//  - finishing it creates the next one (same time, the next chosen weekday)
//  - missing it rolls it forward to the next chosen weekday it can still be done (same time, no drift)
// Weekdays use JavaScript numbers: 0 = Sunday ... 6 = Saturday.

// Shown Monday first
export const WEEKDAYS = [
  { day: 1, short: "Mon", long: "Monday" },
  { day: 2, short: "Tue", long: "Tuesday" },
  { day: 3, short: "Wed", long: "Wednesday" },
  { day: 4, short: "Thu", long: "Thursday" },
  { day: 5, short: "Fri", long: "Friday" },
  { day: 6, short: "Sat", long: "Saturday" },
  { day: 0, short: "Sun", long: "Sunday" },
];
export const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
export const WEEKDAYS_ONLY = [1, 2, 3, 4, 5];
const WEEKEND = [0, 6];

export function normalizeRepeatDays(days) {
  if (!Array.isArray(days)) return [];
  return [...new Set(days.map(Number).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))].sort((a, b) => a - b);
}

// The weekdays a task repeats on. Tasks saved as plain "everyday" before weekdays existed repeat on all seven.
export function repeatDaysOf(task) {
  const days = normalizeRepeatDays(task?.repeatDays);
  if (days.length) return days;
  return task?.repeatDaily ? ALL_DAYS : [];
}

function sameDays(days, expected) {
  return days.length === expected.length && days.every((day, index) => day === expected[index]);
}

// "every day", "every weekday", "every weekend", "every Monday", "every Mon, Wed, Fri"
export function describeRepeat(days) {
  const list = normalizeRepeatDays(days);
  if (!list.length) return "";
  if (list.length === 7) return "every day";
  if (sameDays(list, WEEKDAYS_ONLY)) return "every weekday";
  if (sameDays(list, WEEKEND)) return "every weekend";
  const chosen = WEEKDAYS.filter((item) => list.includes(item.day));
  return chosen.length === 1 ? `every ${chosen[0].long}` : `every ${chosen.map((item) => item.short).join(", ")}`;
}

// Short badge text: "Every day", "Weekdays", "Mon, Wed"
export function repeatLabel(days) {
  const list = normalizeRepeatDays(days);
  if (list.length === 7) return "Every day";
  if (sameDays(list, WEEKDAYS_ONLY)) return "Weekdays";
  if (sameDays(list, WEEKEND)) return "Weekends";
  const chosen = WEEKDAYS.filter((item) => list.includes(item.day));
  return chosen.length === 1 ? `Every ${chosen[0].short}` : chosen.map((item) => item.short).join(", ");
}

export function weekdayOf(date) {
  return new Date(`${dateString(date)}T00:00:00Z`).getUTCDay();
}

function weekdayOfOrdinal(ordinal) {
  return (((ordinal + 4) % 7) + 7) % 7; // day 0 of the epoch (1970-01-01) was a Thursday
}

// The first date on or after `fromDate` that falls on one of `days`
export function nextRepeatDate(fromDate, days) {
  const list = normalizeRepeatDays(days);
  const start = dateString(fromDate);
  if (!list.length) return start;
  for (let offset = 0; offset < 7; offset += 1) {
    const date = addDaysToDate(start, offset);
    if (list.includes(weekdayOf(date))) return date;
  }
  return start;
}

// Move a schedule forward so it starts on one of the chosen weekdays (its length stays the same)
export function snapToRepeatDay({ date, endDate }, days) {
  const first = nextRepeatDate(date, days);
  const shift = dateOrdinal(first) - dateOrdinal(date);
  return { date: first, endDate: addDaysToDate(endDate || date, shift), shift };
}

export function shiftPlacementByDays(task, days) {
  const placement = taskPlacement(task);
  return {
    date: addDaysToDate(placement.date, days),
    endDate: addDaysToDate(placement.endDate, days),
    startTime: placement.startTime,
    endTime: placement.endTime,
  };
}

// Days to move forward for the occurrence after `task`: the next chosen weekday, never earlier than tomorrow
export function nextOccurrenceShift(task, now = new Date()) {
  const { date } = taskPlacement(task);
  const days = repeatDaysOf(task);
  let target = Math.max(dateOrdinal(date) + 1, dateOrdinal(localDateString(now)) + 1);
  if (days.length) {
    while (!days.includes(weekdayOfOrdinal(target))) target += 1;
  }
  return target - dateOrdinal(date);
}

// 0 when the task is fine; otherwise the number of days to roll a missed repeating task
export function rollForwardShift(task, now = new Date()) {
  const days = repeatDaysOf(task);
  if (!days.length || task.completed || !task.startTime || !task.endTime) return 0;
  const { date, endDate } = taskPlacement(task);
  const end = dateOrdinal(dateString(endDate)) * 1440 + timeToMinutes(task.endTime);
  const current = dateOrdinal(localDateString(now)) * 1440 + now.getHours() * 60 + now.getMinutes();
  if (end > current) return 0;
  let shift = Math.floor((current - end) / 1440) + 1;
  while (!days.includes(weekdayOfOrdinal(dateOrdinal(date) + shift))) shift += 1;
  return shift;
}

// Virtual copies of repeating tasks for one calendar day, so the calendar shows them on every chosen
// weekday instead of only on the one open occurrence. Days that already have a real occurrence are
// skipped, and days before the open occurrence get nothing (those were done, missed or rolled forward).
export function repeatOccurrences(events, targetDate) {
  const anchors = new Map();
  const taken = new Set();
  for (const event of events) {
    if (!repeatDaysOf(event).length) continue;
    const key = event.seriesId || event.id;
    const { date } = taskPlacement(event);
    taken.add(`${key}|${date}`);
    if (event.completed) continue; // only the open occurrence carries the repeat forward
    const best = anchors.get(key);
    if (!best || date > taskPlacement(best).date) anchors.set(key, event);
  }

  const target = dateOrdinal(targetDate);
  const result = [];
  for (const [key, anchor] of anchors) {
    const days = repeatDaysOf(anchor);
    const placement = taskPlacement(anchor);
    const start = dateOrdinal(placement.date);
    const span = dateOrdinal(placement.endDate) - start;
    // An occurrence can reach `targetDate` from up to `span` days earlier (overnight / multi-day tasks)
    for (let back = 0; back <= span; back += 1) {
      const startDate = addDaysToDate(targetDate, -back);
      const offset = target - back - start;
      if (offset < 1 || !days.includes(weekdayOf(startDate)) || taken.has(`${key}|${startDate}`)) continue;
      result.push({
        ...anchor,
        id: `${anchor.id}~${startDate}`,
        sourceId: anchor.id,
        isVirtual: true,
        completed: false,
        isRescheduled: false,
        date: `${startDate}T00:00:00`,
        endDate: `${addDaysToDate(placement.endDate, offset)}T00:00:00`,
      });
    }
  }
  return result;
}
