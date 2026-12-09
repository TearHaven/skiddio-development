"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { ACCENTS, BACKGROUND_PRESETS, prepareBackgroundImage } from "@/lib/appearance";
import Icon from "./Icon";
import AccountSettings from "./AccountSettings";
import NotificationSettings from "./NotificationSettings";

const BACKGROUND_BUCKET = "user-backgrounds";
const MAX_BACKGROUND_BYTES = 5 * 1024 * 1024;
const THEMES = [
  { id: "system", label: "Match system", icon: "settings" },
  { id: "light", label: "Light", icon: "sun" },
  { id: "dark", label: "Dark", icon: "moon" },
];

export default function SettingsView({ user, onUserUpdated, userId, settings, themePreference, backgroundUrl, onThemeChange, onSave, onOpenProfile }) {
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [buffer, setBuffer] = useState(String(settings.bufferMinutes));
  const [blur, setBlur] = useState(settings.backgroundBlur);
  const [dim, setDim] = useState(settings.backgroundDim);
  const fileRef = useRef(null);
  const sliderTimer = useRef(null);

  useEffect(() => { setBuffer(String(settings.bufferMinutes)); }, [settings.bufferMinutes]);
  useEffect(() => { setBlur(settings.backgroundBlur); setDim(settings.backgroundDim); }, [settings.backgroundBlur, settings.backgroundDim]);

  async function save(patch, { quiet = false } = {}) {
    setError("");
    if (!quiet) setStatus("Saving…");
    try {
      await onSave(patch);
      setStatus("Saved");
    } catch (saveError) {
      setStatus("");
      setError(saveError.message);
    }
  }

  function chooseTheme(theme) {
    onThemeChange(theme);
    save({ theme });
  }

  function slide(patch) {
    if ("backgroundBlur" in patch) setBlur(patch.backgroundBlur);
    if ("backgroundDim" in patch) setDim(patch.backgroundDim);
    // Preview right away, store once the slider settles
    onSave(patch, { localOnly: true });
    clearTimeout(sliderTimer.current);
    sliderTimer.current = setTimeout(() => save(patch, { quiet: true }), 500);
  }

  async function removeStoredPicture() {
    if (settings.backgroundPath) {
      await supabase.storage.from(BACKGROUND_BUCKET).remove([settings.backgroundPath]);
    }
  }

  async function choosePreset(id) {
    await save({ backgroundPreset: id, backgroundPath: null });
    removeStoredPicture();
  }

  async function uploadPicture(file) {
    if (!file) return;
    setError("");
    if (!file.type.startsWith("image/")) {
      setError("Choose an image file (JPG, PNG, WebP or GIF).");
      return;
    }
    setUploading(true);
    setStatus("Uploading picture…");
    try {
      const prepared = await prepareBackgroundImage(file);
      if (prepared.size > MAX_BACKGROUND_BYTES) throw new Error("That picture is over 5 MB even after shrinking it. Try a smaller one.");
      const extension = prepared.type === "image/gif" ? "gif" : "jpg";
      const path = `${userId}/background-${crypto.randomUUID()}.${extension}`;
      const { error: uploadError } = await supabase.storage
        .from(BACKGROUND_BUCKET)
        .upload(path, prepared, { contentType: prepared.type });
      if (uploadError) {
        throw new Error(/bucket not found/i.test(uploadError.message)
          ? "Picture storage isn't set up yet. Run supabase/migrations/20261207_add_preferences_and_sharing.sql in the Supabase SQL Editor."
          : uploadError.message);
      }
      const oldPath = settings.backgroundPath;
      await save({ backgroundPath: path, backgroundPreset: null });
      if (oldPath) supabase.storage.from(BACKGROUND_BUCKET).remove([oldPath]);
    } catch (uploadError) {
      setStatus("");
      setError(uploadError.message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function clearBackground() {
    await save({ backgroundPath: null, backgroundPreset: null });
    removeStoredPicture();
  }

  function saveBuffer(e) {
    e.preventDefault();
    const bufferMinutes = parseInt(buffer, 10);
    if (!Number.isInteger(bufferMinutes) || bufferMinutes < 0 || bufferMinutes > 240) {
      setError("Enter a buffer between 0 and 240 minutes.");
      return;
    }
    save({ bufferMinutes });
  }

  const hasBackground = Boolean(settings.backgroundPath || settings.backgroundPreset);

  return (
    <div className="settings-page">
      <div className="settings-status-row" role="status" aria-live="polite">
        {error ? <p className="form-message">{error}</p> : status && <p className="muted small">{status}</p>}
      </div>

      <section className="panel" aria-labelledby="pref-heading">
        <div className="panel-heading">
          <Icon name="palette" />
          <div>
            <h4 id="pref-heading">Preferences</h4>
            <p className="muted small">How Skiddio looks on every device you sign in to.</p>
          </div>
        </div>

        <div className="setting-block">
          <p className="setting-label">Theme</p>
          <div className="segmented" role="radiogroup" aria-label="Theme">
            {THEMES.map((item) => (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={themePreference === item.id}
                className={themePreference === item.id ? "active" : ""}
                onClick={() => chooseTheme(item.id)}
              >
                <Icon name={item.icon} size={16} /> {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="setting-block">
          <p className="setting-label">Accent color</p>
          <div className="accent-row" role="radiogroup" aria-label="Accent color">
            {ACCENTS.map((accent) => (
              <button
                key={accent.value}
                type="button"
                role="radio"
                aria-checked={settings.accentColor === accent.value}
                aria-label={accent.name}
                title={accent.name}
                className={`accent-swatch ${settings.accentColor === accent.value ? "active" : ""}`}
                style={{ "--swatch": accent.value }}
                onClick={() => save({ accentColor: accent.value })}
              />
            ))}
          </div>
        </div>

        <div className="setting-block">
          <p className="setting-label">Background</p>
          <div className="background-grid">
            <button
              type="button"
              className={`background-option is-none ${!hasBackground ? "active" : ""}`}
              aria-pressed={!hasBackground}
              onClick={clearBackground}
            >
              <span>None</span>
            </button>
            {BACKGROUND_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={`background-option ${settings.backgroundPreset === preset.id ? "active" : ""}`}
                style={{ background: preset.css }}
                aria-pressed={settings.backgroundPreset === preset.id}
                onClick={() => choosePreset(preset.id)}
              >
                <span>{preset.name}</span>
              </button>
            ))}
            <button
              type="button"
              className={`background-option is-upload ${settings.backgroundPath ? "active" : ""}`}
              style={settings.backgroundPath && backgroundUrl ? { backgroundImage: `url("${backgroundUrl}")` } : undefined}
              aria-pressed={Boolean(settings.backgroundPath)}
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
            >
              <span><Icon name="image" size={16} /> {uploading ? "Uploading…" : settings.backgroundPath ? "Change picture" : "Your picture"}</span>
            </button>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden onChange={(e) => uploadPicture(e.target.files?.[0])} />
          </div>
          <p className="muted small">Pictures up to 5 MB. Large photos are shrunk before uploading.</p>
        </div>

        <div className={`setting-block slider-block ${hasBackground ? "" : "is-disabled"}`}>
          <label className="slider-row">
            <span className="setting-label">Blur</span>
            <input type="range" min="0" max="20" step="1" value={blur} disabled={!hasBackground} onChange={(e) => slide({ backgroundBlur: Number(e.target.value) })} />
            <span className="slider-value">{blur}px</span>
          </label>
          <label className="slider-row">
            <span className="setting-label">Dim</span>
            <input type="range" min="0" max="80" step="5" value={dim} disabled={!hasBackground} onChange={(e) => slide({ backgroundDim: Number(e.target.value) })} />
            <span className="slider-value">{dim}%</span>
          </label>
          <p className="muted small">Dimming darkens the picture so text and lists stay easy to read.</p>
        </div>
      </section>

      <form className="panel" onSubmit={saveBuffer} aria-labelledby="sched-heading">
        <div className="panel-heading">
          <Icon name="clock" />
          <div>
            <h4 id="sched-heading">Scheduling</h4>
            <p className="muted small">
              How the Rescheduler places tasks. Working hours are on your{" "}
              <button type="button" className="link-button" onClick={onOpenProfile}>Profile</button>.
            </p>
          </div>
        </div>
        <div className="form-group buffer-group">
          <label htmlFor="setting-buffer">Buffer between tasks (minutes)</label>
          <input type="number" min="0" max="240" id="setting-buffer" value={buffer} onChange={(e) => setBuffer(e.target.value)} />
        </div>
        <button type="submit" className="btn btn-primary btn-inline" disabled={String(settings.bufferMinutes) === buffer}>Save buffer</button>
      </form>

      <NotificationSettings userId={userId} />

      <AccountSettings user={user} onUserUpdated={onUserUpdated} />
    </div>
  );
}
