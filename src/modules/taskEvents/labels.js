// modules/taskEvents/labels.js — how task-event times read on screen.
//
// Locale-dependent (the day names), so kept out of the pure model: the same
// instant reads as "09:00" today, "tomorrow 09:00", or "Mon 12 Oct 09:00"
// further off — the planner's own dayLabel, and the 24-hour clock every
// schedule and calendar time in the app is written in.
import { dateKey, dayLabel } from '../planner/model.js';
import { toMs } from './model.js';

const pad = n => String(n).padStart(2, '0');

// The clock in the fixed 24-hour form the schedule line and the calendar's
// own times use — one row must not say '06:00 PM' above '18:00'.
const clockOf = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** '09:00' today, 'tomorrow 09:00', 'Mon 12 Oct 09:00' otherwise. */
export function whenLabel(at, now = new Date()) {
  const d = new Date(toMs(at));
  if (Number.isNaN(d.getTime())) return '';
  const key = dateKey(d);
  return key === dateKey(new Date(toMs(now))) ? clockOf(d) : `${dayLabel(key)} ${clockOf(d)}`;
}

/** An event's title for one of its runs — the run's own copy once it's gone. */
export function titleFor(events, run) {
  const ev = (events || []).find(e => e && e.id === run.eventId);
  return (ev && ev.title) || run.title || 'Untitled event';
}

/** The value an <input type="datetime-local"> holds for an instant. */
export function localInputOf(at) {
  const d = new Date(toMs(at));
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
