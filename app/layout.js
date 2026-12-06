import Script from "next/script";
import "./globals.css";

export const metadata = {
  title: "Skiddio - AI-Assisted Task & Schedule Manager",
  description: "Skiddio keeps your tasks and calendar in one place and automatically moves overdue tasks into your next free slot.",
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
};

// Applies the saved / system theme before first paint (no flash)
const themeInit = `
(function () {
  try {
    var saved = localStorage.getItem("skiddio-theme");
    var dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    if (saved === "dark" || ((!saved || saved === "system") && dark)) document.documentElement.setAttribute("data-theme", "dark");
    var accent = localStorage.getItem("skiddio-accent");
    if (accent && /^#[0-9a-f]{6}$/i.test(accent) && accent.toLowerCase() !== "#2563eb") {
      var n = parseInt(accent.slice(1), 16), s = document.documentElement.style;
      var mix = function (a) {
        return "#" + [16, 8, 0].map(function (sh) {
          var c = (n >> sh) & 255;
          c = a < 0 ? c * (1 + a) : c + (255 - c) * a;
          return ("0" + Math.round(c).toString(16)).slice(-2);
        }).join("");
      };
      s.setProperty("--accent-light", accent);
      s.setProperty("--accent-light-hover", mix(-0.15));
      s.setProperty("--accent-dark", mix(0.15));
      s.setProperty("--accent-dark-hover", mix(0.3));
    }
  } catch (e) {}
})();
`;

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <Script id="theme-init" strategy="beforeInteractive">{themeInit}</Script>
        {children}
      </body>
    </html>
  );
}
