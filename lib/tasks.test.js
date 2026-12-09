import assert from "node:assert/strict";
import test from "node:test";
import {
  schedulesOverlap,
  shiftScheduleByMinutes,
  validateScheduleRange,
} from "./tasks.js";

test("schedule range accepts overnight times only when the end date advances", () => {
  assert.equal(validateScheduleRange({
    date: "2026-11-19",
    endDate: "2026-11-19",
    startTime: "23:44",
    endTime: "00:07",
  }), "The end time must be after the start time. To continue overnight, confirm the following day.");

  assert.equal(validateScheduleRange({
    date: "2026-11-19",
    endDate: "2026-11-20",
    startTime: "23:44",
    endTime: "00:07",
  }), "");
});

test("schedule range enforces a seven-calendar-day maximum", () => {
  const schedule = {
    date: "2026-11-19",
    startTime: "09:00",
    endTime: "10:00",
  };

  assert.equal(validateScheduleRange({ ...schedule, endDate: "2026-11-25" }), "");
  assert.equal(
    validateScheduleRange({ ...schedule, endDate: "2026-11-26" }),
    "A schedule can span at most 7 calendar days.",
  );
});

test("overlap checks include following-day portions and allow touching endpoints", () => {
  const overnight = {
    date: "2026-11-19",
    endDate: "2026-11-20",
    startTime: "23:44",
    endTime: "00:07",
  };

  assert.equal(schedulesOverlap(overnight, {
    date: "2026-11-20",
    endDate: "2026-11-20",
    startTime: "00:06",
    endTime: "00:30",
  }), true);
  assert.equal(schedulesOverlap(overnight, {
    date: "2026-11-20",
    endDate: "2026-11-20",
    startTime: "00:07",
    endTime: "00:30",
  }), false);
});

test("moving an overnight schedule across midnight preserves its duration", () => {
  assert.deepEqual(shiftScheduleByMinutes({
    date: "2026-11-19",
    endDate: "2026-11-20",
    startTime: "23:44",
    endTime: "00:07",
  }, 30), {
    date: "2026-11-20",
    endDate: "2026-11-20",
    startTime: "00:14",
    endTime: "00:37",
  });
});

import { topTasksToFinish } from "./tasks.js";

test("topTasksToFinish ranks unfinished tasks by date then time and keeps three", () => {
  const task = (id, date, startTime, completed = false) => ({
    id, title: id, date: `${date}T00:00:00`, endDate: `${date}T00:00:00`, startTime, endTime: "23:00", completed,
  });
  const result = topTasksToFinish([
    task("late", "2026-12-09", "08:00"),
    task("done", "2026-12-01", "08:00", true),
    task("b", "2026-12-07", "14:00"),
    task("a", "2026-12-07", "09:00"),
    task("overdue", "2026-12-05", "10:00"),
  ]);
  assert.deepEqual(result.map((t) => t.id), ["overdue", "a", "b"]);
});

import { PRIVATE_LABEL, toTask } from "./tasks.js";

test("toTask keeps your own private schedule's details and marks it private", () => {
  const task = toTask({
    id: 4, title: "Dentist", task_date: "2026-12-10", end_date: "2026-12-10",
    start_time: "09:00:00", end_time: "10:00:00", completed: false, note: "Bring card", is_private: true,
  });
  assert.equal(task.title, "Dentist");
  assert.equal(task.note, "Bring card");
  assert.equal(task.isPrivate, true);
  assert.equal(task.isPrivateBlock, false);
});

test("toTask turns someone else's private schedule into a blank Private block", () => {
  const task = toTask({
    id: "private-1", private_block: true, task_date: "2026-12-10", end_date: "2026-12-11",
    start_time: "22:00:00", end_time: "01:00:00",
  });
  assert.deepEqual(
    { title: task.title, note: task.note, completed: task.completed, reason: task.rescheduleReason },
    { title: PRIVATE_LABEL, note: "", completed: false, reason: null },
  );
  assert.equal(task.isPrivate, true);
  assert.equal(task.isPrivateBlock, true);
  assert.equal(task.date, "2026-12-10T00:00:00");
  assert.equal(task.endDate, "2026-12-11T00:00:00");
  assert.equal(task.startTime, "22:00");
});

test("toTask treats rows from before private schedules existed as shared", () => {
  const task = toTask({
    id: 9, title: "Gym", task_date: "2026-12-10", start_time: "07:00:00", end_time: "08:00:00", completed: true,
  });
  assert.equal(task.isPrivate, false);
  assert.equal(task.isPrivateBlock, false);
  assert.equal(task.completed, true);
});
