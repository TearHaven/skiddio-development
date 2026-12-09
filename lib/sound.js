// The reminder "ding", made with Web Audio (no sound file to load).
//
// Browsers only allow a page to make sound after someone has clicked or typed on it,
// so the first click anywhere unlocks it; after that it plays even in a background tab.

const SOUND_KEY = "skiddio-sound";
let context = null;

export function soundEnabled() {
  try {
    return localStorage.getItem(SOUND_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setSoundEnabled(on) {
  try {
    localStorage.setItem(SOUND_KEY, on ? "on" : "off");
  } catch { /* storage unavailable: keep the default */ }
}

function audioContext() {
  if (typeof window === "undefined") return null;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null;
  if (!context) context = new AudioContextClass();
  return context;
}

// Call once; returns a function that removes the listeners
export function unlockSoundOnFirstGesture() {
  if (typeof window === "undefined") return () => {};
  function unlock() {
    audioContext()?.resume?.().catch(() => {});
    cleanup();
  }
  function cleanup() {
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
  }
  window.addEventListener("pointerdown", unlock);
  window.addEventListener("keydown", unlock);
  return cleanup;
}

// Two bright bell notes. Returns false when sound is off or not available.
export function playDing({ force = false } = {}) {
  if (!force && !soundEnabled()) return false;
  const ctx = audioContext();
  if (!ctx) return false;
  if (ctx.state === "running") {
    ringBell(ctx);
    return true;
  }
  // Not allowed to make sound yet (no click on the page so far). The browser would hold
  // the ding until the first click; ring only if it starts right away.
  const asked = Date.now();
  ctx.resume().then(() => {
    if (Date.now() - asked < 1000) ringBell(ctx);
  }).catch(() => {});
  return true;
}

function ringBell(ctx) {
  const start = ctx.currentTime + 0.02;
  for (const [frequency, delay, length] of [[1046.5, 0, 0.9], [1568, 0.15, 1.1]]) {
    const at = start + delay;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.2, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    gain.connect(ctx.destination);

    // The note plus a quiet overtone, which makes it sound like a bell rather than a beep
    for (const [multiple, level] of [[1, 1], [2.76, 0.18]]) {
      const tone = ctx.createOscillator();
      const toneGain = ctx.createGain();
      tone.type = "sine";
      tone.frequency.setValueAtTime(frequency * multiple, at);
      toneGain.gain.value = level;
      tone.connect(toneGain).connect(gain);
      tone.start(at);
      tone.stop(at + length + 0.05);
    }
  }
}
