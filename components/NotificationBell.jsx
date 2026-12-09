"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { NOTIFICATIONS_MIGRATION, buildNotifications, isUnread, laterDate, timeAgo } from "@/lib/notifications";
import { notificationsWanted, permissionState } from "@/lib/pushClient";
import Icon from "./Icon";

const TICK_EVERY = 30 * 1000; // re-check "starting soon" every 30 seconds

function seenKey(userId) {
  return `skiddio-notifications-seen:${userId}`;
}

// Tasks starting within the hour and overdue tasks. Reminders themselves (the ding and
// pop-ups) come from hooks/useReminders.js; new shares are counted on "Shared with me".
export default function NotificationBell({ user, tasks, overdueTasks, savedSeenAt, onOpenBoard, onOpenTask, onOpenSettings }) {
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [localSeenAt, setLocalSeenAt] = useState(null);
  const [syncHint, setSyncHint] = useState("");
  const [reminders, setReminders] = useState("off"); // on | off | blocked
  const wrapRef = useRef(null);

  // Read state: the later of this browser's copy and the one saved in Supabase
  useEffect(() => {
    setLocalSeenAt(localStorage.getItem(seenKey(user.id)));
  }, [user.id]);
  const seenAtValue = laterDate(localSeenAt, savedSeenAt);
  const seenAt = seenAtValue ? new Date(seenAtValue) : null;

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), TICK_EVERY);
    return () => clearInterval(timer);
  }, []);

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

  const items = useMemo(() => buildNotifications({ tasks, overdueTasks, now }), [tasks, overdueTasks, now]);
  const unreadCount = items.filter((item) => isUnread(item, seenAt)).length;

  function toggle() {
    if (!open) {
      setNow(new Date());
      const permission = permissionState();
      setReminders(permission === "denied" ? "blocked" : permission === "granted" && notificationsWanted(user.id) ? "on" : "off");
    }
    setOpen((value) => !value);
  }

  async function markAllRead() {
    const stamp = new Date().toISOString();
    localStorage.setItem(seenKey(user.id), stamp);
    setLocalSeenAt(stamp);
    const { error } = await supabase.from("user_settings").upsert({ user_id: user.id, notifications_seen_at: stamp });
    setSyncHint(error && /notifications_seen_at/i.test(error.message)
      ? `Read status is only saved in this browser until ${NOTIFICATIONS_MIGRATION} is run in Supabase.`
      : "");
  }

  function openItem(item) {
    setOpen(false);
    if (item.kind === "overdue") onOpenBoard();
    else if (item.kind === "soon") onOpenTask(item.taskId);
  }

  function openSettings() {
    setOpen(false);
    onOpenSettings();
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
            {reminders === "on" && <span>Reminders are on for this device</span>}
            {reminders === "off" && <span>Get reminders even when Skiddio is closed</span>}
            {reminders === "blocked" && <span>Notifications are blocked for this site</span>}
            <button type="button" className="link-button" onClick={openSettings}>
              {reminders === "off" ? "Turn on" : "Settings"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
