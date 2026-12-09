import test from "node:test";
import assert from "node:assert/strict";
import {
  calendarSharingErrorMessage,
  createShareToken,
  deduplicateCalendarViewers,
  hashShareToken,
  SHARED_CALENDAR_POLL_INTERVAL_MS,
} from "./calendarSharing.js";

test("shared calendars poll automatically within a short interval", () => {
  assert.ok(SHARED_CALENDAR_POLL_INTERVAL_MS >= 1000);
  assert.ok(SHARED_CALENDAR_POLL_INTERVAL_MS <= 5000);
});

test("presence displays signed-in viewers once but keeps separate guests", () => {
  const viewers = deduplicateCalendarViewers([
    { key: "owner-calendar-tab", userId: "user-1", name: "Alex" },
    { key: "share-link-tab", userId: "user-1", name: "Alex" },
    { key: "guest-tab-1", userId: null, name: "Guest" },
    { key: "guest-tab-2", userId: null, name: "Guest" },
  ]);
  assert.deepEqual(viewers.map(({ key }) => key), [
    "owner-calendar-tab",
    "guest-tab-1",
    "guest-tab-2",
  ]);
});

test("share tokens are high-entropy URL-safe hex strings", () => {
  const token = createShareToken();
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.notEqual(token, createShareToken());
});

test("share token hashes are deterministic and distinct from the original token", async () => {
  const token = "a".repeat(64);
  const hash = await hashShareToken(token);
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.equal(await hashShareToken(token), hash);
  assert.notEqual(hash, token);
});

test("missing share migrations produce a direct setup message", () => {
  const message = calendarSharingErrorMessage({
    message: "Could not find the function public.get_shared_calendar(p_token) in the schema cache",
  });
  assert.match(message, /add_calendar_sharing\.sql/);
  assert.match(message, /Supabase SQL Editor/);
});

test("missing calendar activity migration points to its setup file", () => {
  const message = calendarSharingErrorMessage({
    message: "Could not find the function public.get_calendar_activity(p_owner, p_offset) in the schema cache",
  });
  assert.match(message, /20261210_add_calendar_activity\.sql/);
});

test("missing private-schedule setup points to its migration", () => {
  for (const text of [
    "Could not find the function public.get_member_calendar(p_owner) in the schema cache",
    "Could not find the 'is_private' column of 'tasks' in the schema cache",
  ]) {
    assert.match(calendarSharingErrorMessage({ message: text }), /20261212_add_private_schedules\.sql/);
  }
});

test("a private schedule's refusal is shown as it is", () => {
  const text = "This schedule is private, so only its owner can change it.";
  assert.equal(calendarSharingErrorMessage({ message: text }), text);
});
