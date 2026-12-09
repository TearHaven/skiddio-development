import test from "node:test";
import assert from "node:assert/strict";
import { NoteConflictError, noteDraft, sameVersion } from "./noteSync.js";

test("the same saved version matches however it's written", () => {
  assert.equal(sameVersion("2026-12-09T15:03:56.030123+00:00", "2026-12-09T15:03:56.030123+00:00"), true);
  assert.equal(sameVersion("2026-12-09T15:03:56.03+00:00", "2026-12-09T15:03:56.030Z"), true);
  assert.equal(sameVersion("2026-12-09T15:03:56+00:00", "2026-12-09T15:03:56.000000Z"), true);
});

test("different versions don't match, even within the same millisecond", () => {
  assert.equal(sameVersion("2026-12-09T15:03:56.030123+00:00", "2026-12-09T15:03:56.030456+00:00"), false);
  assert.equal(sameVersion("2026-12-09T15:03:56.03+00:00", "2026-12-09T15:03:57.03+00:00"), false);
});

test("a missing version never matches", () => {
  assert.equal(sameVersion(null, "2026-12-09T15:03:56Z"), false);
  assert.equal(sameVersion("2026-12-09T15:03:56Z", undefined), false);
  assert.equal(sameVersion("", ""), false);
});

test("a saved note becomes an editor draft", () => {
  assert.deepEqual(noteDraft({ id: "n1", title: "Untitled note", content: null, background_color: "#fff8c5", pinned: 1, attachments: "x" }), {
    id: "n1",
    title: "",
    content: "",
    background_color: "#fff8c5",
    drawing_data: null,
    pinned: true,
    attachments: [],
  });
  assert.equal(noteDraft(null).background_color, "#ffffff");
});

test("a conflict is its own kind of error", () => {
  const error = new NoteConflictError();
  assert.ok(error instanceof Error);
  assert.ok(error instanceof NoteConflictError);
  assert.equal(error.message, "Someone else changed this note.");
});
