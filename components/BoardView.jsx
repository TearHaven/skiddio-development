"use client";

import { useEffect, useId, useState } from "react";
import { addDaysToDate, formatScheduleDateRange, formatTime, localDateString, taskPlacement } from "@/lib/tasks";
import Icon from "./Icon";
import PrivateCheck from "./PrivateCheck";
import RepeatPicker from "./RepeatPicker";
import { repeatLabel } from "@/lib/recurring";

const LISTS = [
  { id: "overdue", title: "Overdue", empty: "Nothing overdue. Nice." },
  { id: "today", title: "Today", empty: "No tasks left today.", addDate: 0 },
  { id: "upcoming", title: "Upcoming", empty: "Nothing planned yet.", addDate: 1 },
  { id: "done", title: "Done", empty: "Completed tasks land here." },
];

function endsAt(task) {
  const { endDate, endTime } = taskPlacement(task);
  return new Date(`${endDate}T${endTime}:00`);
}

function listFor(task, today, now) {
  if (task.completed) return "done";
  if (endsAt(task) < now) return "overdue";
  return taskPlacement(task).date > today ? "upcoming" : "today";
}

function sortKey(task) {
  const { date, startTime } = taskPlacement(task);
  return `${date}T${startTime}`;
}

// Re-render once a minute so cards move to Overdue on their own
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(id);
  }, []);
  return now;
}

export default function BoardView({ tasks, onAddTask, onToggleTask, onOpenTask, onDeleteTask }) {
  const now = useNow();
  const today = localDateString(now);
  const [addingTo, setAddingTo] = useState(null);

  const grouped = Object.fromEntries(LISTS.map((list) => [list.id, []]));
  for (const task of tasks) grouped[listFor(task, today, now)].push(task);
  for (const id of Object.keys(grouped)) {
    grouped[id].sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  }
  grouped.done.reverse();

  return (
    <div className="board">
      {LISTS.map((list) => (
        <section key={list.id} className={`board-list board-list--${list.id}`} aria-labelledby={`list-${list.id}`}>
          <header className="board-list-header">
            <h3 id={`list-${list.id}`}>{list.title}</h3>
            <span className="board-list-count">{grouped[list.id].length}</span>
          </header>

          <ul className="board-cards">
            {grouped[list.id].map((task) => (
              <TaskCard
                key={task.id}
                task={task}
                overdue={list.id === "overdue"}
                onToggle={onToggleTask}
                onOpen={() => onOpenTask(task.id)}
                onDelete={onDeleteTask}
              />
            ))}
            {!grouped[list.id].length && addingTo !== list.id && (
              <li className="board-empty">{list.empty}</li>
            )}
          </ul>

          {list.addDate !== undefined && (
            addingTo === list.id ? (
              <AddCardForm
                defaultDate={addDaysToDate(today, list.addDate)}
                onAdd={onAddTask}
                onCancel={() => setAddingTo(null)}
              />
            ) : (
              <button type="button" className="board-add" onClick={() => setAddingTo(list.id)}>
                <Icon name="plus" size={16} /> Add a card
              </button>
            )
          )}
        </section>
      ))}
    </div>
  );
}

