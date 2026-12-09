"use client";

import { useEffect, useRef, useState } from "react";
import { addDaysToDate, taskPlacement } from "@/lib/tasks";
import PrivateCheck from "./PrivateCheck";

// `task` is the schedule being edited (null = dialog closed).
// `allowPrivate`: only the calendar's owner can make a schedule private.
export default function TaskEditDialog({ task, onSave, onDelete, onClose, allowPrivate = false }) {
  const dialogRef = useRef(null);
  const [form, setForm] = useState({ title: "", date: "", endDate: "", start: "", end: "", note: "", repeatDaily: false, isPrivate: false });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const isNewTask = Boolean(task && !task.id);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (task) {
      const placement = taskPlacement(task);
      setForm({
        title: task.title,
        date: placement.date,
        endDate: placement.endDate,
        start: task.startTime,
        end: task.endTime,
        note: task.note || "",
        repeatDaily: Boolean(task.repeatDaily),
        isPrivate: Boolean(task.isPrivate),
      });
      setError("");
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [task]);

  const set = (field) => (e) => setForm((prev) => ({ ...prev, [field]: e.target.value }));

  async function handleSubmit(event) {
    event.preventDefault();
    if (!task) return;

    const title = form.title.trim();
    if (!form.date || !form.endDate || !title || !form.start || !form.end) {
      setError("Enter a title, start/end dates, and start/end times.");
      return;
    }

    setSaving(true);
    setError("");
    try {
      await onSave(task, {
        title,
        date: form.date,
        endDate: form.endDate,
        startTime: form.start,
        endTime: form.end,
        note: form.note.trim(),
        repeatDaily: form.repeatDaily,
        ...(allowPrivate ? { isPrivate: form.isPrivate } : {}),
      });
    } catch (e) {
      setError(`Could not save schedule: ${e.message}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog ref={dialogRef} id="task-edit-dialog" className="calendar-dialog" onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <h2>{isNewTask ? "Add Schedule" : "Edit Schedule"}</h2>
        <label htmlFor="edit-task-title">Title</label>
        <input id="edit-task-title" name="title" type="text" maxLength={120} required value={form.title} onChange={set("title")} />
        <div className="calendar-dialog-fields">
          <div>
            <label htmlFor="edit-task-date">Starts date</label>
            <input
              id="edit-task-date"
              name="date"
              type="date"
              required
              value={form.date}
              onChange={(e) => {
                const nextDate = e.target.value;
                setForm((current) => ({
                  ...current,
                  date: nextDate,
                  endDate: current.endDate === current.date ? nextDate : current.endDate,
                }));
              }}
            />
          </div>
          <div>
            <label htmlFor="edit-task-end-date">Ends date</label>
            <input
              id="edit-task-end-date"
              name="endDate"
              type="date"
              required
              min={form.date}
              max={form.date ? addDaysToDate(form.date, 6) : undefined}
              value={form.endDate}
              onChange={set("endDate")}
            />
          </div>
          <div>
            <label htmlFor="edit-task-start">Starts</label>
            <input id="edit-task-start" name="start" type="time" required value={form.start} onChange={set("start")} />
          </div>
          <div>
            <label htmlFor="edit-task-end">Ends</label>
            <input id="edit-task-end" name="end" type="time" required value={form.end} onChange={set("end")} />
          </div>
        </div>
        <label htmlFor="edit-task-note">Note</label>
        <textarea id="edit-task-note" name="note" maxLength={500} placeholder="Add a note (optional)..." value={form.note} onChange={set("note")} />
        <label className="repeat-check" htmlFor="edit-task-repeat">
          <input
            id="edit-task-repeat"
            type="checkbox"
            checked={form.repeatDaily}
            onChange={(e) => setForm((prev) => ({ ...prev, repeatDaily: e.target.checked }))}
          />
          <span>Everyday task <small>Comes back every day at the same time.</small></span>
        </label>
        {allowPrivate && (
          <PrivateCheck id="edit-task-private" checked={form.isPrivate} onChange={(isPrivate) => setForm((prev) => ({ ...prev, isPrivate }))} />
        )}
        <p className="calendar-dialog-error" role="alert" aria-live="polite">{error}</p>
        <div className="calendar-dialog-actions">
          {onDelete && task?.id && (
            <button className="btn btn-danger btn-push-left" type="button" onClick={() => onDelete(task)}>Delete</button>
          )}
          <button className="btn calendar-btn-secondary" type="button" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" type="submit" disabled={saving}>{isNewTask ? "Add schedule" : "Save changes"}</button>
        </div>
      </form>
    </dialog>
  );
}
