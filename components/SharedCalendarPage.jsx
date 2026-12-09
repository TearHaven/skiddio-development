"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { sharingErrorMessage } from "@/lib/sharing";
import { calendarSharingErrorMessage, hashShareToken } from "@/lib/calendarSharing";
import SharedCalendar from "./SharedCalendar";

// A calendar opened from its share link (/share#token)
export default function SharedCalendarPage({ token }) {
  const [permission, setPermission] = useState(null);
  const [signedIn, setSignedIn] = useState(false);
  const [viewer, setViewer] = useState(null);
  const [presenceHash, setPresenceHash] = useState(null);
  const [joinState, setJoinState] = useState("idle"); // idle | saving | saved | error
  const [joinError, setJoinError] = useState("");

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) {
        setJoinError(`Could not check your sign-in status: ${error.message}`);
        return;
      }
      const sessionUser = data.session?.user || null;
      setViewer(sessionUser);
      setSignedIn(Boolean(sessionUser));
    });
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

  const saveControl = permission && (
    signedIn ? (
      joinState === "saved" ? (
        <Link className="btn btn-primary btn-inline" href="/dashboard#shared">Saved · Open Shared with me</Link>
      ) : (
        <button type="button" className="btn btn-primary btn-inline" onClick={saveToList} disabled={joinState === "saving"}>
          {joinState === "saving" ? "Saving…" : "Save to Shared with me"}
        </button>
      )
    ) : (
      <Link className="btn btn-primary btn-inline" href={`/dashboard#join=${token}`}>Sign in to save</Link>
    )
  );

  return (
    <main className="shared-calendar-page">
      <header className="shared-calendar-brand">
        <span>SKIDDIO</span>
        <span>Shared calendar</span>
        {permission && (
          <span className={`shared-calendar-role ${permission === "edit" ? "is-editor" : ""}`}>
            {permission === "edit" ? "Editor access" : "Viewer access"}
          </span>
        )}
      </header>
      {joinError && <p className="shared-calendar-error" role="alert">{joinError}</p>}
      <SharedCalendar
        source={source}
        toolbarExtra={saveControl}
        onStatus={onStatus}
        presenceHash={presenceHash}
        user={viewer}
      />
    </main>
  );
}
