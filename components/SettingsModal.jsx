"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

// Mounted only while open, so the fields always start from the saved settings.
// Working hours live on the Profile page; this keeps the scheduling preferences.
export default function SettingsModal({ settings, userId, onSaved, onClose, onOpenProfile }) {
  const [buffer, setBuffer] = useState(String(settings.bufferMinutes));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function handleSave() {
    const bufferMinutes = parseInt(buffer, 10);
    if (!Number.isInteger(bufferMinutes) || bufferMinutes < 0) {
      setError("Enter a buffer of 0 minutes or more.");
      return;
    }

    setSaving(true);
    setError("");
    try {
      const { error: saveError } = await supabase.from("user_settings").upsert({
        user_id: userId,
        day_start: settings.dayStart,
        day_end: settings.dayEnd,
        buffer_minutes: bufferMinutes,
        updated_at: new Date().toISOString(),
      });
      if (saveError) throw saveError;

      onSaved({ ...settings, bufferMinutes });
      onClose();
    } catch (saveError) {
      setError(`Could not save settings: ${saveError.message}`);
      setSaving(false);
    }
  }

  return (
    <div className="auth-wrapper settings-overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="auth-card settings-card" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <h2 id="settings-title">Settings</h2>
        <p className="settings-hint">Scheduling preferences for the Rescheduler.</p>

        <div className="form-group">
          <label htmlFor="setting-buffer">Buffer between tasks (minutes)</label>
          <input type="number" min="0" id="setting-buffer" value={buffer} onChange={(e) => setBuffer(e.target.value)} />
        </div>

        <p className="settings-hint">
          Looking for working hours?{" "}
          <button type="button" className="link-button" onClick={() => { onClose(); onOpenProfile(); }}>They're on your Profile now.</button>
        </p>

        {error && <p className="auth-error" role="alert">{error}</p>}

        <div className="settings-actions">
          <button type="button" className="btn btn-primary" disabled={saving} onClick={handleSave}>Save settings</button>
          <button type="button" className="btn btn-cancel" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
