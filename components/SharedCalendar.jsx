"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  addDaysToDate,
  dateString,
  localDateString,
  schedulesOverlap,
  toTask,
  validateScheduleRange,
} from "@/lib/tasks";
import { calendarSharingErrorMessage, SHARED_CALENDAR_POLL_INTERVAL_MS } from "@/lib/calendarSharing";
import SkiddioCalendar from "./SkiddioCalendar";
import CalendarPresence from "./CalendarPresence";
import CalendarActivityDialog from "./CalendarActivityDialog";
import TaskEditDialog from "./TaskEditDialog";
import ScheduleDetailsDialog from "./ScheduleDetailsDialog";
import ConflictDialog from "./ConflictDialog";

// Someone else's calendar. `source` decides how it's reached (share link or membership):
//   load()                       -> { permission, events: rows[] } | null (no access)
//   save(taskId | null, schedule) -> saved row
//   setCompletion(taskId, done)   -> void
export default function SharedCalendar({ source, title = "Calendar", toolbarExtra = null, onStatus, presenceHash = null, user = null }) {
  const [status, setStatus] = useState("loading");
  const [tasks, setTasks] = useState([]);
  const [permission, setPermission] = useState("view");
  const [pageError, setPageError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [editingTaskId, setEditingTaskId] = useState(null);
  const [creatingDate, setCreatingDate] = useState("");
  const [detailsTaskId, setDetailsTaskId] = useState(null);
  const [conflict, setConflict] = useState(null);
  const [calendarFocus, setCalendarFocus] = useState(null);
  const [activityOpen, setActivityOpen] = useState(false);
  const loadingRef = useRef(false);
  const canEdit = permission === "edit";
  const isEditingRef = useRef(false);
  isEditingRef.current = Boolean(editingTaskId || creatingDate || detailsTaskId);

  useEffect(() => {
    let active = true;

    async function loadCalendar() {
      if (loadingRef.current) return;
      loadingRef.current = true;
      setRefreshing(true);
      try {
        const data = await source.load();
        if (!active) return;
        if (!data || !Array.isArray(data.events)) {
          setTasks([]);
          setStatus("unavailable");
          return;
        }
        if (!isEditingRef.current) setTasks(data.events.map(toTask));
        setPermission(data.permission);
        setPageError("");
        setStatus("ready");
      } catch (error) {
        if (!active) return;
        setPageError(`Could not load this shared calendar: ${calendarSharingErrorMessage(error)}`);
        setStatus((current) => (current === "ready" ? current : "error"));
      } finally {
        loadingRef.current = false;
        if (active) setRefreshing(false);
      }
    }

    loadCalendar();
    const interval = window.setInterval(() => {
      if (!document.hidden) loadCalendar();
    }, SHARED_CALENDAR_POLL_INTERVAL_MS);
    function handleVisibilityChange() {
      if (!document.hidden) loadCalendar();
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [source, refreshKey]);

  useEffect(() => { onStatus?.(status, permission); }, [status, permission, onStatus]);

  function requestScheduleConfirmation(request) {
    return new Promise((resolve) => setConflict({ ...request, resolve }));
  }

  function answerConflict(choice) {
    conflict?.resolve(choice);
    setConflict(null);
  }

  async function saveSharedTask(task, values) {
    if (!canEdit) throw new Error("This shared calendar is view-only.");

    const schedule = { ...values, endDate: values.endDate || values.date };
    if (schedule.endDate === schedule.date && schedule.endTime <= schedule.startTime) {
      const endDate = addDaysToDate(schedule.date, 1);
      const confirmed = await requestScheduleConfirmation({ type: "overnight", schedule, endDate });
      if (!confirmed) return false;
      schedule.endDate = endDate;
    }

    const validationError = validateScheduleRange(schedule, 7);
    if (validationError) throw new Error(validationError);

    const overlaps = tasks.filter((item) =>
      String(item.id) !== String(task?.id) && schedulesOverlap(schedule, item));
    if (overlaps.length) {
      const confirmed = await requestScheduleConfirmation({ type: "overlap", schedule, overlaps });
      if (!confirmed) return false;
    }

    let data;
    try {
      data = await source.save(task?.id || null, schedule);
    } catch (error) {
      throw new Error(calendarSharingErrorMessage(error));
    }

    const savedTask = toTask(data);
    setTasks((current) => (task?.id
      ? current.map((item) => (String(item.id) === String(task.id) ? savedTask : item))
      : [...current, savedTask]));
    setCalendarFocus(new Date(`${schedule.date}T00:00:00`));
    setEditingTaskId(null);
    setCreatingDate("");
    setDetailsTaskId(null);
    setPageError("");
    return true;
  }

  async function handleDrop(event, placement) {
    const task = tasks.find((item) => String(item.id) === String(event.id));
    if (!task) return;
    try {
      await saveSharedTask(task, { title: task.title, ...placement, note: task.note });
    } catch (error) {
      setPageError(`Could not move schedule: ${calendarSharingErrorMessage(error)}`);
    }
  }

  async function toggleCompletion(task, completed) {
    try {
      await source.setCompletion(task.id, completed);
      setTasks((current) => current.map((item) =>
        (String(item.id) === String(task.id) ? { ...item, completed } : item)));
      setPageError("");
    } catch (error) {
      setPageError(`Could not update schedule: ${calendarSharingErrorMessage(error)}`);
    }
  }

  const editingTask = tasks.find((task) => String(task.id) === String(editingTaskId)) || null;
  const taskDialogTask = useMemo(() => editingTask || (creatingDate
    ? {
      id: null,
      title: "",
      date: `${creatingDate}T00:00:00`,
      endDate: `${creatingDate}T00:00:00`,
      startTime: "",
      endTime: "",
      note: "",
    }
    : null), [editingTask, creatingDate]);
  const detailsTask = tasks.find((task) => String(task.id) === String(detailsTaskId)) || null;

  if (status === "loading" || status === "error") {
    return (
      <section className="card shared-calendar-message" role={status === "error" ? "alert" : undefined}>
        {status === "loading" ? "Loading shared calendar…" : pageError}
      </section>
    );
  }

  if (status === "unavailable") {
    return (
      <section className="card shared-calendar-message" role="status">
        This calendar isn't available anymore. The link may have been revoked or your access removed.
      </section>
    );
  }

  return (
    <>
      {pageError && <p className="shared-calendar-error" role="alert">{pageError}</p>}
      <section className="card shared-calendar-card">
        <div className="shared-calendar-toolbar">
          <div>
            <h1>{title}</h1>
            <p>
              {canEdit ? "You can add, edit, move, and complete schedules." : "You can view schedules and their notes."}
              {tasks.some((task) => task.isPrivateBlock) && " Blurred blocks are private: only the owner sees what they are."}
            </p>
          </div>
          <div className="shared-calendar-actions">
            <CalendarPresence shareHash={presenceHash} user={user} />
            {toolbarExtra}
            {source.loadActivity && (
              <button type="button" className="btn calendar-btn-secondary" onClick={() => setActivityOpen(true)}>
                Activity
              </button>
            )}
            <button
              type="button"
              className="btn calendar-btn-secondary"
              onClick={() => setRefreshKey((key) => key + 1)}
              disabled={refreshing}
            >
              {refreshing ? "Refreshing…" : "Refresh"}
            </button>
          </div>
        </div>
        <SkiddioCalendar
          events={tasks}
          focusDate={calendarFocus}
          onEventClick={(event) => setDetailsTaskId(event.id)}
          onEventEdit={canEdit ? (event) => setEditingTaskId(event.id) : undefined}
          onEventToggle={canEdit ? toggleCompletion : undefined}
          onEventDrop={canEdit ? handleDrop : undefined}
          onCreateEvent={canEdit ? (date) => setCreatingDate(dateString(date) || localDateString()) : undefined}
        />
      </section>

      <TaskEditDialog
        task={taskDialogTask}
        onSave={saveSharedTask}
        onClose={() => { setEditingTaskId(null); setCreatingDate(""); }}
      />
      <ScheduleDetailsDialog
        task={detailsTask}
        canEdit={canEdit}
        onClose={() => setDetailsTaskId(null)}
        onEdit={(task) => { setDetailsTaskId(null); setEditingTaskId(task.id); }}
        onToggleComplete={toggleCompletion}
      />
      <ConflictDialog request={conflict} onChoice={answerConflict} />
      {source.loadActivity && (
        <CalendarActivityDialog
          open={activityOpen}
          onClose={() => setActivityOpen(false)}
          loadActivity={source.loadActivity}
        />
      )}
    </>
  );
}
