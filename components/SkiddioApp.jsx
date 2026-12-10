"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import AutoRescheduler, { describeReschedule, friendlyDay } from "@/lib/rescheduler";
import {
  describeRepeat,
  nextOccurrenceShift,
  normalizeRepeatDays,
  repeatDaysOf,
  rollForwardShift,
  shiftPlacementByDays,
  snapToRepeatDay,
} from "@/lib/recurring";
import {
  addDaysToDate,
  dateString,
  formatScheduleDateRange,
  formatTime,
  localDateString,
  schedulesOverlap,
  taskPlacement,
  toTask,
  validateScheduleRange,
} from "@/lib/tasks";
import useTheme from "@/hooks/useTheme";
import useReminders from "@/hooks/useReminders";
import useNewShares from "@/hooks/useNewShares";
import useSidebar from "@/hooks/useSidebar";
import { forgetThisDevice } from "@/lib/pushClient";
import { laterDate } from "@/lib/notifications";
import AuthCard from "./AuthCard";
import Sidebar from "./Sidebar";
import AppHeader from "./AppHeader";
import BoardView from "./BoardView";
import BoardInsights from "./BoardInsights";
import ProfileView from "./ProfileView";
import SkiddioCalendar from "./SkiddioCalendar";
import NotesView from "./NotesView";
import SettingsView from "./SettingsView";
import SharedView from "./SharedView";
import { applyAccent, presetCss } from "@/lib/appearance";
import { clearDashboardHash, readDashboardHash, sharingErrorMessage } from "@/lib/sharing";
import {
  calendarSharingErrorMessage,
  privateSchedulesMissing,
  privateSchedulesSetupMessage,
  SHARED_CALENDAR_POLL_INTERVAL_MS,
} from "@/lib/calendarSharing";
import TaskEditDialog from "./TaskEditDialog";
import ScheduleDetailsDialog from "./ScheduleDetailsDialog";
import ConflictDialog from "./ConflictDialog";
import DeleteDialog from "./DeleteDialog";
import Toaster from "./Toaster";
import CalendarPresence from "./CalendarPresence";
import CalendarActivityDialog from "./CalendarActivityDialog";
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
  sharedSeenAt: null, // saved on its own when you open Shared with me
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
    sharedSeenAt: row.shared_seen_at ?? null,
  };
}
const MAX_SCHEDULE_DAYS = 7;

