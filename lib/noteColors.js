// Note colors. The light value is what gets stored in notes.background_color;
// dark mode swaps in a deeper shade of the same hue so text stays readable.
export const NOTE_COLORS = [
  { name: "Default", light: "#ffffff", dark: null },
  { name: "Coral", light: "#f8b4ab", dark: "#6e2330" },
  { name: "Peach", light: "#f6c39a", dark: "#6a3418" },
  { name: "Sand", light: "#fff8c5", dark: "#6e4b0b" },
  { name: "Mint", light: "#d9f2cf", dark: "#28503c" },
  { name: "Sage", light: "#bfe0d6", dark: "#165c57" },
  { name: "Sky", light: "#d6e6f0", dark: "#275c73" },
  { name: "Ocean", light: "#b5cfe0", dark: "#2a4357" },
  { name: "Lavender", light: "#dac8e3", dark: "#4a3160" },
  { name: "Blush", light: "#f5e0dc", dark: "#683a4e" },
  { name: "Clay", light: "#e8e0cf", dark: "#4b443a" },
  { name: "Stone", light: "#ececef", dark: "#2c2e33" },
];

export const DEFAULT_NOTE_COLOR = NOTE_COLORS[0].light;

// CSS custom properties for a note's background in both themes.
export function noteColorStyle(stored) {
  const value = (stored || DEFAULT_NOTE_COLOR).toLowerCase();
  const match = NOTE_COLORS.find((color) => color.light === value);
  if (match) {
    return match.dark
      ? { "--note-bg": match.light, "--note-bg-dark": match.dark }
      : {};
  }
  // A custom color from the old color picker: keep it as-is with dark text.
  return { "--note-bg": value, "--note-bg-dark": value, "--note-fg-dark": "#1e293b" };
}

export function isDefaultNoteColor(stored) {
  return !stored || stored.toLowerCase() === DEFAULT_NOTE_COLOR;
}
