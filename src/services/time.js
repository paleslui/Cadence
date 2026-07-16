// time.js — formatting helpers used by the dashboard and modules.

export function fmtClock(d = new Date()) {
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function fmtDay(d = new Date()) {
  return d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
}

// "in 12 min", "in 3 h", "in 2 days", or "now"
export function relative(target) {
  const ms = target - new Date();
  if (ms <= 0) return 'now';
  const min = Math.round(ms / 60000);
  if (min < 60) return `in ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `in ${h} h`;
  const days = Math.round(h / 24);
  return `in ${days} day${days > 1 ? 's' : ''}`;
}

// value for <input type="datetime-local"> from a Date (local, no seconds)
export function toLocalInput(d) {
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
