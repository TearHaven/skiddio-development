"use client";

import { useEffect, useRef } from "react";
import { NOTE_COLORS, DEFAULT_NOTE_COLOR } from "@/lib/noteColors";

// Popover with the preset note colors. Closes on outside click or Escape.
export default function ColorMenu({ value, onPick, onClose, placement = "below" }) {
  const ref = useRef(null);
  const current = (value || DEFAULT_NOTE_COLOR).toLowerCase();

  useEffect(() => {
    function onPointer(event) {
      // The anchor holds the toggle button too, so clicking it doesn't close and reopen the menu
      if (!ref.current?.parentElement?.contains(event.target)) onClose();
    }
    function onKey(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    }
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [onClose]);

  return (
    <div ref={ref} className={`color-menu color-menu--${placement}`} role="menu" aria-label="Note color" onClick={(e) => e.stopPropagation()}>
      {NOTE_COLORS.map((color) => (
        <button
          key={color.light}
          type="button"
          role="menuitemradio"
          aria-checked={current === color.light}
          className={`color-swatch ${color.dark ? "" : "is-default"} ${current === color.light ? "active" : ""}`}
          style={{ "--swatch": color.light, "--swatch-dark": color.dark || "transparent" }}
          title={color.name}
          aria-label={color.name}
          onClick={() => { onPick(color.light); onClose(); }}
        />
      ))}
    </div>
  );
}
