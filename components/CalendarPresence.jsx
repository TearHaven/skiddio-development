"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { createShareToken, deduplicateCalendarViewers } from "@/lib/calendarSharing";
import { displayNameFor } from "./ProfileView";

export default function CalendarPresence({ shareHash, user, loadError = "" }) {
  const [viewers, setViewers] = useState([]);
  const [presenceError, setPresenceError] = useState("");
  const presenceKey = useRef(null);
  if (!presenceKey.current) presenceKey.current = createShareToken();
  const displayName = user ? displayNameFor(user) : "Guest";

  useEffect(() => {
    if (!shareHash) {
      setViewers([]);
      setPresenceError("");
      return undefined;
    }

    let active = true;
    const channel = supabase.channel(`calendar-presence:${shareHash}`, {
      config: { private: true, presence: { key: presenceKey.current } },
    });

    function syncViewers() {
      if (!active) return;
      const state = channel.presenceState();
      const next = deduplicateCalendarViewers(Object.entries(state).flatMap(([key, entries]) =>
        entries.map((entry) => ({
          key: `${key}:${entry.presence_ref || entry.userId || entry.displayName}`,
          name: entry.displayName || "Guest",
          userId: entry.userId || null,
        }))));
      setViewers(next);
    }

    channel
      .on("presence", { event: "sync" }, syncViewers)
      .on("presence", { event: "join" }, syncViewers)
      .on("presence", { event: "leave" }, syncViewers)
      .subscribe(async (status) => {
        if (!active) return;
        if (status === "SUBSCRIBED") {
          setPresenceError("");
          try {
            const result = await channel.track({ displayName, userId: user?.id || null });
            if (result === "error") throw new Error("The presence channel rejected this viewer.");
          } catch (error) {
            if (active) setPresenceError(`Live viewers are unavailable: ${error.message}`);
          }
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          setPresenceError("Live viewers are unavailable. Check that the calendar share link is active.");
        }
      });

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [shareHash, displayName, user?.id]);

  if (!shareHash && !loadError) return null;

  return (
    <div className="calendar-presence" aria-live="polite">
      {loadError || presenceError ? (
        <span className="calendar-presence-error" role="status">{loadError || presenceError}</span>
      ) : (
        <>
          <span className="calendar-presence-label">Viewing now</span>
          {viewers.length ? (
            <div className="calendar-presence-viewers">
              {viewers.map((viewer) => (
                <span key={viewer.key} className="calendar-presence-viewer" title={viewer.name}>
                  <span className="calendar-presence-avatar" aria-hidden="true">{viewer.name.slice(0, 1).toUpperCase()}</span>
                  {viewer.name}
                </span>
              ))}
            </div>
          ) : (
            <span className="calendar-presence-empty">Just you</span>
          )}
        </>
      )}
    </div>
  );
}
