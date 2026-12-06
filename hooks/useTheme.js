"use client";

import { useCallback, useEffect, useState } from "react";
import { THEME_KEY, applyTheme } from "@/lib/appearance";

// The first data-theme value is set before paint by the script in app/layout.js.
// `preference` is what the person picked (light / dark / system); `theme` is what's showing.
export default function useTheme() {
  const [preference, setPreferenceState] = useState("system");
  const [theme, setTheme] = useState("light");

  useEffect(() => {
    let saved = "system";
    try { saved = localStorage.getItem(THEME_KEY) || "system"; } catch (e) { /* storage unavailable */ }
    setPreferenceState(saved);
    setTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light");
  }, []);

  // Follow the operating system while the preference is "system"
  useEffect(() => {
    if (preference !== "system") return undefined;
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setTheme(applyTheme("system"));
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [preference]);

  const setPreference = useCallback((next) => {
    setPreferenceState(next);
    setTheme(applyTheme(next));
  }, []);

  const toggleTheme = useCallback(() => {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    setPreference(next);
    return next;
  }, [setPreference]);

  return { theme, preference, setPreference, toggleTheme };
}
