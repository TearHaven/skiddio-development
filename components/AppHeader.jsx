"use client";

import Icon from "./Icon";
import NotificationBell from "./NotificationBell";
import { displayNameFor, initialsFor } from "./ProfileView";
import { SidebarToggle } from "./Sidebar";

export default function AppHeader({ user, onReschedule, autoReschedule, onToggleAuto, onOpenProfile, notifications, sidebarHidden, onToggleSidebar }) {
  return (
    <header className="app-header">
      <div className="app-brand">
        <SidebarToggle hidden={sidebarHidden} onToggle={onToggleSidebar} />
        <span className="app-brand-mark" aria-hidden="true"><Icon name="board" size={16} /></span>
        Skiddio
      </div>

      <div className="app-header-actions">
        <button
          type="button"
          className={`header-btn header-btn-auto ${autoReschedule ? "is-on" : ""}`}
          onClick={onToggleAuto}
          aria-pressed={autoReschedule}
          title="When on, overdue tasks are moved into free time automatically every minute"
        >
          <span className="auto-dot" aria-hidden="true" /> <span>Auto {autoReschedule ? "on" : "off"}</span>
        </button>
        <button type="button" className="header-btn header-btn-primary" onClick={onReschedule}>
          <Icon name="refresh" size={16} /> <span>Rescheduler</span>
        </button>
        <NotificationBell user={user} {...notifications} />
        <button type="button" className="avatar avatar-btn" onClick={onOpenProfile} title={`${displayNameFor(user)} — Profile`} aria-label="Open your profile">
          {initialsFor(user)}
        </button>
      </div>
    </header>
  );
}
