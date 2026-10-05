// modules/taskEvents/labels.js — how task-event times read on screen.
//
// Locale-formatted, so kept out of the pure model: the same instant reads as
// "09:00" today, "tomorrow 09:00", or "Mon 12 Oct 09:00" further off — the
// planner's own dayLabel and the app's clock format, so a time here looks
// like a time anywhere else in Cadence.
import { fmtClock } from '../../services/time.js';
import { dateKey, dayLabel } from '../planner/model.js';
import { toMs } from './model.js';

/** '09:00' today, 'tomorrow 09:00', 'Mon 12 Oct 09:00' otherwise. */
export function whenLabel(at, now = new Date()) {
  const d = new Date(toMs(at));
  if (Number.isNaN(d.getTime())) return '';
  const key = dateKey(d);
  return key === dateKey(new Date(toMs(now))) ? fmtClock(d) : `${dayLabel(key)} ${fmtClock(d)}`;
}

/** An event's title for one of its runs — the run's own copy once it's gone. */
export function titleFor(events, run) {
  const ev = (events || []).find(e => e && e.id === run.eventId);
  return (ev && ev.title) || run.title || 'Untitled event';
}

const pad = n => String(n).padStart(2, '0');

/** The value an <input type="datetime-local"> holds for an instant. */
export function localInputOf(at) {
  const d = new Date(toMs(at));
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
