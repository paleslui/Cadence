// modules/calendar/entryAlarms.js — which OS alarms calendar entries want, as data.
//
// Pure. Given the entries: which reminders SHOULD be queued; given what this
// device has already queued: what to cancel, what to add, and what to simply
// forget. entryStore.js does the scheduling — the policy lives here so it can
// be tested without a device, the split taskEvents/alarms.js and the
// planner's plannedAlarms() make for the same reason.
//
// One alarm per entry at most: its reminder, `reminderMinutes` before its
// start — and only one still AHEAD. A reminder whose moment has passed is
// never scheduled: an edit that moves an event to an hour from now with a
// two-hour reminder sets nothing, rather than firing at once about something
// that is not starting yet.
//
// An alarm is keyed by its entry AND its moment (`cal_x@<ISO>`), so moving an
// event is a different alarm: the old one is cancelled while it is still
// pending, and simply forgotten once it has fired — cancelling a delivered
// notification would pull it out of the tray, and "Dentist at 14:00" is still
// true of the reminder that said it. Renaming an event whose reminder is
// still ahead is the same alarm with new words: cancelled and set again.
//
// The book (`calendarEntries.alarms`) is DEVICE-LOCAL and never synced: an
// alarm is this device's business, and the other device sets its own from the
// same synced entries — which is also how an edit made there reaches the alarm
// here, on the next pass after the sync that brings it.
import { addDaysKey, dayKeyOf, isLive, reminderAt, reminderLabel, timeLabel, toMs } from './entries.js';

const iso = ms => new Date(ms).toISOString();

// How far ahead reminders are queued, and how many at most. The OS caps how
// many alarms an app may hold (around 500 on Android), and the planner and
// task events queue theirs too; the window is topped up on every pass — at
// start, on every return, on the clock tick — so nothing inside it is missed.
export const HORIZON_DAYS = 62;
export const MAX_QUEUED = 64;

// How the start reads from the moment the reminder fires: "at 14:00" the same
// day, "tomorrow at 14:00", "in 3 days, at 14:00". Fixed-format and
// locale-free: the text is written once, when the alarm is set.
function fromThen(entry, firesAt) {
  const fireDay = dayKeyOf(new Date(firesAt));
  if (fireDay === entry.date) return `at ${entry.time}`;
  if (addDaysKey(fireDay, 1) === entry.date) return `tomorrow at ${entry.time}`;
  let n = 1;
  while (n < 60 && addDaysKey(fireDay, n) !== entry.date) n++;
  return `in ${n} days, at ${entry.time}`;
}

const firstLines = (text, max = 280) => {
  const t = String(text || '').trim();
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
};

/**
 * The alarm for one entry's reminder, due at `at` (reminderAt). `body` is the
 * collapsed line — and the label of its node on the home screen's spine — so
 * it carries the title itself; `largeBody` is what pulling the notification
 * open shows (scheduler.js forwards it to Android's BigTextStyle).
 */
export function reminderAlarm(entry, at = reminderAt(entry)) {
  const title = entry.title || 'Calendar entry';
  const starts = entry.reminderMinutes === 0 ? 'starts now' : fromThen(entry, at);
  const where = [timeLabel(entry), entry.location].filter(Boolean).join(' · ');
  return {
    key: `${entry.id}@${iso(at)}`,
    entryId: entry.id,
    at: iso(at),
    title,
    body: `${title} ${starts}`,
    largeBody: [`${title} ${starts}.`, where, firstLines(entry.note)].filter(Boolean).join('\n'),
    summaryText: `Calendar · ${reminderLabel(entry.reminderMinutes).toLowerCase()}`
  };
}

/** Every reminder that should be queued at `now`: still ahead, inside the window, soonest first. */
export function desiredEntryAlarms(entries, now = new Date()) {
  const n = toMs(now);
  const until = n + HORIZON_DAYS * 86400000;
  const out = [];
  for (const e of entries || []) {
    if (!isLive(e)) continue;
    const at = reminderAt(e);
    if (at == null || !(at > n) || at > until) continue;
    out.push(reminderAlarm(e, at));
  }
  return out
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .slice(0, MAX_QUEUED);
}

/** Everything that, if it changed, means the queued notification is stale. */
export function signature(a) {
  return [a.at, a.title, a.body, a.largeBody, a.summaryText].join('\u0001');
}

/**
 * Bring this device's book in line with what should be queued.
 *
 *   stored  { [key]: { id, entryId, at, sig } } — what this device queued
 *   desired desiredEntryAlarms(...)
 *
 * Returns { cancel: [{ key, id }], schedule: [alarm], keep: { [key]: entry } };
 * `keep` is the book after cancelling, before the new ones are added.
 *
 *   · fired (its moment has come): forgotten, NEVER cancelled — on Android a
 *     cancel also takes a delivered notification out of the tray;
 *   · still pending and still wanted with the same words: kept;
 *   · still pending but changed (a rename, a new place) or no longer wanted
 *     (moved, reminder taken off, deleted): cancelled;
 *   · wanted and not kept: scheduled — and only ever for a moment ahead.
 */
export function planEntryAlarms(stored, desired, now = new Date()) {
  const n = toMs(now);
  const want = new Map((desired || []).map(a => [a.key, a]));
  const cancel = [];
  const keep = {};
  for (const [key, have] of Object.entries(stored || {})) {
    if (!have || typeof have !== 'object') continue;
    if (!(toMs(have.at) > n)) continue;                    // fired: forget, leave it in the tray
    const w = want.get(key);
    if (w && have.sig === signature(w)) keep[key] = have;
    else cancel.push({ key, id: have.id });
  }
  const schedule = (desired || []).filter(a => !keep[a.key] && toMs(a.at) > n);
  return { cancel, schedule, keep };
}

/**
 * Check the book against the OS queue (`pending`: scheduler.pending(), or
 * null where it can't be read — then the book is trusted as it is). An entry
 * for an alarm still ahead that the OS no longer holds (a restore, a
 * reinstall, exact alarms switched off) is dropped, so it is set again; a
 * queued calendar-entry alarm the book doesn't know (a restored older book)
 * would fire about something that has moved on, so it is cancelled.
 *
 * Returns { book, cancel: [{ key, id }] }.
 */
export function checkEntryBook(stored, pending, now = new Date()) {
  if (!Array.isArray(pending)) return { book: stored || {}, cancel: [] };
  const n = toMs(now);
  const queued = new Set(pending.map(p => p && p.id));
  const known = new Set();
  const book = {};
  const cancel = [];
  for (const [key, have] of Object.entries(stored || {})) {
    if (!have || typeof have !== 'object') continue;
    known.add(have.id);
    if (toMs(have.at) <= n || queued.has(have.id)) book[key] = have;
    else cancel.push({ key, id: have.id });
  }
  for (const p of pending) {
    if (p && p.extra && p.extra.calendarEntry && !known.has(p.id)) cancel.push({ key: null, id: p.id });
  }
  return { book, cancel };
}
