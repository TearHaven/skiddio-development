"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { normalizeEmail } from "@/lib/sharing";
import {
  NOTIFICATIONS_MIGRATION,
  POPUP_MINUTES,
  buildNotifications,
  isUnread,
  minutesUntil,
  startsInText,
  timeAgo,
  upcomingTasks,
} from "@/lib/notifications";
import Icon from "./Icon";

const POPUPS_KEY = "skiddio-popups";       // "on" when the person turned pop-ups on
const POPPED_KEY = "skiddio-popped";       // reminders already shown, so each pops once
const SHARES_EVERY = 60 * 1000;            // check for new shares every minute
const TICK_EVERY = 30 * 1000;              // re-check "starting soon" every 30 seconds

function seenKey(userId) {
  return `skiddio-notifications-seen:${userId}`;
}

function laterOf(a, b) {
  if (!a) return b;
  if (!b) return a;
  return a > b ? a : b;
}

function popupsSupported() {
  return typeof window !== "undefined" && "Notification" in window;
}

export default function NotificationBell({ user, tasks, overdueTasks, savedSeenAt, onOpenShared, onOpenBoard, onOpenTask }) {
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [calendarShares, setCalendarShares] = useState([]);
  const [noteShares, setNoteShares] = useState([]);
  const [noteTitles, setNoteTitles] = useState({});
  const [localSeenAt, setLocalSeenAt] = useState(null);
  const [syncHint, setSyncHint] = useState("");
  const [popups, setPopups] = useState("off"); // off | on | blocked | unsupported
  const wrapRef = useRef(null);

  // Read state: the later of this browser's copy and the one saved in Supabase
  useEffect(() => {
    const stored = localStorage.getItem(seenKey(user.id));
    setLocalSeenAt(stored ? new Date(stored) : null);
  }, [user.id]);
  const seenAt = laterOf(localSeenAt, savedSeenAt ? new Date(savedSeenAt) : null);

  useEffect(() => {
    if (!popupsSupported()) setPopups("unsupported");
    else if (Notification.permission === "denied") setPopups("blocked");
    else if (Notification.permission === "granted" && localStorage.getItem(POPUPS_KEY) === "on") setPopups("on");
  }, []);

  const loadShares = useCallback(async () => {
    const email = normalizeEmail(user.email);
    const [calendars, notes] = await Promise.all([
      supabase.from("calendar_members").select("*").eq("member_email", email),
      supabase.from("note_members").select("*").eq("member_email", email),
    ]);
    // Sharing not set up yet? Then there's simply nothing to show.
    setCalendarShares(calendars.error ? [] : calendars.data || []);
    const noteRows = notes.error ? [] : notes.data || [];
    setNoteShares(noteRows);
    if (noteRows.length) {
      const { data } = await supabase.from("notes").select("id,title").in("id", noteRows.map((row) => row.note_id));
      setNoteTitles(Object.fromEntries((data || []).map((note) => [note.id, note.title])));
    }
  }, [user.email]);

  useEffect(() => {
    loadShares();
    const timer = setInterval(loadShares, SHARES_EVERY);
    return () => clearInterval(timer);
  }, [loadShares]);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), TICK_EVERY);
    return () => clearInterval(timer);
  }, []);

  // Pop-up reminders, once per task start, while Skiddio is open
  useEffect(() => {
    if (popups !== "on") return;
    let popped;
    try { popped = new Set(JSON.parse(localStorage.getItem(POPPED_KEY) || "[]")); } catch { popped = new Set(); }
    let changed = false;
    for (const { task, start } of upcomingTasks(tasks, now, POPUP_MINUTES)) {
      const key = `${task.id}|${start.toISOString()}`;
      if (popped.has(key)) continue;
      popped.add(key);
      changed = true;
      const popup = new Notification(task.title, { body: startsInText(minutesUntil(start, now)), tag: key });
      popup.onclick = () => { window.focus(); onOpenTask(task.id); popup.close(); };
    }
    if (changed) localStorage.setItem(POPPED_KEY, JSON.stringify([...popped].slice(-200)));
  }, [popups, tasks, now, onOpenTask]);

  // Close when clicking outside or pressing Escape
  useEffect(() => {
    if (!open) return undefined;
    function onPointer(event) {
      if (!wrapRef.current?.contains(event.target)) setOpen(false);
    }
    function onKey(event) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const items = useMemo(
    () => buildNotifications({ tasks, overdueTasks, calendarShares, noteShares, noteTitles, now }),
    [tasks, overdueTasks, calendarShares, noteShares, noteTitles, now],
  );
  const unreadCount = items.filter((item) => isUnread(item, seenAt)).length;

  function toggle() {
    if (!open) {
      setNow(new Date());
      loadShares();
    }
    setOpen((value) => !value);
  }

  async function markAllRead() {
    const stamp = new Date();
    localStorage.setItem(seenKey(user.id), stamp.toISOString());
    setLocalSeenAt(stamp);
    const { error } = await supabase
      .from("user_settings")
      .upsert({ user_id: user.id, notifications_seen_at: stamp.toISOString() });
    setSyncHint(error && /notifications_seen_at/i.test(error.message)
      ? `Read status is only saved in this browser until ${NOTIFICATIONS_MIGRATION} is run in Supabase.`
      : "");
  }

  async function turnOnPopups() {
    if (!popupsSupported()) return;
    const permission = await Notification.requestPermission();
    if (permission === "granted") {
      localStorage.setItem(POPUPS_KEY, "on");
      setPopups("on");
      new Notification("Reminders are on", { body: `Skiddio will remind you ${POPUP_MINUTES} minutes before a task starts while it's open.` });
    } else {
      setPopups(permission === "denied" ? "blocked" : "off");
    }
  }

  function turnOffPopups() {
    localStorage.removeItem(POPUPS_KEY);
    setPopups("off");
  }

  function openItem(item) {
    setOpen(false);
    if (item.kind === "share") onOpenShared();
    else if (item.kind === "overdue") onOpenBoard();
    else if (item.kind === "soon") onOpenTask(item.taskId);
  }

  return (
    <div className="notify" ref={wrapRef}>
      <button
        type="button"
        className={`header-icon-btn notify-btn ${open ? "is-open" : ""}`}
        onClick={toggle}
        aria-label={unreadCount ? `Notifications, ${unreadCount} unread` : "Notifications"}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Notifications"
      >
        <Icon name="bell" />
        {unreadCount > 0 && <span className="notify-badge" aria-hidden="true">{unreadCount > 9 ? "9+" : unreadCount}</span>}
      </button>

      {open && (
        <div className="notify-panel" role="dialog" aria-label="Notifications">
          <div className="notify-head">
            <strong>Notifications</strong>
            <button type="button" className="link-button" onClick={markAllRead} disabled={!unreadCount}>Mark all as read</button>
          </div>

          {items.length ? (
            <ul className="notify-list">
              {items.map((item) => {
                const unread = isUnread(item, seenAt);
                return (
                  <li key={item.id}>
                    <button type="button" className={`notify-item notify-item--${item.kind} ${unread ? "is-unread" : ""}`} onClick={() => openItem(item)}>
                      <span className="notify-icon" aria-hidden="true"><Icon name={item.icon} size={16} /></span>
                      <span className="notify-text">
                        <span className="notify-title">{item.title}</span>
                        <span className="notify-body">{item.body}</span>
                        {item.kind !== "soon" && <span className="notify-time">{timeAgo(item.time, now)}</span>}
                      </span>
                      {unread && <span className="notify-dot" aria-label="Unread" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="notify-empty">You're all caught up.</p>
          )}

          {syncHint && <p className="notify-hint">{syncHint}</p>}

          <div className="notify-foot">
            {popups === "on" && (
              <>
                <span>Pop-up reminders are on ({POPUP_MINUTES} min before)</span>
                <button type="button" className="link-button" onClick={turnOffPopups}>Turn off</button>
              </>
            )}
            {popups === "off" && (
              <button type="button" className="link-button" onClick={turnOnPopups}>Turn on pop-up reminders</button>
            )}
            {popups === "blocked" && <span>Pop-ups are blocked. Allow notifications for this site in your browser settings.</span>}
            {popups === "unsupported" && <span>This browser can't show pop-up reminders.</span>}
          </div>
        </div>
      )}
    </div>
  );
}
