"use client";

import { useState } from "react";
import Icon from "./Icon";

const WORKSPACE_LINKS = [
  { id: "board", label: "Board", icon: "board" },
  { id: "calendar", label: "Calendar", icon: "calendar" },
  { id: "notes", label: "Notes", icon: "notes" },
];

export default function Sidebar({ view, onViewChange, onOpenSettings, onLogout }) {
  const [loggingOut, setLoggingOut] = useState(false);

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await onLogout();
    } finally {
      setLoggingOut(false);
    }
  }

  const link = ({ id, label, icon }) => (
    <button
      key={id}
      type="button"
      className={`side-link ${view === id ? "active" : ""}`}
      aria-current={view === id ? "page" : undefined}
      onClick={() => onViewChange(id)}
    >
      <Icon name={icon} /> <span>{label}</span>
    </button>
  );

  return (
    <aside className="sidebar">
      <nav className="side-nav" aria-label="Main">
        <p className="side-heading">Workspace</p>
        {WORKSPACE_LINKS.map(link)}

        <p className="side-heading">Account</p>
        {link({ id: "profile", label: "Profile", icon: "user" })}
        <button type="button" className="side-link" onClick={onOpenSettings}>
          <Icon name="settings" /> <span>Settings</span>
        </button>
      </nav>

      <button type="button" className="side-link side-logout" disabled={loggingOut} onClick={handleLogout}>
        <Icon name="logout" /> <span>{loggingOut ? "Logging out…" : "Log out"}</span>
      </button>
    </aside>
  );
}
