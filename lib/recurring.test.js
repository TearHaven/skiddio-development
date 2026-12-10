import assert from "node:assert/strict";
import test from "node:test";
import {
  describeRepeat,
  nextOccurrenceShift,
  nextRepeatDate,
  normalizeRepeatDays,
  repeatDaysOf,
  repeatLabel,
  repeatOccurrences,
  rollForwardShift,
  shiftPlacementByDays,
  snapToRepeatDay,
} from "./recurring.js";
import AutoRescheduler from "./rescheduler.js";

// Mon Dec 7 2026, 11:00 (Dec 7 is a Monday)
const NOW = new Date(2026, 11, 7, 11, 0);
const ALL = [0, 1, 2, 3, 4, 5, 6];
const MON = 1;
const WED = 3;
const FRI = 5;

const rep = (date, startTime, endTime, days = ALL, extra = {}) => ({
  id: "r", title: "Vitamins", date: `${date}T00:00:00`, endDate: `${extra.endDate || date}T00:00:00`,
  startTime, endTime, completed: false, repeatDaily: true, repeatDays: days, ...extra,
});

test("days are cleaned up and old everyday tasks repeat on all seven", () => {
  assert.deepEqual(normalizeRepeatDays([5, 1, 1, "3", 9, -1, "x"]), [1, 3, 5]);
  assert.deepEqual(repeatDaysOf({ repeatDaily: true }), ALL);
  assert.deepEqual(repeatDaysOf({ repeatDaily: true, repeatDays: [2] }), [2]);
  assert.deepEqual(repeatDaysOf({ repeatDaily: false }), []);
});

test("repeat text reads naturally", () => {
  assert.equal(describeRepeat(ALL), "every day");
  assert.equal(describeRepeat([1, 2, 3, 4, 5]), "every weekday");
  assert.equal(describeRepeat([6, 0]), "every weekend");
  assert.equal(describeRepeat([1]), "every Monday");
  assert.equal(describeRepeat([5, 1, 3]), "every Mon, Wed, Fri");
  assert.equal(describeRepeat([0, 1]), "every Mon, Sun");
  assert.equal(repeatLabel([1, 3]), "Mon, Wed");
  assert.equal(repeatLabel([2]), "Every Tue");
  assert.equal(repeatLabel(ALL), "Every day");
});

test("a new repeating task starts on the first chosen weekday", () => {
  assert.equal(nextRepeatDate("2026-12-09", [MON]), "2026-12-14"); // Wed -> next Monday
  assert.equal(nextRepeatDate("2026-12-07", [MON]), "2026-12-07"); // already a Monday
  assert.deepEqual(snapToRepeatDay({ date: "2026-12-09", endDate: "2026-12-09" }, [MON, FRI]), { date: "2026-12-11", endDate: "2026-12-11", shift: 2 });
  assert.deepEqual(snapToRepeatDay({ date: "2026-12-09", endDate: "2026-12-10" }, [MON]), { date: "2026-12-14", endDate: "2026-12-15", shift: 5 });
});

test("finishing an occurrence schedules the next chosen weekday, at the same time", () => {
  const monWedFri = [MON, WED, FRI];
  const mon = rep("2026-12-07", "09:00", "09:30", monWedFri);
  assert.equal(nextOccurrenceShift(mon, NOW), 2); // Mon -> Wed
  assert.deepEqual(shiftPlacementByDays(mon, 2), { date: "2026-12-09", endDate: "2026-12-09", startTime: "09:00", endTime: "09:30" });
  assert.equal(nextOccurrenceShift(rep("2026-12-11", "09:00", "10:00", monWedFri), NOW), 3); // Fri -> Mon
  assert.equal(nextOccurrenceShift(rep("2026-12-07", "09:00", "10:00", [MON]), NOW), 7);     // weekly
  assert.equal(nextOccurrenceShift(rep("2026-12-07", "09:00", "10:00", ALL), NOW), 1);       // every day
});

test("finishing one late never lands in the past", () => {
  // Last Monday's task, finished on Mon Dec 7: the next Monday is Dec 14
  assert.equal(nextOccurrenceShift(rep("2026-11-30", "09:00", "10:00", [MON]), NOW), 14);
  // Every day, three days late -> tomorrow
  assert.equal(nextOccurrenceShift(rep("2026-12-04", "09:00", "10:00"), NOW), 4);
});

