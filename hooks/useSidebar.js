"use client";

// Whether the sidebar is hidden. Remembered in this browser and shared by every page
// of Skiddio (the dashboard and the share pages), including other open tabs.

import { useCallback, useSyncExternalStore } from "react";

const KEY = "skiddio-sidebar";
const CHANGE = "skiddio-sidebar-change";
let fallback = false; // used when this browser won't let us store it

function isHidden() {
  try {
    return localStorage.getItem(KEY) === "hidden";
  } catch {
    return fallback;
  }
}

function subscribe(onChange) {
  const fromOtherTab = (event) => {
    if (event.key === KEY) onChange();
  };
  window.addEventListener("storage", fromOtherTab);
  window.addEventListener(CHANGE, onChange);
  return () => {
    window.removeEventListener("storage", fromOtherTab);
    window.removeEventListener(CHANGE, onChange);
  };
}

export default function useSidebar() {
  // Shown while the page is put together on the server; this browser's choice right after
  const hidden = useSyncExternalStore(subscribe, isHidden, () => false);

  const toggle = useCallback(() => {
    const next = !isHidden();
    fallback = next;
    try {
      localStorage.setItem(KEY, next ? "hidden" : "shown");
    } catch {
      // Not stored: it still applies until the page is closed
    }
    window.dispatchEvent(new Event(CHANGE));
  }, []);

  return { hidden, toggle };
}
