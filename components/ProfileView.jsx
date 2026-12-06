"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { formatTime } from "@/lib/tasks";
import Icon from "./Icon";

export function displayNameFor(user) {
  return user?.user_metadata?.full_name?.trim() || user?.email?.split("@")[0] || "Account";
}

export function initialsFor(user) {
  const name = displayNameFor(user);
  const parts = name.split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toUpperCase() || "?";
}

export default function ProfileView({ user, settings, onSettingsSaved, onUserUpdated }) {
  const [name, setName] = useState(user?.user_metadata?.full_name || "");
  const [savingName, setSavingName] = useState(false);
  const [nameMessage, setNameMessage] = useState(null);

  const [dayStart, setDayStart] = useState(settings.dayStart);
  const [dayEnd, setDayEnd] = useState(settings.dayEnd);
  const [savingHours, setSavingHours] = useState(false);
  const [hoursMessage, setHoursMessage] = useState(null);

  // Keep the fields in step when settings finish loading after the page opened
  useEffect(() => {
    setDayStart(settings.dayStart);
    setDayEnd(settings.dayEnd);
  }, [settings.dayStart, settings.dayEnd]);

  async function saveName(e) {
    e.preventDefault();
    setSavingName(true);
    setNameMessage(null);
    try {
      const { data, error } = await supabase.auth.updateUser({ data: { full_name: name.trim() } });
      if (error) throw error;
      onUserUpdated(data.user);
      setNameMessage({ text: "Name saved.", success: true });
    } catch (error) {
      setNameMessage({ text: `Could not save your name: ${error.message}`, success: false });
    } finally {
      setSavingName(false);
    }
  }

  async function saveHours(e) {
    e.preventDefault();
    setHoursMessage(null);
    if (!dayStart || !dayEnd || dayStart >= dayEnd) {
      setHoursMessage({ text: "Your day has to end after it starts.", success: false });
      return;
    }

    setSavingHours(true);
    try {
      const { error } = await supabase.from("user_settings").upsert({
        user_id: user.id,
        day_start: dayStart,
        day_end: dayEnd,
        buffer_minutes: settings.bufferMinutes,
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;
      onSettingsSaved({ ...settings, dayStart, dayEnd });
      setHoursMessage({ text: "Working hours saved.", success: true });
    } catch (error) {
      setHoursMessage({ text: `Could not save working hours: ${error.message}`, success: false });
    } finally {
      setSavingHours(false);
    }
  }

  const memberSince = user?.created_at
    ? new Date(user.created_at).toLocaleDateString(undefined, { month: "long", year: "numeric" })
    : null;
  const hoursChanged = dayStart !== settings.dayStart || dayEnd !== settings.dayEnd;

  return (
    <div className="profile-page">
      <section className="profile-hero panel">
        <div className="avatar avatar-lg" aria-hidden="true">{initialsFor(user)}</div>
        <div>
          <h3>{displayNameFor(user)}</h3>
          <p className="muted">{user?.email}</p>
          {memberSince && <p className="muted small">Member since {memberSince}</p>}
        </div>
      </section>

      <div className="profile-grid">
        <form className="panel" onSubmit={saveName}>
          <div className="panel-heading">
            <Icon name="user" />
            <div>
              <h4>Account</h4>
              <p className="muted small">How your name appears in Skiddio.</p>
            </div>
          </div>

          <div className="form-group">
            <label htmlFor="profile-name">Display name</label>
            <input id="profile-name" type="text" maxLength={60} placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="form-group">
            <label htmlFor="profile-email">Email</label>
            <input id="profile-email" type="email" value={user?.email || ""} disabled />
          </div>

          {nameMessage && <p className={`form-message ${nameMessage.success ? "is-success" : ""}`} role="status">{nameMessage.text}</p>}
          <button type="submit" className="btn btn-primary btn-inline" disabled={savingName}>
            {savingName ? "Saving…" : "Save name"}
          </button>
        </form>

        <form className="panel" onSubmit={saveHours}>
          <div className="panel-heading">
            <Icon name="clock" />
            <div>
              <h4>Working hours</h4>
              <p className="muted small">The Rescheduler only moves tasks into this part of your day.</p>
            </div>
          </div>

          <div className="hours-row">
            <div className="form-group">
              <label htmlFor="profile-day-start">Day starts</label>
              <input type="time" id="profile-day-start" value={dayStart} onChange={(e) => setDayStart(e.target.value)} />
            </div>
            <div className="form-group">
              <label htmlFor="profile-day-end">Day ends</label>
              <input type="time" id="profile-day-end" value={dayEnd} onChange={(e) => setDayEnd(e.target.value)} />
            </div>
          </div>
          <p className="muted small hours-summary">
            Currently {formatTime(settings.dayStart)} – {formatTime(settings.dayEnd)}
          </p>

          {hoursMessage && <p className={`form-message ${hoursMessage.success ? "is-success" : ""}`} role="status">{hoursMessage.text}</p>}
          <button type="submit" className="btn btn-primary btn-inline" disabled={savingHours || !hoursChanged}>
            {savingHours ? "Saving…" : "Save working hours"}
          </button>
        </form>
      </div>
    </div>
  );
}
