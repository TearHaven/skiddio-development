import { addDaysToDate, dateOrdinal, dateString, localDateString, taskPlacement, timeToMinutes } from "./tasks.js";

// "Everyday" tasks keep exactly one open occurrence at a time:
//  - finishing it creates the next one (same time, a later day)
//  - missing it rolls it forward to the next day it can still be done (same time, no drift)

export function shiftPlacementByDays(task, days) {
  const placement = taskPlacement(task);
  return {
    date: addDaysToDate(placement.date, days),
    endDate: addDaysToDate(placement.endDate, days),
    startTime: placement.startTime,
    endTime: placement.endTime,
  };
}

// Days to move forward for the occurrence after `task`: never earlier than tomorrow
export function nextOccurrenceShift(task, now = new Date()) {
  const { date } = taskPlacement(task);
  return Math.max(1, dateOrdinal(localDateString(now)) + 1 - dateOrdinal(date));
}

// 0 when the task is fine; otherwise the number of days to roll a missed everyday task
export function rollForwardShift(task, now = new Date()) {
  if (!task.repeatDaily || task.completed || !task.startTime || !task.endTime) return 0;
  const { endDate } = taskPlacement(task);
  const end = dateOrdinal(dateString(endDate)) * 1440 + timeToMinutes(task.endTime);
  const current = dateOrdinal(localDateString(now)) * 1440 + now.getHours() * 60 + now.getMinutes();
  if (end > current) return 0;
  return Math.floor((current - end) / 1440) + 1;
}
