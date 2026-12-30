// modules/reminders/model.js — pure logic for the alarm reminders.
//
// A reminder is a FULL-SCREEN alarm (services/alarmBridge.js → the native
// engine), not a quiet notification. It is device-local (never synced): the
// alarms live on the phone, where they fire. Each one is either
//   · recurring  — a set of weekdays (one = weekly, all seven = every day), or
//   · one-off    — a specific date, after which it disables itself.
// and it carries a time of day, an on/off state, and (later) its own wallpaper.
import { makeId } from '../../services/scheduler.js';

// getDay() indices: 0 = Sunday … 6 = Saturday. Stored as-is for easy date math.
export const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const DOW_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
// Monday-first order for the editor's chips.
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

export function dateKey(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function fromKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function newAlarm(partial = {}) {
  const now = new Date().toISOString();
  return {
    id: makeId('reminders'),
    label: '',
    time: '09:00',            // 'HH:MM', 24-hour
    days: [],                 // getDay indices; non-empty ⇒ recurring
    date: null,               // 'YYYY-MM-DD' ⇒ one-off (used when days is empty)
    enabled: true,
    image: null,              // a wallpaper filename in the app's data dir (added later)
    images: [],               // a set of wallpaper filenames; a recurring alarm shows a random one each time
    alarmIds: [],             // the native occurrence alarms currently scheduled
    scheduledThrough: null,   // ISO of the furthest occurrence scheduled
    vibration: null,          // web-vibration pattern [buzz,pause,…]; null = app default
    vibrationName: null,      // its display label
    cls: '1',                 // alarm class '1'|'2'|'3' — which Android channel/sound it rings on
    createdAt: now,
    updatedAt: now,
    ...partial
  };
}

export function isRecurring(a) { return !!(a && a.days && a.days.length > 0); }

// The background images for an alarm: its set, or its single legacy image, or none.
export function imagesOf(a) {
  if (a && Array.isArray(a.images) && a.images.length) return a.images;
  if (a && a.image) return [a.image];
  return [];
}

// Old notification reminders ({ id, title, at }) migrated to a disabled one-off
// so nothing is lost and nothing silently turns into a full-screen alarm.
export function migrate(items) {
  return (items || []).map(it => {
    if (!it || it.time) return it;              // already the new shape
    const at = it.at ? new Date(it.at) : null;
    const time = at && !Number.isNaN(at.getTime())
      ? `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`
      : '09:00';
    return {
      id: it.id || makeId('reminders'),
      label: it.title || 'Reminder',
      time, days: [], date: at ? dateKey(at) : null,
      enabled: false, image: null, alarmIds: [], scheduledThrough: null,
      createdAt: it.at || new Date().toISOString(), updatedAt: new Date().toISOString()
    };
  });
}

/** 'Today' / 'Tomorrow' / 'Fri 11 Dec' for a date key. */
export function dayLabel(key, now = new Date()) {
  const today = dateKey(now);
  const tomorrow = dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  if (key === today) return 'Today';
  if (key === tomorrow) return 'Tomorrow';
  return fromKey(key).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
}

/** The repeat line under a row: 'Every day' / 'Thursday' / 'Mon, Wed, Fri' / a date. */
export function repeatLabel(a, now = new Date()) {
  if (isRecurring(a)) {
    if (a.days.length === 7) return 'Every day';
    if (a.days.length === 1) return DOW_FULL[a.days[0]];
    return WEEK_ORDER.filter(d => a.days.includes(d)).map(d => DOW[d]).join(', ');
  }
  if (a.date) return dayLabel(a.date, now);
  return 'Not set';
}

/** The time split into 12-hour text + AM/PM, for the big row display. */
export function timeParts(time) {
  const [h, m] = (time || '09:00').split(':').map(Number);
  const suffix = h < 12 ? 'AM' : 'PM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return { text: `${h12}:${String(m).padStart(2, '0')}`, suffix };
}

/**
 * The occurrences (Date[]) strictly after `from`, within `horizonDays`, capped
 * at `max`. A recurring alarm yields its matching weekdays; a one-off yields its
 * single date if still ahead. The window is re-topped-up as it drains (reconcile).
 */
export function occurrencesOf(a, from = new Date(), horizonDays = 21, max = 15) {
  const out = [];
  const [h, m] = (a.time || '09:00').split(':').map(Number);
  if (isRecurring(a)) {
    for (let i = 0; i <= horizonDays && out.length < max; i++) {
      const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i, h, m, 0, 0);
      if (a.days.includes(d.getDay()) && d > from) out.push(d);
    }
  } else if (a.date) {
    const d = fromKey(a.date);
    d.setHours(h, m, 0, 0);
    if (d > from) out.push(d);
  }
  return out;
}

/** Whether an enabled alarm lands on a given day key — for the calendar. */
export function occursOnKey(a, key) {
  if (!a || !a.enabled) return false;
  if (isRecurring(a)) return a.days.includes(fromKey(key).getDay());
  return a.date === key;
}

/** Why an alarm can't be saved, or null. */
export function alarmProblem(a, now = new Date()) {
  if (!a.time || !/^\d{2}:\d{2}$/.test(a.time)) return 'time';
  if (isRecurring(a)) return null;
  if (!a.date) return 'when';
  const [h, m] = a.time.split(':').map(Number);
  const d = fromKey(a.date); d.setHours(h, m, 0, 0);
  if (!(d > now)) return 'past';
  return null;
}