test("a missed repeating task rolls to the next chosen weekday it can still be done", () => {
  assert.equal(rollForwardShift(rep("2026-12-07", "09:00", "10:00"), NOW), 1);              // every day: tomorrow
  assert.equal(rollForwardShift(rep("2026-12-07", "12:00", "13:00"), NOW), 0);              // still ahead
  assert.equal(rollForwardShift(rep("2026-12-07", "09:00", "10:00", [MON]), NOW), 7);       // missed Monday -> next Monday
  assert.equal(rollForwardShift(rep("2026-12-07", "09:00", "10:00", [MON, WED]), NOW), 2);  // -> Wednesday
  assert.equal(rollForwardShift(rep("2026-11-30", "12:00", "13:00", [MON]), NOW), 7);       // today (Mon) 12:00 is still possible
  assert.equal(rollForwardShift(rep("2026-12-07", "09:00", "10:00", ALL, { completed: true }), NOW), 0);
  assert.equal(rollForwardShift({ ...rep("2026-12-07", "09:00", "10:00"), repeatDaily: false, repeatDays: [] }, NOW), 0);
});

test("the free-time rescheduler leaves repeating tasks to roll forward instead", () => {
  const engine = new AutoRescheduler({ dayStart: "08:00", dayEnd: "18:00", bufferMinutes: 15 });
  const task = rep("2026-12-07", "09:00", "10:00");
  assert.equal(engine.rescheduleOverdueTasks([task], NOW).moved.length, 0);
  assert.equal(engine.getOverdueTasks([task], NOW).length, 0);
});

test("a weekly task shows only on its chosen weekdays after the open occurrence", () => {
  // Open on Mon Dec 14; repeats Mon + Thu. Dec 10 (Thu) is a past, completed day.
  const open = rep("2026-12-14", "09:00", "09:30", [MON, 4], { id: "open", seriesId: "s" });
  const done = rep("2026-12-10", "09:00", "09:30", [MON, 4], { id: "done", seriesId: "s", completed: true });
  const events = [done, open];

  assert.deepEqual(repeatOccurrences(events, "2026-12-10"), []); // has its real (completed) row
  assert.deepEqual(repeatOccurrences(events, "2026-12-14"), []); // has its real open row
  assert.deepEqual(repeatOccurrences(events, "2026-12-11"), []); // Friday: not a chosen day
  assert.deepEqual(repeatOccurrences(events, "2026-12-13"), []); // Sunday: not chosen
  for (const day of ["2026-12-17", "2026-12-21", "2027-03-01"]) {  // Thu, Mon, Mon
    const shown = repeatOccurrences(events, day);
    assert.equal(shown.length, 1, day);
    assert.equal(shown[0].date.slice(0, 10), day);
    assert.equal(shown[0].sourceId, "open");
    assert.equal(shown[0].startTime, "09:00");
    assert.equal(shown[0].isVirtual, true);
  }
  assert.deepEqual(repeatOccurrences(events, "2026-12-18"), []); // Fri
});

test("older everyday tasks (no weekday list) still show on every day", () => {
  const legacy = { ...rep("2026-12-10", "09:00", "09:30"), repeatDays: undefined };
  assert.equal(repeatOccurrences([legacy], "2026-12-11").length, 1);
  assert.equal(repeatOccurrences([legacy], "2026-12-12").length, 1);
});

test("a series with no open occurrence, or turned off, shows nothing extra", () => {
  const done = rep("2026-12-10", "09:00", "09:30", ALL, { seriesId: "s", completed: true });
  assert.deepEqual(repeatOccurrences([done], "2026-12-12"), []);
  const off = { ...rep("2026-12-10", "09:00", "09:30"), repeatDaily: false, repeatDays: [] };
  assert.deepEqual(repeatOccurrences([off], "2026-12-12"), []);
});

test("an overnight repeating task also appears on the morning it runs into", () => {
  const night = rep("2026-12-10", "23:00", "01:00", ALL, { id: "n", endDate: "2026-12-11", seriesId: "s" });
  const morning = repeatOccurrences([night], "2026-12-12"); // the Dec 11 night run ends Dec 12
  assert.equal(morning.length, 2);
  assert.deepEqual(morning.map((e) => e.date.slice(0, 10)).sort(), ["2026-12-11", "2026-12-12"]);
});
