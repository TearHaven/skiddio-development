"use client";

import { useCallback, useEffect, useState } from "react";
import Icon from "./Icon";
import { REMIND_BEFORE_MINUTES } from "@/lib/reminders";
import { playDing, setSoundEnabled, soundEnabled } from "@/lib/sound";
import {
  disableNotifications,
  enableNotifications,
  notificationSupport,
  notificationsWanted,
  permissionState,
  pushConfigured,
  pushSaved,
  sendTestPush,
  showDeviceNotification,
} from "@/lib/pushClient";

const STATUS_TEXT = {
  checking: "Checking this browser…",
  push: "On. Reminders reach this device even when Skiddio is closed.",
  open: "On while Skiddio is open in a tab.",
  off: "Off. Skiddio still dings and shows a pop-up while it's open.",
  blocked: "Blocked for this site. Allow notifications from the icon at the left of the address bar, then reload.",
  unsupported: "This browser can't show notifications. Skiddio still dings while it's open.",
};

export default function NotificationSettings({ userId }) {
  const [status, setStatus] = useState("checking");
  const [busy, setBusy] = useState("");
  const [result, setResult] = useState(null); // { ok, text }
  const [sound, setSound] = useState(true);

  const refresh = useCallback(async () => {
    if (!notificationSupport().notifications) return setStatus("unsupported");
    const permission = permissionState();
    if (permission === "denied") return setStatus("blocked");
    if (permission !== "granted" || !notificationsWanted(userId)) return setStatus("off");
    return setStatus((await pushSaved()) ? "push" : "open");
  }, [userId]);

  useEffect(() => {
    setSound(soundEnabled());
    refresh();
  }, [refresh]);

  async function run(kind, action) {
    setBusy(kind);
    setResult(null);
    try {
      await action();
    } catch (error) {
      setResult({ ok: false, text: error.message || String(error) });
    }
    await refresh();
    setBusy("");
  }

  const turnOn = () => run("on", async () => {
    const { permission, push } = await enableNotifications(userId);
    if (permission === "denied") throw new Error("The browser blocked notifications for this site.");
    if (permission !== "granted") return;
    if (push) setResult({ ok: true, text: "Notifications are on. Try “Send a test”." });
    else if (!pushConfigured()) setResult({ ok: true, text: "On while Skiddio is open. Reminders while it's closed aren't set up on this site yet." });
    else setResult({ ok: true, text: "On while Skiddio is open. This browser can't get them while Skiddio is closed." });
  });

  const turnOff = () => run("off", async () => {
    await disableNotifications(userId);
    setResult({ ok: true, text: "Notifications are off on this device." });
  });

  const sendTest = () => run("test", async () => {
    setResult({ ok: true, text: "Switch to another tab or close Skiddio. The test arrives in about 5 seconds." });
    if (status === "push") {
      await sendTestPush(5);
    } else {
      await new Promise((resolve) => setTimeout(resolve, 5000));
      playDing();
      await showDeviceNotification({
        title: "Skiddio notifications are on",
        body: "Task reminders will show up like this while Skiddio is open.",
        tag: `test:${Date.now()}`,
        url: "/dashboard",
      });
    }
    setResult({ ok: true, text: "Test sent. Nothing showed up? Check that Do Not Disturb or Focus is off." });
  });

  function chooseSound(on) {
    setSoundEnabled(on);
    setSound(on);
    if (on) playDing({ force: true });
  }

  const isOn = status === "push" || status === "open";

  return (
    <section className="panel notify-settings" aria-labelledby="notify-heading">
      <div className="panel-heading">
        <Icon name="bell" />
        <div>
          <h4 id="notify-heading">Notifications</h4>
          <p className="muted small">
            A ding and a reminder {REMIND_BEFORE_MINUTES} minutes before each task starts, and a heads-up when a
            task runs late (unless Auto-reschedule moves it first).
          </p>
        </div>
      </div>

      <div className="setting-block">
        <p className="setting-label">This device</p>
        <p className={`notify-status is-${status}`} role="status">
          <span className="notify-status-dot" aria-hidden="true" />
          {STATUS_TEXT[status]}
        </p>
        <div className="notify-actions">
          {status === "off" && (
            <button type="button" className="btn btn-primary btn-inline" onClick={turnOn} disabled={Boolean(busy)}>
              {busy === "on" ? "Turning on…" : "Turn on notifications"}
            </button>
          )}
          {isOn && (
            <>
              <button type="button" className="btn btn-primary btn-inline" onClick={sendTest} disabled={Boolean(busy)}>
                {busy === "test" ? "Sending…" : "Send a test"}
              </button>
              <button type="button" className="btn calendar-btn-secondary btn-inline" onClick={turnOff} disabled={Boolean(busy)}>
                {busy === "off" ? "Turning off…" : "Turn off"}
              </button>
            </>
          )}
        </div>
        {result && (
          <p className={`form-message ${result.ok ? "is-success" : ""}`} role={result.ok ? "status" : "alert"}>{result.text}</p>
        )}
      </div>

      <div className="setting-block">
        <p className="setting-label">Ding</p>
        <div className="notify-actions">
          <div className="segmented" role="radiogroup" aria-label="Reminder sound">
            <button type="button" role="radio" aria-checked={sound} className={sound ? "active" : ""} onClick={() => chooseSound(true)}>
              On
            </button>
            <button type="button" role="radio" aria-checked={!sound} className={!sound ? "active" : ""} onClick={() => chooseSound(false)}>
              Off
            </button>
          </div>
          <button type="button" className="link-button" onClick={() => playDing({ force: true })}>Play it</button>
        </div>
      </div>
    </section>
  );
}
