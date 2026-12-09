"use client";

// Task reminders while Skiddio is open: a ding, a pop-up in the app, a system
// notification when the tab is in the background, and "(2) Skiddio" in the tab title
// until you come back. Reminders pushed by the server (see public/sw.js) come through
// here too, and every reminder has a tag, so each one dings only once.

import { useCallback, useEffect, useRef } from "react";
import { dueReminders, reminderMessage } from "@/lib/reminders";
import { playDing, unlockSoundOnFirstGesture } from "@/lib/sound";
import { resumeNotifications, showDeviceNotification, shownByPush } from "@/lib/pushClient";

const FIRED_KEY = "skiddio-reminded";
const CHECK_EVERY = 15 * 1000;

function firedTags() {
  try {
    const list = JSON.parse(localStorage.getItem(FIRED_KEY) || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function alreadyFired(tag) {
  return firedTags().includes(tag);
}

function markFired(tag) {
  try {
    const list = firedTags().filter((item) => item !== tag);
    list.push(tag);
    localStorage.setItem(FIRED_KEY, JSON.stringify(list.slice(-300)));
  } catch { /* storage unavailable */ }
}

function setTitleCount(count) {
  const base = document.title.replace(/^\(\d+\)\s+/, "");
  document.title = count > 0 ? `(${count}) ${base}` : base;
}

export default function useReminders({ userId, tasks, autoReschedule, onReminder, onOpenUrl }) {
  const latest = useRef({});
  latest.current = { userId, tasks, autoReschedule, onReminder, onOpenUrl };
  const unseen = useRef(0);

  const fire = useCallback(async (reminders, { fromPush = false } = {}) => {
    const fresh = [];
    for (const reminder of reminders) {
      const { userId: me, autoReschedule: auto } = latest.current;
      if (!reminder?.tag || alreadyFired(reminder.tag)) continue;
      if (reminder.userId && reminder.userId !== me) continue; // someone else's, on a shared browser
      if (reminder.kind === "overdue" && auto) continue;       // Auto-reschedule moves it instead
      if (!fromPush && await shownByPush(reminder.tag)) {      // already seen as a notification
        markFired(reminder.tag);
        continue;
      }
      if (alreadyFired(reminder.tag)) continue;
      markFired(reminder.tag);
      fresh.push(reminder);
    }
    if (!fresh.length) return;

    playDing();
    for (const reminder of fresh) {
      latest.current.onReminder?.(reminder);
      if (document.hidden && !fromPush) showDeviceNotification(reminder);
    }
    if (document.hidden) {
      unseen.current += fresh.length;
      setTitleCount(unseen.current);
    }
  }, []);

  // Look for due reminders every 15 seconds
  useEffect(() => {
    if (!userId) return undefined;
    function check() {
      const now = new Date();
      const due = dueReminders(latest.current.tasks || [], now, { includeOverdue: !latest.current.autoReschedule });
      if (due.length) fire(due.map((item) => ({ ...reminderMessage(item, now), kind: item.kind, taskId: item.taskId })));
    }
    const first = setTimeout(check, 3000);
    const timer = setInterval(check, CHECK_EVERY);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [userId, fire]);

  // Messages from the service worker: a pushed reminder, or a notification was clicked
  useEffect(() => {
    if (!userId || typeof navigator === "undefined" || !("serviceWorker" in navigator)) return undefined;
    function onMessage(event) {
      const data = event.data || {};
      if (data.type === "skiddio-reminder") fire([data.reminder], { fromPush: true });
      else if (data.type === "skiddio-open" && typeof data.url === "string") latest.current.onOpenUrl?.(data.url);
    }
    navigator.serviceWorker.addEventListener("message", onMessage);
    navigator.serviceWorker.startMessages?.();
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [userId, fire]);

  // Coming back to the tab clears the count in its title
  useEffect(() => {
    function onBack() {
      if (document.hidden || !unseen.current) return;
      unseen.current = 0;
      setTitleCount(0);
    }
    document.addEventListener("visibilitychange", onBack);
    window.addEventListener("focus", onBack);
    return () => {
      document.removeEventListener("visibilitychange", onBack);
      window.removeEventListener("focus", onBack);
    };
  }, []);

  // Browsers only allow sound after a click or key press on the page
  useEffect(() => unlockSoundOnFirstGesture(), []);

  // Keep this browser's push address saved for whoever is signed in (and their time zone)
  useEffect(() => {
    if (userId) resumeNotifications(userId);
  }, [userId]);
}
