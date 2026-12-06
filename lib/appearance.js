// Theme, accent color and background picture: applying them to the page and
// remembering them locally so the next visit paints correctly before Supabase loads.

export const THEME_KEY = "skiddio-theme"; // "light" | "dark" | "system"
export const ACCENT_KEY = "skiddio-accent";
export const DEFAULT_ACCENT = "#2563eb";

export const ACCENTS = [
  { name: "Blue", value: "#2563eb" },
  { name: "Violet", value: "#7c3aed" },
  { name: "Pink", value: "#db2777" },
  { name: "Red", value: "#dc2626" },
  { name: "Orange", value: "#ea580c" },
  { name: "Green", value: "#16a34a" },
  { name: "Teal", value: "#0d9488" },
  { name: "Slate", value: "#475569" },
];

export const BACKGROUND_PRESETS = [
  { id: "ocean", name: "Ocean", css: "linear-gradient(135deg, #0c66e4 0%, #6e5dc6 100%)" },
  { id: "sunset", name: "Sunset", css: "linear-gradient(135deg, #f97316 0%, #db2777 55%, #7c3aed 100%)" },
  { id: "forest", name: "Forest", css: "linear-gradient(135deg, #065f46 0%, #16a34a 60%, #a3e635 100%)" },
  { id: "dusk", name: "Dusk", css: "linear-gradient(160deg, #1e1b4b 0%, #4c1d95 50%, #be185d 100%)" },
  { id: "sand", name: "Sand", css: "linear-gradient(135deg, #fde68a 0%, #f59e0b 50%, #b45309 100%)" },
  { id: "aurora", name: "Aurora", css: "radial-gradient(circle at 20% 20%, #22d3ee 0%, transparent 45%), radial-gradient(circle at 80% 30%, #a855f7 0%, transparent 45%), radial-gradient(circle at 50% 90%, #10b981 0%, transparent 50%), #0f172a" },
];

export function presetCss(id) {
  return BACKGROUND_PRESETS.find((preset) => preset.id === id)?.css || null;
}

export function resolveTheme(preference) {
  if (preference === "light" || preference === "dark") return preference;
  return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function applyTheme(preference) {
  const resolved = resolveTheme(preference);
  if (resolved === "dark") document.documentElement.setAttribute("data-theme", "dark");
  else document.documentElement.removeAttribute("data-theme");
  try { localStorage.setItem(THEME_KEY, preference); } catch (e) { /* storage unavailable */ }
  return resolved;
}

function shade(hex, amount) {
  const value = parseInt(hex.slice(1), 16);
  const channel = (shift) => {
    const c = (value >> shift) & 255;
    const next = amount < 0 ? c * (1 + amount) : c + (255 - c) * amount;
    return Math.round(Math.min(255, Math.max(0, next)));
  };
  return `#${[16, 8, 0].map((shift) => channel(shift).toString(16).padStart(2, "0")).join("")}`;
}

export function applyAccent(hex) {
  const accent = /^#[0-9a-f]{6}$/i.test(hex || "") ? hex : DEFAULT_ACCENT;
  const root = document.documentElement.style;
  if (accent.toLowerCase() === DEFAULT_ACCENT) {
    root.removeProperty("--accent-light");
    root.removeProperty("--accent-light-hover");
    root.removeProperty("--accent-dark");
    root.removeProperty("--accent-dark-hover");
  } else {
    root.setProperty("--accent-light", accent);
    root.setProperty("--accent-light-hover", shade(accent, -0.15));
    root.setProperty("--accent-dark", shade(accent, 0.15));
    root.setProperty("--accent-dark-hover", shade(accent, 0.3));
  }
  try { localStorage.setItem(ACCENT_KEY, accent); } catch (e) { /* storage unavailable */ }
}

// Shrink big photos before upload so backgrounds load fast
export async function prepareBackgroundImage(file, maxSide = 2560) {
  if (file.type === "image/gif") return file;
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  return new File([blob], "background.jpg", { type: "image/jpeg" });
}
