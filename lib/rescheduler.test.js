import assert from "node:assert/strict";
import test from "node:test";
import AutoRescheduler, { describeReschedule } from "./rescheduler.js";

// Monday Dec 7 2026, 11:00 local time
const NOW = new Date(2026, 11, 7, 11, 0);
const config = { dayStart: "08:00", dayEnd: "18:00", bufferMinutes: 15 };

function task(id, date, startTime, endTime, extra = {}) {
  return { id, title: `Task ${id}`, date: `${date}T00:00:00`, endDate: `${extra.endDate || date}T00:00:00`, startTime, endTime, completed: false, ...extra };
}

function placed(result, id) {
  const found = result.updatedTasks.find((item) => item.id === id);
  return `${found.date.slice(0, 10)} ${found.startTime}-${found.endTime}`;
}

test("a task that is still in progress is not overdue", () => {
  const rescheduler = new AutoRescheduler(config);
  const inProgress = task(1, "2026-12-07", "10:00", "12:00");
  assert.equal(rescheduler.isOverdue(inProgress, NOW), false);
  assert.equal(rescheduler.rescheduleOverdueTasks([inProgress], NOW).moved.length, 0);
});

test("a task whose end has passed moves to the next free gap, with buffer on both sides", () => {
  const rescheduler = new AutoRescheduler(config);
  const result = rescheduler.rescheduleOverdueTasks([
    task(1, "2026-12-07", "09:00", "10:00"),          // overdue, 60 min
    task(2, "2026-12-07", "11:30", "12:00"),          // busy
    task(3, "2026-12-07", "13:30", "14:00"),          // busy
  ], NOW);
  // 11:00-11:15 is too short; after task 2 + buffer the gap is 12:15-13:15 (task 3 needs 15 min before it)
  assert.equal(placed(result, 1), "2026-12-07 12:15-13:15");
  assert.equal(result.updatedTasks[0].isRescheduled, true);
  assert.match(result.updatedTasks[0].rescheduleReason, /today at 12:15 PM/);
});

test("the buffer is kept before the next task too", () => {
  const rescheduler = new AutoRescheduler(config);
  const result = rescheduler.rescheduleOverdueTasks([
    task(1, "2026-12-07", "09:00", "10:00"),
    task(2, "2026-12-07", "12:00", "13:00"),
  ], NOW);
  // 11:00-12:00 would touch task 2; it needs to end by 11:45, so it goes after task 2
  assert.equal(placed(result, 1), "2026-12-07 13:15-14:15");
});

test("a buffer of 0 is respected", () => {
  const rescheduler = new AutoRescheduler({ ...config, bufferMinutes: 0 });
  assert.equal(rescheduler.bufferMinutes, 0);
  const result = rescheduler.rescheduleOverdueTasks([
    task(1, "2026-12-07", "09:00", "10:00"),
    task(2, "2026-12-07", "12:00", "13:00"),
  ], NOW);
  assert.equal(placed(result, 1), "2026-12-07 11:00-12:00");
});

test("overdue tasks are placed oldest first", () => {
  const rescheduler = new AutoRescheduler({ ...config, bufferMinutes: 0 });
  const result = rescheduler.rescheduleOverdueTasks([
    task("late", "2026-12-07", "10:00", "10:30"),
    task("early", "2026-12-07", "08:00", "08:30"),
  ], NOW);
  assert.equal(placed(result, "early"), "2026-12-07 11:00-11:30");
  assert.equal(placed(result, "late"), "2026-12-07 11:30-12:00");
});

test("when today is full, the task moves to the next working day", () => {
  const rescheduler = new AutoRescheduler(config);
  const result = rescheduler.rescheduleOverdueTasks([
    task(1, "2026-12-07", "09:00", "10:00"),
    task(2, "2026-12-07", "11:00", "18:00"),
  ], NOW);
  assert.equal(placed(result, 1), "2026-12-08 08:00-09:00");
  assert.match(result.updatedTasks[0].rescheduleReason, /tomorrow at 8:00 AM/);
});

test("a multi-day task only blocks the part that falls on each day", () => {
  const rescheduler = new AutoRescheduler(config);
  const result = rescheduler.rescheduleOverdueTasks([
    task(1, "2026-12-07", "09:00", "10:00"),
    task(2, "2026-12-06", "20:00", "11:30", { endDate: "2026-12-07" }), // ends 11:30 today
  ], NOW);
  assert.equal(placed(result, 1), "2026-12-07 11:45-12:45");
});

test("an overdue task from an earlier day is moved too", () => {
  const rescheduler = new AutoRescheduler(config);
  const result = rescheduler.rescheduleOverdueTasks([task(1, "2026-12-04", "14:00", "15:30")], NOW);
  assert.equal(placed(result, 1), "2026-12-07 11:00-12:30");
});

test("completed tasks are neither moved nor treated as busy", () => {
  const rescheduler = new AutoRescheduler(config);
  const result = rescheduler.rescheduleOverdueTasks([
    task(1, "2026-12-07", "09:00", "10:00"),
    task(2, "2026-12-07", "08:00", "09:00", { completed: true }),
    task(3, "2026-12-07", "11:00", "13:00", { completed: true }),
  ], NOW);
  assert.equal(result.moved.length, 1);
  assert.equal(placed(result, 1), "2026-12-07 11:00-12:00");
});

test("start times round up to the next 5 minutes", () => {
  const rescheduler = new AutoRescheduler(config);
  const result = rescheduler.rescheduleOverdueTasks([task(1, "2026-12-07", "09:00", "09:30")], new Date(2026, 11, 7, 11, 2));
  assert.equal(placed(result, 1), "2026-12-07 11:05-11:35");
});

test("tasks that never fit are reported instead of silently skipped", () => {
  const rescheduler = new AutoRescheduler({ ...config, dayStart: "09:00", dayEnd: "10:00" });
  const longTask = task(1, "2026-12-07", "08:00", "10:00"); // 2h, but the working day is 1h
  const result = rescheduler.rescheduleOverdueTasks([longTask], NOW);
  assert.equal(result.moved.length, 0);
  assert.deepEqual(result.unplaced.map((item) => item.id), [1]);
  assert.match(describeReschedule(result), /doesn't fit in your working hours/);
});

test("the summary is honest when nothing is overdue", () => {
  assert.equal(describeReschedule({ moved: [], unplaced: [] }), "Nothing is overdue. You're on track!");
});