function taskDatabaseErrorMessage(error) {
  const message = error?.message || String(error);
  if (privateSchedulesMissing(message)) return privateSchedulesSetupMessage();
  if (/repeat_days/i.test(message) && /(column|schema cache)/i.test(message)) {
    return "The Supabase tasks table needs the repeat-days migration. Run supabase/migrations/20261213_add_repeat_days.sql in the Supabase SQL Editor, then reload the app.";
  }
  if (/(repeat_daily|series_id)/i.test(message) && /(column|schema cache)/i.test(message)) {
    return "The Supabase tasks table needs the repeating-task migrations. Run supabase/migrations/20261208_add_daily_repeat.sql and then 20261213_add_repeat_days.sql in the Supabase SQL Editor, then reload the app.";
  }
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
  const [view, setView] = useState(() => hashIntent.view || (hashIntent.shared || hashIntent.join || hashIntent.joinNote ? "shared" : "board"));
  const sidebar = useSidebar();
  const [notice, setNotice] = useState(null);
  const [backgroundUrl, setBackgroundUrl] = useState(null);
  const [sharedRefresh, setSharedRefresh] = useState(0);
  const [sharedNewSince, setSharedNewSince] = useState(null); // shares newer than this get a "New" label
  const [editingTaskId, setEditingTaskId] = useState(null);
  const [detailsTaskId, setDetailsTaskId] = useState(null);
  const [conflict, setConflict] = useState(null);
  const [calendarFocus, setCalendarFocus] = useState(null);
  const [calendarShareOpen, setCalendarShareOpen] = useState(false);
  const [calendarActivityOpen, setCalendarActivityOpen] = useState(false);
  const [ownerPresenceHash, setOwnerPresenceHash] = useState(null);
  const [ownerPresenceError, setOwnerPresenceError] = useState("");
  const [deleteRequest, setDeleteRequest] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [autoReschedule, setAutoReschedule] = useState(true);
  const [, setClock] = useState(0); // ticks every minute so overdue counts stay current
  const openTaskDetails = useCallback((taskId) => setDetailsTaskId(taskId), []);

  // Always-current copies for async code (so a slow request never reads stale state)
  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const userIdRef = useRef(null);
  const autoRescheduleRef = useRef(true);
  autoRescheduleRef.current = autoReschedule;
  const upkeepRef = useRef(null);
  const upkeepBusy = useRef(false);
  const lastAutoIssue = useRef("");
  const lastUnplaced = useRef("");
  const toastId = useRef(0);
  const loadingTasksRef = useRef(false);
  const ownerDialogEditingRef = useRef(false);
  ownerDialogEditingRef.current = Boolean(editingTaskId || detailsTaskId || deleteRequest || conflict);

  function pushToast(title, detail = "", tone = "success") {
    toastId.current += 1;
    const id = toastId.current;
    setToasts((prev) => [...prev.slice(-3), { id, title, detail, tone }]);
  }
  const dismissToast = (id) => setToasts((prev) => prev.filter((toast) => toast.id !== id));

  const rescheduler = useMemo(() => new AutoRescheduler(settings), [settings]);

  // ---------- notifications ----------
  const signedInUserId = status === "signedIn" ? user?.id : null;
  const newShares = useNewShares({
    userId: signedInUserId,
    email: user?.email,
    savedSeenAt: laterDate(settings.sharedSeenAt, settings.notificationsSeenAt),
  });

  useReminders({
    userId: signedInUserId,
    tasks,
    autoReschedule,
    onReminder: (reminder) => pushToast(reminder.title, reminder.body, "info"),
    onOpenUrl: (url) => {
      const taskId = new URLSearchParams(url.split("#")[1] || "").get("task");
      if (taskId) setDetailsTaskId(taskId);
    },
  });

  // Opening "Shared with me" clears its count; anything shared while it's open shows up there
  const sharedOpen = status === "signedIn" && view === "shared";
  const sharedVisit = useRef(false);
  useEffect(() => {
    if (!sharedOpen) {
      sharedVisit.current = false;
      return;
    }
    if (!sharedVisit.current) {
      sharedVisit.current = true;
      setSharedNewSince(newShares.markSeen());
    } else if (newShares.count > 0) {
      newShares.markSeen();
      setSharedRefresh((n) => n + 1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharedOpen, newShares.count]);

  function openView(next) {
    if (next === "shared" && view === "shared") setSharedRefresh((n) => n + 1);
    setView(next);
  }

  // ---------- data loading ----------
  async function loadTasks(userId) {
    if (loadingTasksRef.current) return;
    loadingTasksRef.current = true;
    try {
      const { data, error } = await supabase
        .from("tasks")
        .select("*")
        .eq("user_id", userId)
        .order("task_date")
        .order("start_time");
      if (error) throw error;
      if (userIdRef.current !== userId) return;
      if (!ownerDialogEditingRef.current) setTasks(data.map(toTask));
    } finally {
      loadingTasksRef.current = false;
    }
  }

  async function loadCalendarActivity(offset) {
    if (!user?.id) throw new Error("Sign in to view calendar activity.");
    const { data, error } = await supabase.rpc("get_calendar_activity", {
      p_owner: user.id,
      p_offset: offset,
    });
    if (error) throw new Error(calendarSharingErrorMessage(error));
    return data || [];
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

    setTimeout(() => upkeepRef.current?.(false), 300);

    // Arrived from a share link or invite: save the calendar / open Shared with me
    if (hashIntent.join) {
      const { error } = await supabase.rpc("join_shared_calendar", { p_token: hashIntent.join });
      if (error) alert(`Could not save the shared calendar: ${sharingErrorMessage(error)}`);
      setSharedRefresh((n) => n + 1);
    }
    if (hashIntent.joinNote) {
      const { error } = await supabase.rpc("join_shared_note", { p_token: hashIntent.joinNote });
      if (error) alert(`Could not save the shared note: ${sharingErrorMessage(error)}`);
      setSharedRefresh((n) => n + 1);
    }
    // Arrived from a reminder notification: open that task
    if (hashIntent.task) setDetailsTaskId(hashIntent.task);
    if (hashIntent.view || hashIntent.shared || hashIntent.join || hashIntent.joinNote || hashIntent.invite || hashIntent.task) clearDashboardHash();
  }

  function deactivateUser() {
    userIdRef.current = null;
    setUser(null);
    setTasks([]);
    setNotice(null);
    setStatus("signedOut");
  }

  useEffect(() => {
    try {
      if (localStorage.getItem("skiddio-auto-reschedule") === "off") setAutoReschedule(false);
    } catch { /* storage unavailable */ }
  }, []);

  // Check for overdue tasks every minute while signed in
  useEffect(() => {
    if (status !== "signedIn") return undefined;
    const run = () => { setClock(Date.now()); upkeepRef.current?.(false); };
    const first = setTimeout(run, 2000);
    const id = setInterval(run, 60000);
    return () => { clearTimeout(first); clearInterval(id); };
  }, [status]);

  useEffect(() => {
    if (status !== "signedIn" || view !== "calendar" || !user?.id) {
      setOwnerPresenceHash(null);
      setOwnerPresenceError("");
      return undefined;
    }

    let active = true;
    let loading = false;
    async function refreshPresenceLink() {
      if (loading || document.hidden) return;
      loading = true;
      try {
        const { data, error } = await supabase
          .from("calendar_shares")
          .select("token_hash")
          .eq("owner_id", user.id)
          .is("revoked_at", null)
          .maybeSingle();
        if (error) throw error;
        if (active) {
          setOwnerPresenceHash(data?.token_hash || null);
          setOwnerPresenceError("");
        }
      } catch (error) {
        if (active) {
          setOwnerPresenceHash(null);
          setOwnerPresenceError(`Live viewers are unavailable: ${calendarSharingErrorMessage(error)}`);
        }
      } finally {
        loading = false;
      }
    }

    refreshPresenceLink();
    const id = setInterval(refreshPresenceLink, 15000);
    function handleVisibilityChange() {
      if (!document.hidden) refreshPresenceLink();
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      active = false;
      clearInterval(id);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [status, view, user?.id]);

  useEffect(() => {
    if (status !== "signedIn") return undefined;
    const userId = userIdRef.current;
    if (!userId) return undefined;

    async function refreshTasks() {
      if (document.hidden) return;
      try {
        await loadTasks(userId);
      } catch (error) {
        setNotice(`Could not refresh calendar changes: ${error.message}`);
      }
    }

    refreshTasks();
    const id = setInterval(refreshTasks, SHARED_CALENDAR_POLL_INTERVAL_MS);
    function handleVisibilityChange() {
      if (!document.hidden) refreshTasks();
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [status]);

  function toggleAutoReschedule() {
    const next = !autoReschedule;
    setAutoReschedule(next);
    autoRescheduleRef.current = next;
    try { localStorage.setItem("skiddio-auto-reschedule", next ? "on" : "off"); } catch { /* ignore */ }
    pushToast(next ? "Auto-reschedule is on" : "Auto-reschedule is off", next ? "Overdue tasks move into free time on their own." : "Use the Rescheduler button to move overdue tasks.", "info");
    if (next) setTimeout(() => upkeepRef.current?.(false), 0);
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
      // Stop this person's reminders from reaching this browser
      await forgetThisDevice().catch(() => {});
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

    // A repeating task starts on the first chosen weekday on or after the date picked
    const repeatDays = normalizeRepeatDays(values.repeatDays);
    if (repeatDays.length) {
      const snapped = snapToRepeatDay(schedule, repeatDays);
      schedule.date = snapped.date;
      schedule.endDate = snapped.endDate;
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
          ...(repeatDays.length ? { repeat_daily: true, repeat_days: repeatDays, series_id: crypto.randomUUID() } : {}),
          ...(values.isPrivate ? { is_private: true } : {}),
        })
        .select()
        .single();
      if (error) throw error;
      if (userIdRef.current !== userId) return false;
      setTasks((prev) => [...prev, toTask(data)]);
      pushToast(
        `Task added: ${schedule.title.trim()}`,
        `${formatScheduleDateRange(schedule.date, schedule.endDate)} · ${formatTime(schedule.startTime)}–${formatTime(schedule.endTime)}${repeatDays.length ? ` · repeats ${describeRepeat(repeatDays)}` : ""}${values.isPrivate ? " · private" : ""}`,
      );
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
      return;
    }

    if (task.repeatDaily && task.seriesId) {
      try {
        await syncEveryday(task, completed, userId);
      } catch (error) {
        if (userIdRef.current === userId) pushToast("Couldn't update the repeat", taskDatabaseErrorMessage(error), "error");
      }
    }
  }

  // Everyday tasks keep exactly one open occurrence: finishing one creates the next,
  // and un-finishing one removes the later one that was created for it.
  async function syncEveryday(task, completed, userId) {
    const open = (item) => item.seriesId === task.seriesId && !item.completed && item.id !== task.id;
    if (completed) {
      if (tasksRef.current.some(open)) return;
      const created = await createNextOccurrence(task, userId);
      if (userIdRef.current !== userId) return;
      setTasks((prev) => [...prev, created]);
      const placement = taskPlacement(created);
      pushToast("Next one scheduled", `${task.title}: ${formatScheduleDateRange(placement.date, placement.endDate)} · ${formatTime(created.startTime)}`, "info");
    } else {
      const later = tasksRef.current.filter((item) => open(item) && item.repeatDaily && dateString(item.date) > dateString(task.date));
      if (!later.length) return;
      const { error } = await supabase.from("tasks").delete().in("id", later.map((item) => item.id)).eq("user_id", userId);
      if (error) throw error;
      const gone = new Set(later.map((item) => item.id));
      if (userIdRef.current === userId) setTasks((prev) => prev.filter((item) => !gone.has(item.id)));
    }
  }

  async function createNextOccurrence(task, userId) {
    const placement = shiftPlacementByDays(task, nextOccurrenceShift(task));
    const { data, error } = await supabase
      .from("tasks")
      .insert({
        user_id: userId,
        title: task.title,
        start_time: placement.startTime,
        end_time: placement.endTime,
        task_date: placement.date,
        end_date: placement.endDate,
        note: task.note || "",
        repeat_daily: true,
        repeat_days: repeatDaysOf(task),
        series_id: task.seriesId,
        ...(task.isPrivate ? { is_private: true } : {}),
      })
      .select()
      .single();
    if (error) throw error;
    return toTask(data);
  }

  // ---------- delete ----------
  function requestDelete(task) {
    setDetailsTaskId(null);
    setEditingTaskId(null);
    setDeleteRequest({ task });
  }

  async function answerDelete(scope) {
    const request = deleteRequest;
    if (!scope || !request) {
      setDeleteRequest(null);
      return;
    }
    const userId = userIdRef.current;
    const task = request.task;
    if (!userId) return;

    try {
      if (scope === "series" && task.seriesId) {
        const { error } = await supabase.from("tasks").delete().eq("series_id", task.seriesId).eq("user_id", userId);
        if (error) throw error;
        if (userIdRef.current !== userId) return;
        setTasks((prev) => prev.filter((item) => item.seriesId !== task.seriesId));
        pushToast("Task deleted", `“${task.title}” and all of its repeats were removed.`);
      } else {
        const { data, error } = await supabase
          .from("tasks")
          .delete()
          .eq("id", task.id)
          .eq("user_id", userId)
          .select("id")
          .maybeSingle();
        if (error || !data) throw error || new Error("The task was not found for this account.");
        if (userIdRef.current !== userId) return;
        setTasks((prev) => prev.filter((item) => item.id !== task.id));
        pushToast("Task deleted", `“${task.title}” was removed.`);
        // Deleting just this one keeps an everyday task going
        if (task.repeatDaily && task.seriesId && !task.completed
          && !tasksRef.current.some((item) => item.seriesId === task.seriesId && !item.completed && item.id !== task.id)) {
          const created = await createNextOccurrence(task, userId);
          if (userIdRef.current === userId) setTasks((prev) => [...prev, created]);
        }
      }
      setDeleteRequest(null);
    } catch (error) {
      pushToast("Could not delete task", taskDatabaseErrorMessage(error), "error");
    }
  }

  async function saveTaskEdit(task, values) {
    const userId = userIdRef.current;
    if (!userId) return;

    const schedule = { ...values, endDate: values.endDate || values.date };

    // Which weekdays it repeats on (none = doesn't repeat). Only snap the date when the choice changed,
    // so editing a repeating task you moved by hand never moves it back.
    const repeatDays = values.repeatDays === undefined ? repeatDaysOf(task) : normalizeRepeatDays(values.repeatDays);
    const repeatDaily = repeatDays.length > 0;
    const repeatChanged = repeatDays.join() !== repeatDaysOf(task).join();
    if (repeatChanged && repeatDaily && schedule.date) {
      const snapped = snapToRepeatDay(schedule, repeatDays);
      schedule.date = snapped.date;
      schedule.endDate = snapped.endDate;
    }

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

    const seriesId = repeatDaily ? (task.seriesId || crypto.randomUUID()) : task.seriesId;
    const isPrivate = values.isPrivate === undefined ? Boolean(task.isPrivate) : Boolean(values.isPrivate);
    const privacyChanged = isPrivate !== Boolean(task.isPrivate);
    const { data, error } = await supabase
      .from("tasks")
      .update({
        title: schedule.title,
        task_date: schedule.date,
        end_date: schedule.endDate,
        start_time: schedule.startTime,
        end_time: schedule.endTime,
        note: schedule.note,
        ...(repeatChanged ? { repeat_daily: repeatDaily, repeat_days: repeatDaily ? repeatDays : null, series_id: seriesId || null } : {}),
        ...(privacyChanged ? { is_private: isPrivate } : {}),
      })
      .eq("id", task.id)
      .eq("user_id", userId)
      .select("id")
      .maybeSingle();
    if (error || !data) throw new Error(error ? taskDatabaseErrorMessage(error) : "The task was not found for this account.");

    // An everyday task's other days follow it: private or not
    let seriesPrivacy = null;
    if (privacyChanged && task.seriesId) {
      const { error: seriesError } = await supabase
        .from("tasks")
        .update({ is_private: isPrivate })
        .eq("series_id", task.seriesId)
        .eq("user_id", userId);
      if (seriesError) pushToast("Couldn't update its other days", taskDatabaseErrorMessage(seriesError), "error");
      else seriesPrivacy = task.seriesId;
    }
    if (userIdRef.current !== userId) return;

    setTasks((prev) => prev.map((t) => {
      if (t.id === task.id) {
        return {
          ...t,
          title: schedule.title,
          date: `${schedule.date}T00:00:00`,
          endDate: `${schedule.endDate}T00:00:00`,
          startTime: schedule.startTime,
          endTime: schedule.endTime,
          note: schedule.note,
          repeatDaily,
          repeatDays,
          seriesId: seriesId || null,
          isPrivate,
        };
      }
      return seriesPrivacy && t.seriesId === seriesPrivacy ? { ...t, isPrivate } : t;
    }));
    pushToast(
      "Task updated",
      privacyChanged
        ? `${schedule.title} · ${isPrivate ? "now private" : "no longer private"}`
        : schedule.title,
    );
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
  // Runs on its own every minute (when Auto is on) and whenever the Rescheduler button is pressed.
  //  1. a missed repeating task rolls to its next chosen weekday, at the same time
  //  2. every other overdue task moves into the earliest free gap in working hours
  async function runUpkeep(manual = false) {
    const userId = userIdRef.current;
    if (!userId || upkeepBusy.current) return;
    if (!manual && !autoRescheduleRef.current) return;
    upkeepBusy.current = true;

    const now = new Date();
    const engine = new AutoRescheduler(settingsRef.current);
    const today = localDateString(now);
    let snapshot = tasksRef.current;
    const saved = new Map();
    let rolledCount = 0;

    const fail = (message) => {
      if (manual) {
        alert(`Could not save rescheduled tasks: ${message}`);
        setNotice("Rescheduling failed; task changes could not be saved.");
      } else if (lastAutoIssue.current !== message) {
        pushToast("Auto-reschedule couldn't save", message, "error");
      }
      lastAutoIssue.current = message;
    };

    try {
      // 1. Everyday tasks that were missed
      for (const task of snapshot) {
        const shift = rollForwardShift(task, now);
        if (!shift) continue;
        const placement = shiftPlacementByDays(task, shift);
        const reason = `Missed. Moved to ${friendlyDay(placement.date, today)} at ${formatTime(placement.startTime)}`;
        const { data, error } = await supabase
          .from("tasks")
          .update({
            task_date: placement.date,
            end_date: placement.endDate,
            is_rescheduled: true,
            reschedule_reason: reason,
          })
          .eq("id", task.id)
          .eq("user_id", userId)
          .select("id")
          .maybeSingle();
        if (error || !data) throw new Error(taskDatabaseErrorMessage(error || new Error("A task was not found for this account.")));
        saved.set(task.id, {
          ...task,
          date: `${placement.date}T00:00:00`,
          endDate: `${placement.endDate}T00:00:00`,
          isRescheduled: true,
          rescheduleReason: reason,
        });
        rolledCount += 1;
      }
      if (saved.size) snapshot = snapshot.map((task) => saved.get(task.id) || task);

      // 2. Everything else that is overdue
      const result = engine.rescheduleOverdueTasks(snapshot, now);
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

      if (userIdRef.current !== userId) return;
      if (saved.size) setTasks((prev) => prev.map((task) => saved.get(task.id) || task));
      lastAutoIssue.current = "";

      const summary = [
        rolledCount ? `${rolledCount} repeating task${rolledCount === 1 ? "" : "s"} moved to the next day.` : "",
        result.moved.length || result.unplaced.length ? describeReschedule(result, engine.searchDays) : "",
      ].filter(Boolean).join(" ");

      if (manual) {
        setNotice(summary || "Nothing is overdue. You're on track!");
      } else {
        if (rolledCount || result.moved.length) {
          pushToast("Auto-rescheduled", summary, "info");
        }
        // Tasks that don't fit are retried every minute, but only announced when that set changes
        const unplacedKey = result.unplaced.map((task) => task.id).sort().join(",");
        if (unplacedKey && unplacedKey !== lastUnplaced.current) {
          pushToast("Some tasks don't fit", describeReschedule({ moved: [], unplaced: result.unplaced }, engine.searchDays), "error");
        }
        lastUnplaced.current = unplacedKey;
      }
    } catch (error) {
      if (userIdRef.current !== userId) return;
      if (saved.size) setTasks((prev) => prev.map((task) => saved.get(task.id) || task));
      fail(error.message);
    } finally {
      upkeepBusy.current = false;
    }
  }
  upkeepRef.current = runUpkeep;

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
        joining={hashIntent.joinNote ? "note" : hashIntent.join ? "calendar" : ""}
      />
    );
  }

  const overdueTasks = rescheduler.getOverdueTasks(tasks);
  const overdueCount = overdueTasks.length;
  const editingTask = tasks.find((task) => task.id === editingTaskId) || null;
  // Compared as text: ids from a notification link (#task=28) arrive as strings
  const detailsTask = detailsTaskId == null ? null : tasks.find((task) => String(task.id) === String(detailsTaskId)) || null;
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
          onReschedule={() => runUpkeep(true)}
          autoReschedule={autoReschedule}
          onToggleAuto={toggleAutoReschedule}
          onOpenProfile={() => setView("profile")}
          sidebarHidden={sidebar.hidden}
          onToggleSidebar={sidebar.toggle}
          notifications={{
            tasks,
            overdueTasks,
            savedSeenAt: settings.notificationsSeenAt,
            onOpenBoard: () => setView("board"),
            onOpenTask: openTaskDetails,
            onOpenSettings: () => setView("settings"),
          }}
        />

        <div className="dashboard-wrapper">
          <Sidebar
            view={view}
            onViewChange={openView}
            onLogout={handleLogout}
            badges={{ shared: newShares.count }}
            hidden={sidebar.hidden}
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

          {view === "board" && <BoardInsights tasks={tasks} onOpenTask={setDetailsTaskId} />}

          <div className={view === "board" ? "board-wrap" : "hidden"}>
            <BoardView
              tasks={tasks}
              onAddTask={addTask}
              onToggleTask={updateTaskCompletion}
              onOpenTask={setDetailsTaskId}
              onDeleteTask={requestDelete}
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
              onActivity={() => setCalendarActivityOpen(true)}
              presence={<CalendarPresence shareHash={ownerPresenceHash} user={user} loadError={ownerPresenceError} />}
            />
          </div>

          <NotesView key={user.id} userId={user.id} user={user} active={view === "notes"} />

          <SharedView
            key={`shared-${user.id}`}
            user={user}
            active={view === "shared"}
            refreshKey={sharedRefresh}
            newSince={sharedNewSince}
            initialTab={hashIntent.joinNote ? "notes" : "calendars"}
          />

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


      <TaskEditDialog task={editingTask} onSave={saveTaskEdit} onDelete={requestDelete} onClose={() => setEditingTaskId(null)} allowPrivate />
      <ScheduleDetailsDialog
        task={detailsTask}
        onClose={() => setDetailsTaskId(null)}
        onEdit={(task) => { setDetailsTaskId(null); setEditingTaskId(task.id); }}
        onToggleComplete={updateTaskCompletion}
        onDelete={requestDelete}
      />
      {calendarShareOpen && (
        <CalendarShareDialog user={user} onClose={() => setCalendarShareOpen(false)} />
      )}
      <CalendarActivityDialog
        open={calendarActivityOpen}
        onClose={() => setCalendarActivityOpen(false)}
        loadActivity={loadCalendarActivity}
      />
      <ConflictDialog request={conflict} onChoice={answerConflict} />
      <DeleteDialog request={deleteRequest} onChoice={answerDelete} />
      <Toaster toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}
