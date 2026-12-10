"use client";

import { useEffect, useRef, useState } from "react";
import { formatScheduleDateRange, formatTime, taskPlacement } from "@/lib/tasks";
import { describeRepeat, repeatDaysOf } from "@/lib/recurring";

// `request` is { task } while asking, null otherwise.
// onChoice("one") deletes this task, onChoice("series") deletes every repeat, onChoice(null) cancels.
export default function DeleteDialog({ request, onChoice }) {
  const dialogRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const task = request?.task;
  const placement = task ? taskPlacement(task) : null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (request && !dialog.open) dialog.showModal();
    else if (!request && dialog.open) dialog.close();
  }, [request]);

  async function choose(scope) {
    if (!scope) return onChoice(null);
    setBusy(true);
    try {
      await onChoice(scope);
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      id="delete-task-dialog"
      className="calendar-dialog conflict-dialog"
      onCancel={(e) => { e.preventDefault(); if (!busy) onChoice(null); }}
    >
      <p className="conflict-eyebrow">Delete task</p>
      <h2>Delete “{task?.title}”?</h2>
      {task && (
        <p className="conflict-summary">
          {formatScheduleDateRange(placement.date, placement.endDate)} · {formatTime(task.startTime)} - {formatTime(task.endTime)}
          {task.repeatDaily ? ` · repeats ${describeRepeat(repeatDaysOf(task))}` : ""}
        </p>
      )}
      <p className="conflict-summary">This can't be undone.</p>
      <div className="conflict-options">
        {task?.repeatDaily ? (
          <>
            <button className="conflict-option" type="button" disabled={busy} onClick={() => choose("one")}>
              <span className="conflict-option-icon" aria-hidden="true">1</span>
              <span>
                <strong>Delete only this one</strong>
                <small>It keeps repeating: the next one is scheduled on its next day.</small>
              </span>
            </button>
            <button className="conflict-option conflict-option--danger" type="button" disabled={busy} onClick={() => choose("series")}>
              <span className="conflict-option-icon" aria-hidden="true">∞</span>
              <span>
                <strong>Delete every repeat</strong>
                <small>Removes this task and all of its past and future repeats.</small>
              </span>
            </button>
          </>
        ) : (
          <button className="conflict-option conflict-option--danger" type="button" disabled={busy} onClick={() => choose("one")}>
            <span className="conflict-option-icon" aria-hidden="true">🗑</span>
            <span>
              <strong>Delete task</strong>
              <small>Remove it from your board and calendar.</small>
            </span>
          </button>
        )}
        <button className="conflict-option" type="button" disabled={busy} onClick={() => choose(null)}>
          <span className="conflict-option-icon" aria-hidden="true">↩</span>
          <span>
            <strong>Keep it</strong>
            <small>Go back without deleting.</small>
          </span>
        </button>
      </div>
    </dialog>
  );
}
