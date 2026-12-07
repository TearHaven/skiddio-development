import assert from "node:assert/strict";
import test from "node:test";
import { buildNotifications, isUnread, startsInText, upcomingTasks } from "./notifications.js";

const NOW = new Date(2026, 11, 7, 11, 0);

function task(id, startTime, endTime, extra = {}) {
  return { id, title: `Task ${id}`, date: "2026-12-07T00:00:00", endDate: "2026-12-07T00:00:00", startTime, endTime, completed: false, ...extra };
}

test("only tasks starting within the hour count as starting soon", () => {
  const soon = upcomingTasks([
    task(1, "11:20", "12:00"),
    task(2, "12:30", "13:00"),             // 90 min away
    task(3, "11:10", "11:30", { completed: true }),
    task(4, "10:00", "10:30"),             // already started
  ], NOW);
  assert.deepEqual(soon.map(({ task: t }) => t.id), [1]);
});

test("starting-soon text counts down", () => {
  assert.equal(startsInText(15), "Starts in 15 minutes");
  assert.equal(startsInText(1), "Starts in 1 minute");
  assert.equal(startsInText(0), "Starting now");
});

test("shares become notifications, but calendars saved from a link do not", () => {
  const items = buildNotifications({
    calendarShares: [
      { id: "a", owner_name: "Ana", permission: "edit", via_link: false, created_at: "2026-12-07T02:00:00Z" },
      { id: "b", owner_name: "Ben", permission: "view", via_link: true, created_at: "2026-12-07T02:00:00Z" },
    ],
    noteShares: [{ id: "n", note_id: "note1", owner_email: "cy@example.com", permission: "view", created_at: "2026-12-07T01:00:00Z" }],
    noteTitles: { note1: "Group project" },
    now: NOW,
  });
  assert.deepEqual(items.map((item) => item.title), [
    "Ana shared their calendar with you",
    'cy@example.com shared a note: "Group project"',
  ]);
});

test("overdue tasks are summed up in one notification", () => {
  const one = buildNotifications({ overdueTasks: [task(1, "08:00", "09:00")], now: NOW });
  assert.equal(one[0].title, '"Task 1" is overdue');
  const two = buildNotifications({ overdueTasks: [task(1, "08:00", "09:00"), task(2, "09:00", "10:00")], now: NOW });
  assert.equal(two[0].title, "2 tasks are overdue");
});

test("starting soon is listed first, then newest first", () => {
  const items = buildNotifications({
    tasks: [task(1, "11:30", "12:00")],
    overdueTasks: [task(2, "08:00", "09:00")],
    calendarShares: [{ id: "a", owner_name: "Ana", via_link: false, created_at: new Date(2026, 11, 7, 10, 0).toISOString() }],
    now: NOW,
  });
  assert.deepEqual(items.map((item) => item.kind), ["soon", "share", "overdue"]);
});

test("unread means newer than the last time you marked everything read", () => {
  const [item] = buildNotifications({
    calendarShares: [{ id: "a", owner_name: "Ana", via_link: false, created_at: new Date(2026, 11, 7, 10, 0).toISOString() }],
    now: NOW,
  });
  assert.equal(isUnread(item, null), true);
  assert.equal(isUnread(item, new Date(2026, 11, 7, 9, 0)), true);
  assert.equal(isUnread(item, new Date(2026, 11, 7, 10, 30)), false);
});
