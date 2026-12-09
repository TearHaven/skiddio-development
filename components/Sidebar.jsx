"use client";

import { useState } from "react";
import Icon from "./Icon";

const WORKSPACE_LINKS = [
  { id: "board", label: "Board", icon: "board" },
  { id: "calendar", label: "Calendar", icon: "calendar" },
  { id: "notes", label: "Notes", icon: "notes" },
  { id: "shared", label: "Shared with me", icon: "users" },
];

// The button that hides or shows the sidebar (see hooks/useSidebar.js)
export function SidebarToggle({ hidden, onToggle }) {
  const label = hidden ? "Show sidebar" : "Hide sidebar";
  return (
    <button
      type="button"
      className="sidebar-toggle"
      onClick={onToggle}
      aria-controls="app-sidebar"
      aria-expanded={!hidden}
      aria-label={label}
      title={label}
    >
      <Icon name="menu" />
    </button>
  );
}

// On the dashboard the links switch views (onViewChange). On other pages, `linkTo`
// gives each one an address on the dashboard instead.
export default function Sidebar({ view = null, onViewChange, onLogout, badges = {}, hidden = false, linkTo = null }) {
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
    const content = (
      <>
        <Icon name={icon} /> <span>{label}</span>
        {badge > 0 && <span className="side-badge" aria-hidden="true">{badge > 99 ? "99+" : badge}</span>}
      </>
    );
    if (linkTo) {
      // A plain link (a full page load), so the dashboard is sure to see the #view
      return (
        <a key={id} className="side-link" href={linkTo(id)} aria-label={badge ? `${label}, ${badge} new` : undefined}>
          {content}
        </a>
      );
    }
    return (
      <button
        key={id}
        type="button"
        className={`side-link ${view === id ? "active" : ""}`}
        aria-current={view === id ? "page" : undefined}
        aria-label={badge ? `${label}, ${badge} new` : undefined}
        onClick={() => onViewChange(id)}
      >
        {content}
      </button>
    );
  };

  return (
    <aside id="app-sidebar" className="sidebar" hidden={hidden}>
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
