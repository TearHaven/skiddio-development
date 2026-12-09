"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { sharingErrorMessage } from "@/lib/sharing";
import { calendarSharingErrorMessage, hashShareToken } from "@/lib/calendarSharing";
import useSessionUser from "@/hooks/useSessionUser";
import useSidebar from "@/hooks/useSidebar";
import SharedCalendar from "./SharedCalendar";
import SharePageShell from "./SharePageShell";
import { SidebarToggle } from "./Sidebar";

// A calendar opened from its share link (/share#token)
export default function SharedCalendarPage({ token }) {
  const [permission, setPermission] = useState(null);
  const { user: viewer, error: sessionError } = useSessionUser();
  const signedIn = Boolean(viewer);
  const sidebar = useSidebar();
  const [presenceHash, setPresenceHash] = useState(null);
  const [joinState, setJoinState] = useState("idle"); // idle | saving | saved | error
  const [joinError, setJoinError] = useState("");

  useEffect(() => {
    let active = true;
    hashShareToken(token)
      .then((hash) => { if (active) setPresenceHash(hash); })
      .catch((error) => { if (active) setJoinError(`Could not connect live viewers: ${error.message}`); });
    return () => { active = false; };
  }, [token]);

  const source = useMemo(() => ({
    async load() {
      const { data, error } = await supabase.rpc("get_shared_calendar", { p_token: token });
      if (error) throw error;
      return data;
    },
    async save(taskId, schedule) {
      const { data, error } = await supabase.rpc("save_shared_task", {
        p_token: token,
        p_task_id: taskId,
        p_title: schedule.title,
        p_task_date: schedule.date,
        p_end_date: schedule.endDate,
        p_start_time: schedule.startTime,
        p_end_time: schedule.endTime,
        p_note: schedule.note || null,
      });
      if (error) throw error;
      return data;
    },
    async setCompletion(taskId, completed) {
      const { error } = await supabase.rpc("set_shared_task_completion", {
        p_token: token,
        p_task_id: taskId,
        p_completed: completed,
      });
      if (error) throw error;
    },
    async loadActivity(offset) {
      const { data, error } = await supabase.rpc("get_shared_calendar_activity", {
        p_token: token,
        p_offset: offset,
      });
      if (error) throw new Error(calendarSharingErrorMessage(error));
      return data || [];
    },
  }), [token]);

  const onStatus = useCallback((status, nextPermission) => {
    setPermission(status === "ready" ? nextPermission : null);
  }, []);

  async function saveToList() {
    setJoinState("saving");
    setJoinError("");
    const { error } = await supabase.rpc("join_shared_calendar", { p_token: token });
    if (error) {
      setJoinState("error");
      setJoinError(sharingErrorMessage(error));
    } else {
      setJoinState("saved");
    }
  }

  // Plain links (full page loads) so the dashboard is sure to see the #… part
  const saveControl = permission && (
    signedIn ? (
      joinState === "saved" ? (
        <a className="btn btn-primary btn-inline" href="/dashboard#shared">Saved · Open Shared with me</a>
      ) : (
        <button type="button" className="btn btn-primary btn-inline" onClick={saveToList} disabled={joinState === "saving"}>
          {joinState === "saving" ? "Saving…" : "Save to Shared with me"}
        </button>
      )
    ) : (
      <a className="btn btn-primary btn-inline" href={`/dashboard#join=${token}`}>Sign in to save</a>
    )
  );
  const pageError = joinError || sessionError;

  return (
    <SharePageShell user={viewer} sidebarHidden={sidebar.hidden}>
      <main className="shared-calendar-page">
        <header className="shared-calendar-brand">
          {signedIn && <SidebarToggle hidden={sidebar.hidden} onToggle={sidebar.toggle} />}
          <span>SKIDDIO</span>
          <span>Shared calendar</span>
          {permission && (
            <span className={`shared-calendar-role ${permission === "edit" ? "is-editor" : ""}`}>
              {permission === "edit" ? "Editor access" : "Viewer access"}
            </span>
          )}
        </header>
        {pageError && <p className="shared-calendar-error" role="alert">{pageError}</p>}
        <SharedCalendar
          source={source}
          toolbarExtra={saveControl}
          onStatus={onStatus}
          presenceHash={presenceHash}
          user={viewer}
        />
      </main>
    </SharePageShell>
  );
}
