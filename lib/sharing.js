// Helpers for sharing calendars and notes with people by email.

export const SHARING_MIGRATION = "supabase/migrations/20261207_add_preferences_and_sharing.sql";

export function normalizeEmail(value) {
  return (value || "").trim().toLowerCase();
}

export function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

// A link the owner can send. If the person has no account yet it opens sign-up
// with their email filled in; otherwise it opens "Shared with me" after sign-in.
export function inviteLink(email) {
  return `${window.location.origin}/dashboard#shared&invite=${encodeURIComponent(email)}`;
}

export function sharingErrorMessage(error) {
  const message = error?.message || String(error);
  if (/(calendar_members|note_members|join_shared_calendar|owner_name)/i.test(message)
    && /(schema cache|could not find|does not exist|column)/i.test(message)) {
    return `Sharing isn't set up in Supabase yet. Run ${SHARING_MIGRATION} in the Supabase SQL Editor, then reload.`;
  }
  if (/duplicate key|already exists/i.test(message)) return "That person already has access.";
  return message;
}

// What the URL fragment on /dashboard asks for: #shared, #shared&invite=<email>, #join=<token>
export function readDashboardHash() {
  if (typeof window === "undefined") return {};
  const params = new URLSearchParams(window.location.hash.slice(1).replace(/^shared(&|$)/, "shared=1$1"));
  return {
    shared: params.has("shared"),
    invite: params.get("invite") || "",
    join: params.get("join") || "",
  };
}

export function clearDashboardHash() {
  if (window.location.hash) history.replaceState(null, "", window.location.pathname + window.location.search);
}
