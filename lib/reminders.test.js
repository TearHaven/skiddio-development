import assert from "node:assert/strict";
import test from "node:test";
import { dueReminders, reminderMessage, reminderTag } from "./reminders.js";

const NOW = new Date(2026, 11, 9, 14, 0); // Wed Dec 9 2026, 2:00 PM local

function task(id, startTime, endTime, extra = {}) {
  return { id, title: `Task ${id}`, date: "2026-12-09T00:00:00", endDate: "2026-12-09T00:00:00", startTime, endTime, completed: false, ...extra };
}

test("a task starting within 15 minutes is due as 'soon'", () => {
  const due = dueReminders([task(1, "14:15", "15:00"), task(2, "14:16", "15:00")], NOW);
  assert.deepEqual(due.map((item) => `${item.kind}:${item.taskId}`), ["soon:1"]);
});

test("a task that already started is not 'soon'", () => {
  assert.equal(dueReminders([task(1, "14:00", "15:00"), task(2, "13:30", "15:00")], NOW).length, 0);
});

test("a task that ended in the last 10 minutes is overdue, older ones are not", () => {
  // ended 0, 5 and 10 minutes ago: only the first two are "just overdue" (oldest first)
  const due = dueReminders([task(1, "13:00", "14:00"), task(2, "13:00", "13:55"), task(3, "13:00", "13:50")], NOW);
  assert.deepEqual(due.map((item) => `${item.kind}:${item.taskId}`), ["overdue:2", "overdue:1"]);
});

test("completed tasks and overdue-when-off are skipped", () => {
  assert.equal(dueReminders([task(1, "14:10", "15:00", { completed: true })], NOW).length, 0);
  assert.equal(dueReminders([task(1, "13:00", "14:00")], NOW, { includeOverdue: false }).length, 0);
});

test("the tag is the same one the server builds from the same instant", () => {
  const [item] = dueReminders([task("abc", "14:10", "15:00")], NOW);
  const serverStart = new Date(2026, 11, 9, 14, 10).toISOString(); // what Postgres returns, re-read by the route
  assert.equal(item.tag, reminderTag("soon", "abc", serverStart));
});

test("messages read naturally and link to the task", () => {
  const [soon] = dueReminders([task(7, "14:10", "15:00")], NOW);
  const message = reminderMessage(soon, NOW);
  assert.equal(message.title, "Task 7");
  assert.equal(message.body, "Starts in 10 minutes, at 2:10 PM");
  assert.equal(message.url, "/dashboard#task=7");

  const one = reminderMessage({ ...soon, startAt: new Date(NOW.getTime() + 60000) }, NOW);
  assert.equal(one.body, "Starts in 1 minute, at 2:01 PM");

  const [late] = dueReminders([task(8, "13:00", "13:55")], NOW);
  assert.match(reminderMessage(late, NOW).title, /^Overdue: Task 8$/);
  assert.match(reminderMessage(late, NOW).body, /ended at 1:55 PM/);
});

test("the server formats times in the person's own time zone", () => {
  const startAt = "2026-12-09T06:10:00+00:00"; // 2:10 PM in Manila
  const message = reminderMessage({ kind: "soon", taskId: 1, title: "Quiz", startAt }, new Date("2026-12-09T06:00:00Z"), "Asia/Manila");
  assert.equal(message.body, "Starts in 10 minutes, at 2:10 PM");
});
