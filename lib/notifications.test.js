import assert from "node:assert/strict";
import test from "node:test";
import { buildNotifications, countNewShares, isNewShare, isUnread, laterDate, startsInText, upcomingTasks } from "./notifications.js";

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

test("new shares count since you last opened Shared with me, not ones saved from a link", () => {
  const rows = [
    { id: "a", via_link: false, created_at: "2026-12-07T01:00:00Z" },
    { id: "b", via_link: true, created_at: "2026-12-07T02:00:00Z" },
    { id: "c", created_at: "2026-12-07T03:00:00Z" }, // note shares made before via_link existed
  ];
  assert.equal(countNewShares(rows, null), 2);
  assert.equal(countNewShares(rows, "2026-12-07T01:30:00Z"), 1);
  assert.equal(countNewShares(rows, "2026-12-07T03:00:00Z"), 0);
  assert.equal(isNewShare(rows[2], "2026-12-07T01:30:00Z"), true);
  assert.equal(isNewShare(rows[2], null), false);
});

test("the later of two seen times wins", () => {
  assert.equal(laterDate(null, "2026-12-07T01:00:00Z"), "2026-12-07T01:00:00Z");
  assert.equal(laterDate("2026-12-07T02:00:00Z", "2026-12-07T01:00:00Z"), "2026-12-07T02:00:00Z");
  assert.equal(laterDate(null, null), null);
});

test("overdue tasks are summed up in one notification", () => {
  const one = buildNotifications({ overdueTasks: [task(1, "08:00", "09:00")], now: NOW });
  assert.equal(one[0].title, '"Task 1" is overdue');
  const two = buildNotifications({ overdueTasks: [task(1, "08:00", "09:00"), task(2, "09:00", "10:00")], now: NOW });
  assert.equal(two[0].title, "2 tasks are overdue");
});

test("starting soon is listed first, then the overdue summary", () => {
  const items = buildNotifications({
    tasks: [task(1, "11:30", "12:00")],
    overdueTasks: [task(2, "08:00", "09:00")],
    now: NOW,
  });
  assert.deepEqual(items.map((item) => item.kind), ["soon", "overdue"]);
});

test("unread means newer than the last time you marked everything read", () => {
  const [item] = buildNotifications({ overdueTasks: [task(1, "09:00", "10:00")], now: NOW });
  assert.equal(isUnread(item, null), true);
  assert.equal(isUnread(item, new Date(2026, 11, 7, 9, 0)), true);
  assert.equal(isUnread(item, new Date(2026, 11, 7, 10, 30)), false);
});
