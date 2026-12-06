import assert from "node:assert/strict";
import test from "node:test";
import { nextOccurrenceShift, rollForwardShift, shiftPlacementByDays } from "./recurring.js";
import AutoRescheduler from "./rescheduler.js";

const NOW = new Date(2026, 11, 7, 11, 0); // Mon Dec 7 2026, 11:00
const daily = (date, startTime, endTime, extra = {}) => ({
  id: "d", title: "Vitamins", date: `${date}T00:00:00`, endDate: `${extra.endDate || date}T00:00:00`,
  startTime, endTime, completed: false, repeatDaily: true, ...extra,
});

test("finishing today's everyday task schedules tomorrow's, at the same time", () => {
  const task = daily("2026-12-07", "09:00", "09:30");
  assert.equal(nextOccurrenceShift(task, NOW), 1);
  assert.deepEqual(shiftPlacementByDays(task, 1), { date: "2026-12-08", endDate: "2026-12-08", startTime: "09:00", endTime: "09:30" });
});

test("finishing one early, or very late, never lands in the past", () => {
  assert.equal(nextOccurrenceShift(daily("2026-12-09", "09:00", "10:00"), NOW), 1); // done two days early
  assert.equal(nextOccurrenceShift(daily("2026-12-04", "09:00", "10:00"), NOW), 4); // three days late -> tomorrow
});

test("a missed everyday task rolls to the next time it can still be done", () => {
  assert.equal(rollForwardShift(daily("2026-12-07", "09:00", "10:00"), NOW), 1);   // today's slot passed -> tomorrow
  assert.equal(rollForwardShift(daily("2026-12-07", "12:00", "13:00"), NOW), 0);   // still ahead
  assert.equal(rollForwardShift(daily("2026-12-04", "09:00", "10:00"), NOW), 4);   // missed for days -> tomorrow, not a backlog
  assert.equal(rollForwardShift(daily("2026-12-04", "12:00", "13:00"), NOW), 3);   // today at 12:00 is still possible
  assert.equal(rollForwardShift(daily("2026-12-07", "09:00", "10:00", { completed: true }), NOW), 0);
  assert.equal(rollForwardShift({ ...daily("2026-12-07", "09:00", "10:00"), repeatDaily: false }, NOW), 0);
});

test("the free-time rescheduler leaves everyday tasks to roll forward instead", () => {
  const engine = new AutoRescheduler({ dayStart: "08:00", dayEnd: "18:00", bufferMinutes: 15 });
  const result = engine.rescheduleOverdueTasks([daily("2026-12-07", "09:00", "10:00")], NOW);
  assert.equal(result.moved.length, 0);
  assert.equal(engine.getOverdueTasks([daily("2026-12-07", "09:00", "10:00")], NOW).length, 0);
});
