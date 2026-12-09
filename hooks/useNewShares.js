"use client";

// How many calendars and notes were shared with you since you last opened
// "Shared with me" (shown as a count on it in the sidebar).

import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { normalizeEmail } from "@/lib/sharing";
import { countNewShares, laterDate } from "@/lib/notifications";

const CHECK_EVERY = 60 * 1000;

function localKey(userId) {
  return `skiddio-shared-seen:${userId}`;
}

export default function useNewShares({ userId, email, savedSeenAt }) {
  const [rows, setRows] = useState([]);
  const [localSeenAt, setLocalSeenAt] = useState(null);

  useEffect(() => {
    if (!userId) return;
    try {
      setLocalSeenAt(localStorage.getItem(localKey(userId)));
    } catch {
      setLocalSeenAt(null);
    }
  }, [userId]);

  // The later of this browser's copy and the one saved in Supabase
  const seenAt = laterDate(localSeenAt, savedSeenAt);
  const seenAtRef = useRef(seenAt);
  seenAtRef.current = seenAt;

  const refresh = useCallback(async () => {
    if (!userId || !email) return;
    const me = normalizeEmail(email);
    const [calendars, notes] = await Promise.all([
      supabase.from("calendar_members").select("*").eq("member_email", me),
      supabase.from("note_members").select("*").eq("member_email", me),
    ]);
    // Sharing not set up yet? Then there's simply nothing new.
    setRows([...(calendars.error ? [] : calendars.data || []), ...(notes.error ? [] : notes.data || [])]);
  }, [userId, email]);

  useEffect(() => {
    if (!userId) return undefined;
    refresh();
    const timer = setInterval(() => {
      if (!document.hidden) refresh();
    }, CHECK_EVERY);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [userId, refresh]);

  // Opening "Shared with me" clears the count. Returns the previous time, so the
  // page can label what's new since then.
  const markSeen = useCallback(() => {
    const previous = seenAtRef.current;
    const stamp = new Date().toISOString();
    setLocalSeenAt(stamp);
    try {
      localStorage.setItem(localKey(userId), stamp);
    } catch { /* storage unavailable */ }
    // Saved in Supabase too, so other devices stop counting them (needs the 20261211 migration)
    if (userId) supabase.from("user_settings").upsert({ user_id: userId, shared_seen_at: stamp }).then(() => {});
    return previous;
  }, [userId]);

  return { count: countNewShares(rows, seenAt), seenAt, markSeen, refresh };
}
