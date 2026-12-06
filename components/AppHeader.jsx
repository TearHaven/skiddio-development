"use client";

import Icon from "./Icon";
import { displayNameFor, initialsFor } from "./ProfileView";

export default function AppHeader({ user, theme, onToggleTheme, onReschedule, onOpenProfile }) {
  return (
    <header className="app-header">
      <div className="app-brand">
        <span className="app-brand-mark" aria-hidden="true"><Icon name="board" size={16} /></span>
        Skiddio
      </div>

      <div className="app-header-actions">
        <button type="button" className="header-btn header-btn-primary" onClick={onReschedule}>
          <Icon name="refresh" size={16} /> <span>Rescheduler</span>
        </button>
        <button
          type="button"
          className="header-icon-btn"
          onClick={onToggleTheme}
          aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
          title={theme === "dark" ? "Light mode" : "Dark mode"}
        >
          <Icon name={theme === "dark" ? "sun" : "moon"} />
        </button>
        <button type="button" className="avatar avatar-btn" onClick={onOpenProfile} title={`${displayNameFor(user)} — Profile`} aria-label="Open your profile">
          {initialsFor(user)}
        </button>
      </div>
    </header>
  );
}
