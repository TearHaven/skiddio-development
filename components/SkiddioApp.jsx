"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import AutoRescheduler, { describeReschedule } from "@/lib/rescheduler";
import {
  addDaysToDate,
  dateString,
  schedulesOverlap,
  taskPlacement,
  toTask,
  validateScheduleRange,
} from "@/lib/tasks";
import useTheme from "@/hooks/useTheme";
import AuthCard from "./AuthCard";
import Sidebar from "./Sidebar";
import AppHeader from "./AppHeader";
import BoardView from "./BoardView";
import ProfileView from "./ProfileView";
import SkiddioCalendar from "./SkiddioCalendar";
import NotesView from "./NotesView";
import SettingsView from "./SettingsView";
import SharedView from "./SharedView";
import { applyAccent, presetCss } from "@/lib/appearance";
import { clearDashboardHash, readDashboardHash, sharingErrorMessage } from "@/lib/sharing";
import TaskEditDialog from "./TaskEditDialog";
import ScheduleDetailsDialog from "./ScheduleDetailsDialog";
import ConflictDialog from "./ConflictDialog";
import CalendarShareDialog from "./CalendarShareDialog";

const DEFAULT_SETTINGS = {
  dayStart: "08:00",
  dayEnd: "18:00",
  bufferMinutes: 15,
  theme: null, // null = not stored yet; keep whatever this browser uses
  accentColor: "#2563eb",
  backgroundPreset: null,
  backgroundPath: null,
  backgroundBlur: 0,
  backgroundDim: 35,
  notificationsSeenAt: null, // saved on its own by the bell, not by saveSettings
};
const VIEW_TITLES = {
  board: "My Board",
  calendar: "Calendar",
  notes: "Notes",
  shared: "Shared with me",
  profile: "Profile",
  settings: "Settings",
};
const SETTINGS_COLUMNS = {
  dayStart: "day_start",
  dayEnd: "day_end",
  bufferMinutes: "buffer_minutes",
  theme: "theme",
  accentColor: "accent_color",
  backgroundPreset: "background_preset",
  backgroundPath: "background_path",
  backgroundBlur: "background_blur",
  backgroundDim: "background_dim",
};
const PREFERENCES_MIGRATION = "supabase/migrations/20261207_add_preferences_and_sharing.sql";

function settingsFromRow(row) {
  if (!row) return DEFAULT_SETTINGS;
  return {
    dayStart: row.day_start.slice(0, 5),
    dayEnd: row.day_end.slice(0, 5),
    bufferMinutes: row.buffer_minutes,
    theme: row.theme ?? null,
    accentColor: row.accent_color || DEFAULT_SETTINGS.accentColor,
    backgroundPreset: row.background_preset ?? null,
    backgroundPath: row.background_path ?? null,
    backgroundBlur: row.background_blur ?? DEFAULT_SETTINGS.backgroundBlur,
    backgroundDim: row.background_dim ?? DEFAULT_SETTINGS.backgroundDim,
    notificationsSeenAt: row.notifications_seen_at ?? null,
  };
}
const MAX_SCHEDULE_DAYS = 7;

function taskDatabaseErrorMessage(error) {
  const message = error?.message || String(error);
  if (/end_date/i.test(message) && /(column|schema cache)/i.test(message)) {
    return "The Supabase tasks table needs the schedule migration. Run supabase/migrations/20261114_add_task_end_date.sql in the Supabase SQL Editor, then reload the app.";
  }
  return message;
}

