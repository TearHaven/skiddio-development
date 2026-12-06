// Note attachment storage helpers, shared by your own notes and notes shared with you.
import { supabase } from "@/lib/supabase";

export const ATTACHMENT_BUCKET = "note-attachments";
export const NOTES_MIGRATION = "supabase/migrations/20261206_add_note_pins_and_attachments.sql";

export function isImageEntry(entry) {
  return Boolean(entry?.type?.startsWith("image/"));
}

export function attachmentsOf(note) {
  return Array.isArray(note?.attachments) ? note.attachments : [];
}

export function storageErrorMessage(error) {
  const message = error?.message || String(error);
  if (/bucket not found/i.test(message)) {
    return `File storage isn't set up yet. Run ${NOTES_MIGRATION} in the Supabase SQL Editor.`;
  }
  return message;
}

function safeFileName(name) {
  return name.normalize("NFKD").replace(/[^\w.-]+/g, "_").replace(/_+/g, "_").slice(-100) || "file";
}

// Signed links (1 hour) for the image attachments in `entries`, skipping paths in `known`
export async function signImageUrls(entries, known = {}) {
  const paths = entries.filter(isImageEntry).map((entry) => entry.path).filter((path) => !known[path]);
  if (!paths.length) return {};
  const { data, error } = await supabase.storage.from(ATTACHMENT_BUCKET).createSignedUrls(paths, 60 * 60);
  if (error || !data) return {};
  return Object.fromEntries(data.filter((item) => item.signedUrl).map((item) => [item.path, item.signedUrl]));
}

export async function openNoteFile(entry) {
  const { data, error } = await supabase.storage
    .from(ATTACHMENT_BUCKET)
    .createSignedUrl(entry.path, 60, isImageEntry(entry) ? undefined : { download: entry.name });
  if (error) {
    alert(`Could not open ${entry.name}: ${storageErrorMessage(error)}`);
    return;
  }
  window.open(data.signedUrl, "_blank", "noopener");
}

// Files are stored under the note owner's folder, even when a shared editor uploads them
export async function uploadNoteFiles(ownerId, noteId, files) {
  const results = await Promise.all(files.map(async (file) => {
    const type = file.type || "application/octet-stream";
    const path = `${ownerId}/${noteId}/${crypto.randomUUID()}-${safeFileName(file.name)}`;
    const { error } = await supabase.storage.from(ATTACHMENT_BUCKET).upload(path, file, { contentType: type });
    return error
      ? { error: `${file.name}: ${storageErrorMessage(error)}` }
      : { entry: { path, name: file.name, size: file.size, type } };
  }));
  return {
    entries: results.filter((item) => item.entry).map((item) => item.entry),
    errors: results.filter((item) => item.error).map((item) => item.error),
  };
}

export async function removeNoteFiles(paths) {
  if (paths.length) await supabase.storage.from(ATTACHMENT_BUCKET).remove(paths);
}
