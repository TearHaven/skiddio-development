"use client";

import { useState } from "react";
import Icon from "./Icon";

const WORKSPACE_LINKS = [
  { id: "board", label: "Board", icon: "board" },
  { id: "calendar", label: "Calendar", icon: "calendar" },
  { id: "notes", label: "Notes", icon: "notes" },
  { id: "shared", label: "Shared with me", icon: "users" },
];

export default function Sidebar({ view, onViewChange, onLogout, badges = {} }) {
  const [loggingOut, setLoggingOut] = useState(false);

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await onLogout();
    } finally {
      setLoggingOut(false);
    }
  }

  const link = ({ id, label, icon }) => {
    const badge = badges[id] || 0;
    return (
      <button
        key={id}
        type="button"
        className={`side-link ${view === id ? "active" : ""}`}
        aria-current={view === id ? "page" : undefined}
        aria-label={badge ? `${label}, ${badge} new` : undefined}
        onClick={() => onViewChange(id)}
      >
        <Icon name={icon} /> <span>{label}</span>
        {badge > 0 && <span className="side-badge" aria-hidden="true">{badge > 99 ? "99+" : badge}</span>}
      </button>
    );
  };

  return (
    <aside className="sidebar">
      <nav className="side-nav" aria-label="Main">
        <p className="side-heading">Workspace</p>
        {WORKSPACE_LINKS.map(link)}

        <p className="side-heading">Account</p>
        {link({ id: "profile", label: "Profile", icon: "user" })}
        {link({ id: "settings", label: "Settings", icon: "settings" })}
      </nav>

      <button type="button" className="side-link side-logout" disabled={loggingOut} onClick={handleLogout}>
        <Icon name="logout" /> <span>{loggingOut ? "Logging out…" : "Log out"}</span>
      </button>
    </aside>
  );
}