export default function SkiddioApp() {
  const { theme, preference: themePreference, setPreference: setThemePreference, toggleTheme } = useTheme();

  const [status, setStatus] = useState("loading"); // loading | signedOut | signedIn
  const [sessionError, setSessionError] = useState("");
  const [user, setUser] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [hashIntent] = useState(() => readDashboardHash());
  const [view, setView] = useState(() => (hashIntent.shared || hashIntent.join ? "shared" : "board"));
  const [notice, setNotice] = useState(null);
  const [backgroundUrl, setBackgroundUrl] = useState(null);
  const [sharedRefresh, setSharedRefresh] = useState(0);
  const [editingTaskId, setEditingTaskId] = useState(null);
  const [detailsTaskId, setDetailsTaskId] = useState(null);
  const [conflict, setConflict] = useState(null);
  const [calendarFocus, setCalendarFocus] = useState(null);
  const [calendarShareOpen, setCalendarShareOpen] = useState(false);
  const openTaskDetails = useCallback((taskId) => setDetailsTaskId(taskId), []);

  // Always-current copies for async code (so a slow request never reads stale state)
  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const userIdRef = useRef(null);

  const rescheduler = useMemo(() => new AutoRescheduler(settings), [settings]);

  // ---------- data loading ----------
  async function loadTasks(userId) {
    const { data, error } = await supabase
      .from("tasks")
      .select("*")
      .eq("user_id", userId)
      .order("task_date")
      .order("start_time");
    if (error) throw error;
    if (userIdRef.current !== userId) return;
    setTasks(data.map(toTask));
  }

  async function loadSettings(userId) {
    const { data, error } = await supabase
      .from("user_settings")
      .select("*")
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw error;
    if (userIdRef.current !== userId) return;

    const next = settingsFromRow(data);
    setSettings(next);
    // Your saved look follows you to every device
    if (next.theme) setThemePreference(next.theme);
    applyAccent(next.accentColor);
  }

  // Save some settings. `localOnly` previews a change (like a slider moving) without storing it.
  async function saveSettings(patch, { localOnly = false } = {}) {
    const next = { ...settingsRef.current, ...patch };
    settingsRef.current = next;
    setSettings(next);
    if ("accentColor" in patch) applyAccent(next.accentColor);
    if (localOnly) return;

    const userId = userIdRef.current;
    const row = { user_id: userId, updated_at: new Date().toISOString() };
    for (const [key, column] of Object.entries(SETTINGS_COLUMNS)) {
      if (key === "theme" && !next.theme) continue;
      row[column] = next[key];
    }
    const { error } = await supabase.from("user_settings").upsert(row);
    if (error) {
      if (/(theme|accent_color|background_)/i.test(error.message) && /(column|schema cache)/i.test(error.message)) {
        throw new Error(`Preferences aren't set up in Supabase yet. Run ${PREFERENCES_MIGRATION} in the Supabase SQL Editor.`);
      }
      throw error;
    }
  }

  function changeTheme(preference) {
    setThemePreference(preference);
    setSettings((prev) => ({ ...prev, theme: preference }));
  }

  // Signed link for an uploaded background picture
  useEffect(() => {
    let cancelled = false;
    const path = settings.backgroundPath;
    if (!path) {
      setBackgroundUrl(null);
      return undefined;
    }
    supabase.storage.from("user-backgrounds").createSignedUrl(path, 60 * 60 * 24 * 7).then(({ data }) => {
      if (!cancelled) setBackgroundUrl(data?.signedUrl || null);
    });
    return () => { cancelled = true; };
  }, [settings.backgroundPath]);

  async function activateUser(nextUser) {
    if (userIdRef.current === nextUser.id) return;
    userIdRef.current = nextUser.id;
    setUser(nextUser);
    setTasks([]);
    setNotice(null);
    setStatus("signedIn");

    try {
      await Promise.all([loadTasks(nextUser.id), loadSettings(nextUser.id)]);
    } catch (error) {
      if (userIdRef.current === nextUser.id) alert(`Could not load your Supabase data: ${error.message}`);
    }

    // Arrived from a share link or invite: save the calendar / open Shared with me
    if (hashIntent.join) {
      const { error } = await supabase.rpc("join_shared_calendar", { p_token: hashIntent.join });
      if (error) alert(`Could not save the shared calendar: ${sharingErrorMessage(error)}`);
      setSharedRefresh((n) => n + 1);
    }
    if (hashIntent.shared || hashIntent.join || hashIntent.invite) clearDashboardHash();
  }

  function deactivateUser() {
    userIdRef.current = null;
    setUser(null);
    setTasks([]);
    setNotice(null);
    setStatus("signedOut");
  }

  // ---------- session ----------
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") {
        deactivateUser();
        return;
      }
      if (session?.user) {
        // Defer so we never call Supabase from inside its own auth callback
        setTimeout(() => {
          activateUser(session.user).catch((error) => alert(`Could not load your Supabase data: ${error.message}`));
        }, 0);
      }
    });

    supabase.auth.getSession()
      .then(({ data, error }) => {
        if (error) {
          setSessionError(`Could not restore your session: ${error.message}`);
          setStatus("signedOut");
        } else if (data.session?.user) {
          return activateUser(data.session.user);
        } else {
          setStatus("signedOut");
        }
      })
      .catch((error) => {
        setSessionError(`Could not restore your session: ${error.message}`);
        setStatus("signedOut");
      });

    return () => subscription.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleLogout() {
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      deactivateUser();
    } catch (error) {
      alert(`Could not sign out: ${error.message}`);
    }
  }

  // ---------- tasks ----------
  function requestScheduleConfirmation(request) {
    return new Promise((resolve) => setConflict({ ...request, resolve }));
  }

  async function addTask(values) {
    const userId = userIdRef.current;
    if (!userId) return false;

    const schedule = { ...values, endDate: values.endDate || values.date };
    if (typeof schedule.title !== "string" || !schedule.title.trim()) return "Enter a task title.";
    if (!schedule.date || !schedule.endDate || !schedule.startTime || !schedule.endTime) {
      return "Choose start and end dates and times.";
    }

    if (schedule.endDate === schedule.date && schedule.endTime <= schedule.startTime) {
      const endDate = addDaysToDate(schedule.date, 1);
      const confirmed = await requestScheduleConfirmation({ type: "overnight", schedule, endDate });
      if (!confirmed) return false;
      schedule.endDate = endDate;
    }

    const validationError = validateScheduleRange(schedule, MAX_SCHEDULE_DAYS);
    if (validationError) return validationError;

    const overlaps = tasksRef.current.filter((task) => schedulesOverlap(schedule, task));
    if (overlaps.length) {
      const confirmed = await requestScheduleConfirmation({ type: "overlap", schedule, overlaps });
      if (!confirmed) return false;
    }

    try {
      const { data, error } = await supabase
        .from("tasks")
        .insert({
          user_id: userId,
          title: schedule.title.trim(),
          start_time: schedule.startTime,
          end_time: schedule.endTime,
          task_date: schedule.date,
          end_date: schedule.endDate,
          note: schedule.note,
        })
        .select()
        .single();
      if (error) throw error;
      if (userIdRef.current !== userId) return false;
      setTasks((prev) => [...prev, toTask(data)]);
      return true;
    } catch (error) {
      alert(`Could not add task: ${taskDatabaseErrorMessage(error)}`);
      return false;
    }
  }

  async function updateTaskCompletion(evt, completed) {
    const userId = userIdRef.current;
    if (!userId) return;
    const task = tasksRef.current.find((item) => String(item.id) === String(evt.id));
    if (!task || task.completed === completed) return;

    const previousValue = task.completed;
    const setCompleted = (value) => setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, completed: value } : t)));
    setCompleted(completed);

    try {
      const { data, error } = await supabase
        .from("tasks")
        .update({ completed })
        .eq("id", task.id)
        .eq("user_id", userId)
        .select("id")
        .maybeSingle();
      if (error || !data) throw new Error(taskDatabaseErrorMessage(error || new Error("The task was not found for this account.")));
    } catch (error) {
      if (userIdRef.current !== userId) return;
      setCompleted(previousValue);
      alert(`Could not update task: ${error.message}`);
    }
  }

  async function saveTaskEdit(task, values) {
    const userId = userIdRef.current;
    if (!userId) return;

    const schedule = { ...values, endDate: values.endDate || values.date };
    if (schedule.endDate === schedule.date && schedule.endTime <= schedule.startTime) {
      const endDate = addDaysToDate(schedule.date, 1);
      const confirmed = await requestScheduleConfirmation({ type: "overnight", schedule, endDate });
      if (!confirmed) return false;
      schedule.endDate = endDate;
    }

    const validationError = validateScheduleRange(schedule, MAX_SCHEDULE_DAYS);
    if (validationError) throw new Error(validationError);

    const overlaps = tasksRef.current.filter((item) =>
      String(item.id) !== String(task.id) && schedulesOverlap(schedule, item));
    if (overlaps.length) {
      const confirmed = await requestScheduleConfirmation({ type: "overlap", schedule, overlaps });
      if (!confirmed) return false;
    }

    const { data, error } = await supabase
      .from("tasks")
      .update({
        title: schedule.title,
        task_date: schedule.date,
        end_date: schedule.endDate,
        start_time: schedule.startTime,
        end_time: schedule.endTime,
        note: schedule.note,
      })
      .eq("id", task.id)
      .eq("user_id", userId)
      .select("id")
      .maybeSingle();
    if (error || !data) throw new Error(error?.message || "The task was not found for this account.");
    if (userIdRef.current !== userId) return;

    setTasks((prev) => prev.map((t) => (t.id === task.id
      ? {
        ...t,
        title: schedule.title,
        date: `${schedule.date}T00:00:00`,
        endDate: `${schedule.endDate}T00:00:00`,
        startTime: schedule.startTime,
        endTime: schedule.endTime,
        note: schedule.note,
      }
      : t)));
    setCalendarFocus(new Date(`${schedule.date}T00:00:00`));
    setEditingTaskId(null);
    return true;
  }

  // ---------- calendar drag & drop ----------
  function answerConflict(choice) {
    conflict?.resolve(choice);
    setConflict(null);
  }

  async function updateTaskPlacement(task, placement, userId) {
    const { data, error } = await supabase
      .from("tasks")
      .update({
        task_date: placement.date,
        end_date: placement.endDate,
        start_time: placement.startTime,
        end_time: placement.endTime,
      })
      .eq("id", task.id)
      .eq("user_id", userId)
      .select("id")
      .maybeSingle();
    if (error || !data) throw new Error(taskDatabaseErrorMessage(error || new Error("A task was not found for this account.")));
  }

  async function handleScheduleDrop(evt, placement) {
    const userId = userIdRef.current;
    if (!userId) return;

    const current = tasksRef.current;
    const moving = current.find((task) => String(task.id) === String(evt.id));
    if (!moving) return;

    const validationError = validateScheduleRange(placement, MAX_SCHEDULE_DAYS);
    if (validationError) {
      alert(validationError);
      return;
    }

    const overlaps = current.filter((task) =>
      String(task.id) !== String(moving.id) && schedulesOverlap(placement, task));
    if (overlaps.length) {
      const confirmed = await requestScheduleConfirmation({
        type: "overlap",
        schedule: { ...placement, title: moving.title },
        overlaps,
      });
      if (!confirmed) return;
    }

    try {
      await updateTaskPlacement(moving, placement, userId);

      if (userIdRef.current !== userId) return;

      setTasks((prev) => prev.map((t) => (t.id === moving.id
        ? {
          ...t,
          date: `${placement.date}T00:00:00`,
          endDate: `${placement.endDate}T00:00:00`,
          startTime: placement.startTime,
          endTime: placement.endTime,
        }
        : t)));
    } catch (error) {
      if (userIdRef.current === userId) alert(`Could not move schedule: ${taskDatabaseErrorMessage(error)}`);
    }
  }

  // ---------- rescheduler ----------
  async function reschedule() {
    const userId = userIdRef.current;
    if (!userId) return;

    const result = rescheduler.rescheduleOverdueTasks(tasksRef.current);
    const saved = new Map();

    try {
      // Save each moved task; stop at the first failure and keep what already saved
      for (const { to: task } of result.moved) {
        const { data, error } = await supabase
          .from("tasks")
          .update({
            task_date: dateString(task.date),
            end_date: dateString(task.endDate),
            start_time: task.startTime,
            end_time: task.endTime,
            is_rescheduled: true,
            reschedule_reason: task.rescheduleReason,
          })
          .eq("id", task.id)
          .eq("user_id", userId)
          .select("id")
          .maybeSingle();
        if (error || !data) throw new Error(taskDatabaseErrorMessage(error || new Error("A task was not found for this account.")));
        saved.set(task.id, task);
      }
    } catch (error) {
      if (userIdRef.current !== userId) return;
      if (saved.size) setTasks((prev) => prev.map((task) => saved.get(task.id) || task));
      alert(`Could not save rescheduled tasks: ${error.message}`);
      setNotice(saved.size
        ? `Moved ${saved.size} task(s), but the rest couldn't be saved. Try again.`
        : "Rescheduling failed; task changes could not be saved.");
      return;
    }

    if (userIdRef.current !== userId) return;
    if (saved.size) setTasks((prev) => prev.map((task) => saved.get(task.id) || task));
    setNotice(describeReschedule(result, rescheduler.searchDays));
  }

  // ---------- render ----------
  if (status === "loading") return null;

  if (status === "signedOut") {
    return (
      <AuthCard
        theme={theme}
        onToggleTheme={toggleTheme}
        onSignedIn={activateUser}
        initialError={sessionError}
        inviteEmail={hashIntent.invite}
        joining={Boolean(hashIntent.join)}
      />
    );
  }

  const overdueTasks = rescheduler.getOverdueTasks(tasks);
  const overdueCount = overdueTasks.length;
  const editingTask = tasks.find((task) => task.id === editingTaskId) || null;
  const detailsTask = tasks.find((task) => task.id === detailsTaskId) || null;
  const doneCount = tasks.filter((task) => task.completed).length;
  const backdrop = settings.backgroundPath
    ? (backgroundUrl ? `center / cover no-repeat url("${backgroundUrl}")` : null)
    : presetCss(settings.backgroundPreset);

  return (
    <>
      <div className={`app-shell ${backdrop ? "has-backdrop" : ""}`}>
        {backdrop && (
          <div className="app-backdrop" aria-hidden="true">
            <div className="app-backdrop-image" style={{ background: backdrop, filter: settings.backgroundBlur ? `blur(${settings.backgroundBlur}px)` : undefined }} />
            <div className="app-backdrop-dim" style={{ opacity: settings.backgroundDim / 100 }} />
          </div>
        )}
        <AppHeader
          user={user}
          onReschedule={reschedule}
          onOpenProfile={() => setView("profile")}
          notifications={{
            tasks,
            overdueTasks,
            savedSeenAt: settings.notificationsSeenAt,
            onOpenShared: () => { setView("shared"); setSharedRefresh((n) => n + 1); },
            onOpenBoard: () => setView("board"),
            onOpenTask: openTaskDetails,
          }}
        />

        <div className="dashboard-wrapper">
          <Sidebar
            view={view}
            onViewChange={setView}
            onLogout={handleLogout}
          />

        <main className={`main-content ${view === "board" ? "is-board" : ""}`}>
          <header className="top-bar">
            <h2>{VIEW_TITLES[view]}</h2>
            {view === "board" && (
              <div className="board-stats">
                <span><strong>{tasks.length}</strong> tasks</span>
                <span><strong>{doneCount}</strong> done</span>
                <span className={overdueCount ? "is-alert" : ""}><strong>{overdueCount}</strong> need rescheduling</span>
              </div>
            )}
          </header>

          {notice && view === "board" && (
            <div className="board-notice" role="status">
              <span>{notice}</span>
              <button type="button" className="icon-button" onClick={() => setNotice(null)} aria-label="Dismiss">×</button>
            </div>
          )}

          <div className={view === "board" ? "board-wrap" : "hidden"}>
            <BoardView
              tasks={tasks}
              onAddTask={addTask}
              onToggleTask={updateTaskCompletion}
              onOpenTask={setDetailsTaskId}
            />
          </div>

          {/* Kept mounted (just hidden) so each view remembers where you left off */}
          <div className={`card ${view === "calendar" ? "" : "hidden"}`}>
            <SkiddioCalendar
              events={tasks}
              focusDate={calendarFocus}
              onEventClick={(evt) => setDetailsTaskId(evt.id)}
              onEventEdit={(evt) => setEditingTaskId(evt.id)}
              onEventToggle={updateTaskCompletion}
              onEventDrop={handleScheduleDrop}
              onShare={() => setCalendarShareOpen(true)}
            />
          </div>

          <NotesView key={user.id} userId={user.id} user={user} active={view === "notes"} />

          <SharedView key={`shared-${user.id}`} user={user} active={view === "shared"} refreshKey={sharedRefresh} />

          {view === "settings" && (
            <SettingsView
              user={user}
              onUserUpdated={setUser}
              userId={user.id}
              settings={settings}
              themePreference={themePreference}
              backgroundUrl={backgroundUrl}
              onThemeChange={changeTheme}
              onSave={saveSettings}
              onOpenProfile={() => setView("profile")}
            />
          )}

          {view === "profile" && (
            <ProfileView user={user} settings={settings} onSettingsSaved={setSettings} onUserUpdated={setUser} />
          )}
        </main>
        </div>
      </div>


      <TaskEditDialog task={editingTask} onSave={saveTaskEdit} onClose={() => setEditingTaskId(null)} />
      <ScheduleDetailsDialog
        task={detailsTask}
        onClose={() => setDetailsTaskId(null)}
        onEdit={(task) => { setDetailsTaskId(null); setEditingTaskId(task.id); }}
        onToggleComplete={updateTaskCompletion}
      />
      {calendarShareOpen && (
        <CalendarShareDialog user={user} onClose={() => setCalendarShareOpen(false)} />
      )}
      <ConflictDialog request={conflict} onChoice={answerConflict} />
    </>
  );
}
