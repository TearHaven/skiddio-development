export const SHARED_CALENDAR_POLL_INTERVAL_MS = 3000;

export function deduplicateCalendarViewers(viewers) {
  const seen = new Set();
  return viewers.filter((viewer) => {
    const identity = viewer.userId ? `user:${viewer.userId}` : `guest:${viewer.key}`;
    if (seen.has(identity)) return false;
    seen.add(identity);
    return true;
  });
}

export function createShareToken() {
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function hashShareToken(token) {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export const PRIVATE_SCHEDULES_MIGRATION = "supabase/migrations/20261212_add_private_schedules.sql";

// The database doesn't have private schedules yet
export function privateSchedulesMissing(message) {
  return /(get_member_calendar|is_private)/i.test(message) && /(schema cache|could not find|does not exist|column)/i.test(message);
}

export function privateSchedulesSetupMessage() {
  return `Private schedules need the latest Supabase setup. Run ${PRIVATE_SCHEDULES_MIGRATION} in the Supabase SQL Editor, then reload.`;
}

export function calendarSharingErrorMessage(error) {
  const message = error?.message || String(error);
  if (privateSchedulesMissing(message)) return privateSchedulesSetupMessage();
  const sharingObjectMissing = /(calendar_shares|calendar_activity|public\.(get_shared_calendar|save_shared_task|set_shared_task_completion|get_calendar_activity|get_shared_calendar_activity|calendar_presence_share_active))/i.test(message);
  if (sharingObjectMissing && /(schema cache|could not find|does not exist)/i.test(message)) {
    return "Calendar sharing is not set up in Supabase yet. Run supabase/migrations/20261115_add_calendar_sharing.sql and supabase/migrations/20261210_add_calendar_activity.sql after the earlier migrations in the Supabase SQL Editor, then reload.";
  }
  if (/end_date/i.test(message) && /(column|schema cache)/i.test(message)) {
    return "The Supabase tasks table needs the schedule migration. Run supabase/migrations/20261114_add_task_end_date.sql in the Supabase SQL Editor, then reload.";
  }
  return message;
}
