"use client";

import { supabase } from "@/lib/supabase";
import { forgetThisDevice } from "@/lib/pushClient";
import Sidebar from "./Sidebar";

// Share pages: signed-in people get the app's sidebar (its links open the dashboard),
// hidden or shown the same way as on the dashboard. Signed-out visitors get the page alone.
// (The page stays in the same place either way, so it isn't reloaded once the sign-in
// check finishes.)
export default function SharePageShell({ user, sidebarHidden, children }) {
  return (
    <div className="share-shell">
      {user && <Sidebar hidden={sidebarHidden} linkTo={(view) => `/dashboard#${view}`} onLogout={logOut} />}
      {children}
    </div>
  );
}

async function logOut() {
  // As on the dashboard: stop this person's reminders from reaching this browser first
  await forgetThisDevice().catch(() => {});
  const { error } = await supabase.auth.signOut();
  if (error) alert(`Could not sign out: ${error.message}`);
}
