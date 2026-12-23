// modules/reminders/vibrations.js — alarm vibration patterns.
//
// Each pattern is a Web-Vibration-API array [buzz, pause, buzz, pause, …] in ms,
// starting with a buzz. navigator.vibrate(pattern) plays it once — the editor's
// feel-it preview. For the native full-screen alarm the same pattern becomes an
// Android waveform (a leading 0 prepended) and loops until the alarm is answered
// (alarmBridge.js → CadenceAlarmActivity).
export const PATTERNS = [
  { id: 'standard',  label: 'Standard',   pattern: [700, 700] },
  { id: 'gentle',    label: 'Gentle',     pattern: [140, 520, 140, 520] },
  { id: 'pulse',     label: 'Pulse',      pattern: [180, 150, 180, 150, 180, 150, 180] },
  { id: 'heartbeat', label: 'Heartbeat',  pattern: [90, 110, 90, 600, 90, 110, 90] },
  { id: 'sos',       label: 'SOS',        pattern: [140, 120, 140, 120, 140, 300, 360, 120, 360, 120, 360, 300, 140, 120, 140, 120, 140] },
  { id: 'escalate',  label: 'Escalating', pattern: [70, 320, 130, 260, 220, 200, 340, 150, 500, 110, 700] },
  // A coin dropped on a table and spinning to rest: a clink, then ticks that
  // come faster and faster as it loses energy, then one settle as it lies flat.
  { id: 'coin',      label: 'Coin',       pattern: [60, 250, 40, 210, 40, 170, 38, 135, 36, 105, 34, 80, 32, 60, 30, 45, 28, 36, 26, 30, 26, 26, 26, 24, 30, 40, 200] }
];

export const DEFAULT_LABEL = 'Standard';

export function patternByLabel(label) {
  const p = PATTERNS.find((x) => x.label === label);
  return p ? p.pattern : null;
}

// Web pattern [buzz, pause, …] → Android waveform CSV "0,buzz,pause,…" (off-first).
export function toWaveformCsv(pattern) {
  if (!Array.isArray(pattern) || !pattern.length) return '';
  return [0, ...pattern.map((n) => Math.max(0, Math.round(n)))].join(',');
}

// Play a pattern now if the device supports it (the editor preview). A no-op
// where the Vibration API is missing (desktop, some browsers).
export function previewVibration(pattern) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(0);          // cancel anything still running
      navigator.vibrate(pattern);
    }
  } catch { /* ignore */ }
}
