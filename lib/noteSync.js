// Keeping an open note in step with changes other people save (people it's shared
// with, or anyone with an edit link). Each save says which version of the note it
// started from (its updated_at). If someone else saved in the meantime, the save is
// refused instead of overwriting their changes, and the editor asks what to keep.

export const CHECK_EVERY = 5000; // how often an open note looks for newer versions

// Thrown by a note's onSave when the note changed since the version it started from
export class NoteConflictError extends Error {
  constructor() {
    super("Someone else changed this note.");
    this.name = "NoteConflictError";
  }
}

// "2026-12-09T15:03:56.030123+00:00" → "1796828636000.030123": the same key for the
// same moment however it's written ("Z" or "+00:00", 2 or 6 decimal places)
function versionKey(value) {
  const fraction = (value.match(/\.(\d+)/)?.[1] || "").padEnd(6, "0").slice(0, 6);
  const seconds = Date.parse(value.replace(/\.\d+/, ""));
  return Number.isFinite(seconds) ? `${seconds}.${fraction}` : value;
}

// Whether two updated_at values name the same saved version of a note
export function sameVersion(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b) return false;
  return a === b || versionKey(a) === versionKey(b);
}

// What the editor works on, from a saved note
export function noteDraft(note) {
  return {
    id: note?.id || null,
    title: note?.title === "Untitled note" ? "" : note?.title || "",
    content: note?.content || "",
    background_color: note?.background_color || "#ffffff",
    drawing_data: note?.drawing_data || null,
    pinned: Boolean(note?.pinned),
    attachments: Array.isArray(note?.attachments) ? note.attachments : [],
  };
}
