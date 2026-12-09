"use client";

import { useEffect, useRef, useState } from "react";

const PAGE_SIZE = 50;

const ACTION_LABELS = {
  created: "created",
  updated: "updated",
  completed: "marked complete",
  reopened: "marked incomplete",
  deleted: "deleted",
};

const FIELD_LABELS = {
  title: "title",
  task_date: "date",
  end_date: "end date",
  start_time: "start time",
  end_time: "end time",
  note_changed: "notes",
  completed: "completion",
  is_rescheduled: "reschedule status",
  reschedule_reason: "reschedule reason",
  repeat_daily: "repeat setting",
  series_id: "repeat series",
  is_private: "privacy",
};

function changedFields(entry) {
  if (!entry.before_data || !entry.after_data) return [];
  return Object.keys(FIELD_LABELS).filter((field) =>
    entry.before_data[field] !== entry.after_data[field]);
}

export default function CalendarActivityDialog({ open, onClose, loadActivity }) {
  const dialogRef = useRef(null);
  const loadActivityRef = useRef(loadActivity);
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [hasMore, setHasMore] = useState(false);

  loadActivityRef.current = loadActivity;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    setEntries([]);
    setLoading(true);
    setError("");
    setHasMore(false);

    loadActivityRef.current(0)
      .then((rows) => {
        if (!active) return;
        const page = rows || [];
        setEntries(page);
        setHasMore(page.length === PAGE_SIZE);
      })
      .catch((loadError) => {
        if (active) setError(`Could not load calendar activity: ${loadError.message}`);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [open]);

  async function loadMore() {
    setLoadingMore(true);
    setError("");
    try {
      const page = await loadActivityRef.current(entries.length);
      setEntries((current) => [...current, ...(page || [])]);
      setHasMore((page || []).length === PAGE_SIZE);
    } catch (loadError) {
      setError(`Could not load older activity: ${loadError.message}`);
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="calendar-dialog calendar-activity-dialog"
      aria-labelledby="calendar-activity-title"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
    >
      <h2 id="calendar-activity-title">Calendar activity</h2>
      <p className="calendar-activity-intro">Changes are listed newest first and attributed to the editor’s display name.</p>
      {loading && <p className="calendar-share-status">Loading activity…</p>}
      {error && <p className="calendar-dialog-error" role="alert">{error}</p>}
      {!loading && !error && !entries.length && (
        <p className="calendar-share-status">No calendar changes have been recorded yet.</p>
      )}
      <ol className="calendar-activity-list">
        {entries.map((entry) => {
          const fields = changedFields(entry);
          const action = ACTION_LABELS[entry.action] || "changed";
          return (
            <li key={entry.id} className="calendar-activity-entry">
              <div className="calendar-activity-entry-heading">
                <strong>{entry.actor_name}</strong>
                <time dateTime={entry.created_at}>{new Date(entry.created_at).toLocaleString()}</time>
              </div>
              <p>{action} <strong>{entry.task_title || "a schedule"}</strong></p>
              {fields.length > 0 && (
                <p className="calendar-activity-fields">
                  Changed: {fields.map((field) => FIELD_LABELS[field]).join(", ")}
                </p>
              )}
            </li>
          );
        })}
      </ol>
      {hasMore && (
        <button type="button" className="btn calendar-btn-secondary calendar-activity-more" onClick={loadMore} disabled={loadingMore}>
          {loadingMore ? "Loading…" : "Load older activity"}
        </button>
      )}
      <div className="calendar-dialog-actions">
        <button type="button" className="btn calendar-btn-secondary" onClick={onClose}>Close</button>
      </div>
    </dialog>
  );
}