function TaskCard({ task, overdue, onToggle, onOpen, onDelete }) {
  const placement = taskPlacement(task);
  const labels = [];
  if (overdue) labels.push({ tone: "red", text: "Overdue" });
  if (task.repeatDaily) labels.push({ tone: "green", text: repeatLabel(task.repeatDays), icon: "repeat" });
  if (task.isPrivate) labels.push({ tone: "gray", text: "Private", icon: "lock" });
  if (task.isRescheduled) labels.push({ tone: "purple", text: "Rescheduled" });
  if (placement.endDate !== placement.date) labels.push({ tone: "blue", text: "Multi-day" });

  return (
    <li className={`task-card ${task.completed ? "is-done" : ""}`}>
      <button type="button" className="task-card-open" onClick={onOpen} aria-label={`Open ${task.title}`} />
      {labels.length > 0 && (
        <div className="task-card-labels">
          {labels.map((label) => (
            <span key={label.text} className={`card-label card-label--${label.tone}`}>
              {label.icon && <Icon name={label.icon} size={11} />}{label.text}
            </span>
          ))}
        </div>
      )}
      <div className="task-card-row">
        <input
          type="checkbox"
          className="task-card-check"
          checked={Boolean(task.completed)}
          aria-label={`Mark ${task.title} ${task.completed ? "not done" : "done"}`}
          onChange={(e) => onToggle(task, e.target.checked)}
        />
        <span className="task-card-title">{task.title}</span>
      </div>
      {onDelete && (
        <button
          type="button"
          className="task-card-delete"
          onClick={() => onDelete(task)}
          aria-label={`Delete ${task.title}`}
          title="Delete task"
        >
          <Icon name="trash" size={15} />
        </button>
      )}
      <div className="task-card-badges">
        <span className={`card-badge ${overdue ? "is-overdue" : ""}`}>
          <Icon name="clock" size={13} />
          {formatScheduleDateRange(placement.date, placement.endDate)} · {formatTime(task.startTime)}–{formatTime(task.endTime)}
        </span>
        {task.note && (
          <span className="card-badge" title={task.note}><Icon name="note" size={13} /> Note</span>
        )}
      </div>
    </li>
  );
}

function AddCardForm({ defaultDate, onAdd, onCancel }) {
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(defaultDate);
  const [endDate, setEndDate] = useState(defaultDate);
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [note, setNote] = useState("");
  const [repeatDays, setRepeatDays] = useState([]);
  const [isPrivate, setIsPrivate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const privateId = useId();
  const repeatId = useId();

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const added = await onAdd({ title, date, endDate, startTime, endTime, note: note.trim(), repeatDays, isPrivate });
      if (added === true) {
        setTitle("");
        setStartTime("");
        setEndTime("");
        setNote("");
        setRepeatDays([]);
        setRepeatDaily(false);
        setIsPrivate(false);
      } else if (typeof added === "string") {
        setError(added);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="add-card-form" onSubmit={handleSubmit} onKeyDown={(e) => { if (e.key === "Escape") onCancel(); }}>
      <textarea
        className="add-card-title"
        placeholder="Enter a title for this card…"
        required
        autoFocus
        rows={2}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); e.currentTarget.form.requestSubmit(); } }}
      />
      <div className="add-card-grid">
        <label>
          Start
          <input
            type="date"
            required
            value={date}
            onChange={(e) => {
              const next = e.target.value;
              setDate(next);
              setEndDate((current) => (current === date || current < next ? next : current));
            }}
          />
        </label>
        <label>
          End
          <input
            type="date"
            required
            min={date}
            max={date ? addDaysToDate(date, 6) : undefined}
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
          />
        </label>
        <label>
          From
          <input type="time" required value={startTime} onChange={(e) => setStartTime(e.target.value)} />
        </label>
        <label>
          To
          <input type="time" required value={endTime} onChange={(e) => setEndTime(e.target.value)} />
        </label>
      </div>
      <textarea
        className="add-card-note"
        placeholder="Note (optional)"
        maxLength={500}
        rows={2}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <RepeatPicker id={repeatId} value={repeatDays} onChange={setRepeatDays} startDate={date} />
      <PrivateCheck id={privateId} checked={isPrivate} onChange={setIsPrivate} />
      {error && <p className="form-message" role="alert">{error}</p>}
      <div className="add-card-actions">
        <button type="submit" className="btn btn-primary btn-inline" disabled={busy}>{busy ? "Adding…" : "Add card"}</button>
        <button type="button" className="icon-button" onClick={onCancel} aria-label="Cancel">
          <Icon name="close" />
        </button>
      </div>
    </form>
  );
}
