// modules/calendar/entries.js — the calendar's own entries: pure logic.
//
// Until now the Calendar only READ: the planner's dated tasks and the runs of
// task events. A calendar entry is the first record it owns — something that
// happens on a day, written straight into the calendar and belonging to no
// planner list. Two kinds, kept lean on purpose:
//
//   event  a title on a day: at a time (optionally with an end), or all day;
//          optionally where, a note, and a reminder some minutes before
//   note   a titled marker on a day — no clock, no checklist, no reminder:
//          "bins out", "Anna away", "invoice due"
//
// Google's third kind, appointment schedules (bookable slots offered to other
// people), is left out on purpose: there is nobody here to offer them to, and
// they would need a server that can be booked against.
//
// Times are FLOATING wall time, like the planner's: "14:00 on the 3rd" means
// 14:00 on whatever clock the device shows. Nothing here needs two devices to
// agree on an instant — no id is derived from one, as task-event runs' are —
// and an appointment at the dentist is at 14:00 where the dentist is.
//
// Everything is editable, whenever it is. An entry on a day long past can be
// renamed, moved or deleted exactly like one next week: a calendar you can't
// correct is a log.
//
// SYNC. One synced collection, `calendarEntries.items`, merged per field —
// the pattern of the planner's completions and of task-event definitions:
// every edit stamps what it changed (`fieldAt`), and per field the later
// stamp wins, so a rename on the phone and a move on the laptop both survive.
// Fields that only make sense together merge as one UNIT: an entry's kind,
// all-day flag, start and end are stamped and settled together — merged one
// by one they could pair one device's start with the other's end, and leave
// an event that ends before it begins. A delete is final.
//
// UI-free and deterministic: every function that needs the clock takes `now`
// (a Date, an epoch number or an ISO string), so all of it can be tested
// without a device or a fake timer.
import { lwwRecord, mergeById } from '../../services/merge.js';
import { alarmClass } from '../../services/alarmClass.js';

// --- time ---------------------------------------------------------------------

const pad = n => String(n).padStart(2, '0');

/** Any of Date | epoch ms | ISO string → epoch ms (NaN if it isn't a time). */
export function toMs(x) {
  if (x == null || x === '') return NaN;
  if (x instanceof Date) return x.getTime();
  if (typeof x === 'number') return x;
  return typeof x === 'string' ? Date.parse(x) : NaN;
}

const iso = ms => new Date(ms).toISOString();

// A time a record is stamped with. Refused outright when it isn't one — a
// record stamped "Invalid Date" would poison every merge after it.
function instant(x) {
  const ms = toMs(x);
  if (Number.isNaN(ms)) throw new RangeError('bad-now');
  return iso(ms);
}

/** 'YYYY-MM-DD' → { y, m (0-based), d }, or null unless it names a real day. */
export function parseKey(key) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof key === 'string' ? key : '');
  if (!m) return null;
  const x = new Date(0);
  x.setUTCFullYear(+m[1], +m[2] - 1, +m[3]);
  // 2026-02-31 rolls over into March; a key that doesn't survive the round
  // trip was never a day.
  return x.getUTCFullYear() === +m[1] && x.getUTCMonth() === +m[2] - 1 && x.getUTCDate() === +m[3]
    ? { y: +m[1], m: +m[2] - 1, d: +m[3] }
    : null;
}
export const isDayKey = key => !!parseKey(key);

/** The local calendar day of a date, 'YYYY-MM-DD' — the planner's key. */
export function dayKeyOf(d = new Date()) {
  const x = d instanceof Date ? d : new Date(toMs(d));
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
}

/** The day `n` days after `key`, by the calendar (no DST arithmetic). */
export function addDaysKey(key, n) {
  const w = parseKey(key);
  if (!w) return null;
  const x = new Date(0);
  x.setUTCFullYear(w.y, w.m, w.d + n);
  return `${String(x.getUTCFullYear()).padStart(4, '0')}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`;
}

// Stored times are exactly 'HH:MM', 24-hour, zero-padded — what a time input
// gives, and the form under which comparing two strings compares two times.
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export const isTime = x => typeof x === 'string' && TIME.test(x);

// '9:05' → '09:05'; '' / null → null; anything else is left as it is, for the
// check to refuse.
function normTime(x) {
  if (x == null || x === '') return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(typeof x === 'string' ? x.trim() : '');
  if (!m) return x;
  const t = `${pad(+m[1])}:${m[2]}`;
  return isTime(t) ? t : x;
}

// --- the record ---------------------------------------------------------------

export const KINDS = ['event', 'note'];

// How far ahead a reminder can be: four weeks. Anything beyond is a typo.
export const REMINDER_MAX = 4 * 7 * 24 * 60;

// The UNITS a merge settles, each by its own stamp in `fieldAt`. A unit is a
// field, or fields that only make sense together: `when` — kind, all day,
// start, end — is one decision about when the thing happens, and merging its
// parts apart could produce an event that ends before it starts, or a note
// with a clock.
//
// The reminder stays a unit of its own, so moving an event on one device and
// changing its reminder on the other keeps both — "15 minutes before" means
// the same before either time. A reminder an untimed entry ends up holding
// that way (one device made it a note, the other set a reminder) is simply
// dormant: nothing fires, nothing shows it, and it is cleared the next time
// the entry's when is edited.
export const UNITS = Object.freeze({
  title: ['title'],
  date: ['date'],
  when: ['kind', 'allDay', 'time', 'endTime'],
  location: ['location'],
  note: ['note'],
  // `fullscreen` travels with the reminder: whether to be reminded, and how.
  // When on, the start reminder is a full-screen alarm (the native engine)
  // rather than a quiet notification.
  reminder: ['reminderMinutes', 'fullscreen', 'cls'],
  // A second, optional nudge at the end time — always a plain notification,
  // never full-screen. Its own unit so moving the event and turning the end
  // nudge on from two devices both survive.
  endReminder: ['endRemind'],
  // The full-screen alarm's own wallpaper: a filename in the app's data dir.
  // Only the NAME syncs; the file itself is written per-device (and only the
  // phone ever has it), so the reference is harmless on the Mac.
  image: ['image'],
  // An optional planner area (and sub-list) the entry belongs to, purely for
  // colour: a block dropped on the plan grid wears its area's hue, while a
  // hand-made entry leaves both null and keeps the calendar's rose.
  area: ['area', 'sub']
});
const UNIT_OF = Object.fromEntries(Object.entries(UNITS).flatMap(([u, fs]) => fs.map(f => [f, u])));
export const ENTRY_FIELDS = Object.keys(UNIT_OF);

// What a merge settles by rule rather than per unit, and what a patch can't set.
const SETTLED = new Set(['id', 'createdAt', 'updatedAt', 'updatedBy', 'deleted', 'deletedAt', 'fieldAt']);

const rand = () => Math.random().toString(36).slice(2, 10);

/**
 * Why `entry` isn't a valid calendar entry, or null:
 *   'kind'              not 'event' or 'note'
 *   'title'             nothing to call it
 *   'date'              no day, or one that doesn't exist (2026-02-31)
 *   'time'              a start that isn't HH:MM
 *   'end-time'          an end that isn't HH:MM
 *   'note-time'         a note with a clock (a note has none)
 *   'all-day-time'      all day AND at a time
 *   'end-without-time'  an end with no start
 *   'end-before-start'  endTime < time (equal is allowed: a moment)
 *   'reminder'          not a whole number of minutes from 0 to four weeks
 *   'text'              location or note isn't text
 * An entry ends on the day it starts: an end is a time of that day.
 */
export function entryProblem(e) {
  if (!e || typeof e !== 'object') return 'no-entry';
  if (!KINDS.includes(e.kind)) return 'kind';
  if (typeof e.title !== 'string' || !e.title.trim()) return 'title';
  if (!isDayKey(e.date)) return 'date';
  if (e.time != null && !isTime(e.time)) return 'time';
  if (e.endTime != null && !isTime(e.endTime)) return 'end-time';
  if (e.kind === 'note' && (e.time != null || e.endTime != null || e.allDay)) return 'note-time';
  if (e.allDay && (e.time != null || e.endTime != null)) return 'all-day-time';
  if (e.endTime != null && e.time == null) return 'end-without-time';
  if (e.endTime != null && e.endTime < e.time) return 'end-before-start';
  const r = e.reminderMinutes;
  if (r != null && !(Number.isInteger(r) && r >= 0 && r <= REMINDER_MAX)) return 'reminder';
  if (typeof (e.location ?? '') !== 'string' || typeof (e.note ?? '') !== 'string') return 'text';
  return null;
}

// A patch's values in stored form: titles and places trimmed, empty times and
// reminders as null, '15' as 15. Anything that can't be made sense of is left
// as it came, so the check names it rather than the cleaning hiding it.
function cleanValue(field, v) {
  switch (field) {
    case 'title': return typeof v === 'string' ? v.trim() : v == null ? '' : v;
    case 'date': return v === '' ? null : v;
    case 'time':
    case 'endTime': return normTime(v);
    case 'allDay': return !!v;
    case 'location': return v == null ? '' : typeof v === 'string' ? v.trim() : v;
    case 'note': return v == null ? '' : typeof v === 'string' ? (v.trim() ? v : '') : v;
    case 'reminderMinutes':
      if (v == null || v === '') return null;
      return typeof v === 'string' && /^\s*\d+\s*$/.test(v) ? Number(v) : v;
    case 'fullscreen':
    case 'endRemind': return !!v;
    case 'cls': return alarmClass(v);
    case 'image': return v == null || v === '' ? null : String(v);
    case 'area':
    case 'sub': return v == null || v === '' ? null : String(v);
    default: return v;
  }
}

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** Does `e` happen at a time of day (rather than all day, or as a note)? */
export function isTimed(e) {
  return !!e && e.kind === 'event' && !e.allDay && isTime(e.time);
}

// Apply a patch, with the consequences a patch implies for what it didn't
// mention: becoming a note drops the clock; becoming all day drops start and
// end; losing the start loses the end; and an edit of WHEN that leaves the
// entry without a time drops its reminder. What the patch states itself is
// never overridden — a patch that contradicts itself (all day AND 10:00) is
// for the check to refuse, not for this to guess at.
function applyPatch(entry, patch) {
  const clean = {};
  for (const [k, v] of Object.entries(patch || {})) {
    if (SETTLED.has(k)) continue;
    clean[k] = UNIT_OF[k] ? cleanValue(k, v) : v;
  }
  const given = k => own(clean, k);
  const next = { ...entry, ...clean };
  if (next.kind === 'note') {
    if (!given('time')) next.time = null;
    if (!given('endTime')) next.endTime = null;
    if (!given('allDay')) next.allDay = false;
  }
  if (next.allDay) {
    if (!given('time')) next.time = null;
    if (!given('endTime')) next.endTime = null;
  }
  if (next.time == null && !given('endTime')) next.endTime = null;
  // An edit of WHEN that leaves the entry without a time of day drops all three
  // reminder decisions and the wallpaper with it — none of them mean anything
  // on a note or an all-day event.
  if (UNITS.when.some(given) && !isTimed(next)) {
    if (!given('reminderMinutes')) next.reminderMinutes = null;
    if (!given('fullscreen')) next.fullscreen = false;
    if (!given('endRemind')) next.endRemind = false;
    if (!given('image')) next.image = null;
  }
  // The end nudge needs an end time: drop it whenever there is none to nudge at.
  if (!isTime(next.endTime) && !given('endRemind')) next.endRemind = false;
  return next;
}

// --- canonical form -------------------------------------------------------------
//
// Merged records come back with their keys sorted, so two devices that learned
// the same edits in a different order hold byte-identical JSON.

function stable(x) {
  if (Array.isArray(x)) return '[' + x.map(stable).join(',') + ']';
  if (x && typeof x === 'object') {
    return '{' + Object.keys(x).sort().map(k => JSON.stringify(k) + ':' + stable(x[k])).join(',') + '}';
  }
  return JSON.stringify(x === undefined ? null : x);
}
const sortKeys = obj => Object.fromEntries(Object.keys(obj).sort().map(k => [k, obj[k]]));
const maxIso = (...xs) => xs.filter(x => typeof x === 'string' && x).sort().pop() || null;
const minIso = (...xs) => xs.filter(x => typeof x === 'string' && x).sort()[0] || null;
const cmp = (x, y) => (x < y ? -1 : x > y ? 1 : 0);

// The time a record last wrote a unit: its own stamp, or the row's when it has
// none (hand-written data, an older version) — and '' when the record doesn't
// HAVE the unit at all, which makes no claim: a device that has never heard of
// a field must not overwrite a newer edit of it just by touching the row.
function unitStamp(e, unit, fields) {
  if (!fields.some(f => e[f] !== undefined)) return '';
  return (e.fieldAt && e.fieldAt[unit]) || e.updatedAt || e.createdAt || '';
}

// --- create, edit, delete -------------------------------------------------------

/**
 * A new entry. Every unit is stamped with its creation; `partial` may carry an
 * `id` (and must, to be deterministic). Throws a RangeError whose message is
 * the entryProblem code when the result isn't a valid entry.
 */
export function newEntry(partial = {}, now = new Date(), by = null) {
  const at = instant(now);
  const blank = {
    id: 'cal_' + rand(),
    kind: 'event',
    title: '',
    date: null,
    time: null,
    endTime: null,
    allDay: false,
    location: '',
    note: '',
    reminderMinutes: null,
    fullscreen: false,
    cls: '1',
    endRemind: false,
    image: null,
    area: null,
    sub: null,
    createdAt: at,
    updatedAt: at,
    updatedBy: by || null,
    deleted: false,
    deletedAt: null
  };
  const { id, fieldAt: _ignored, ...rest } = partial || {};
  const entry = applyPatch({ ...blank, ...(typeof id === 'string' && id ? { id } : {}) }, rest);
  const problem = entryProblem(entry);
  if (problem) throw new RangeError(problem);
  const units = [...Object.keys(UNITS), ...Object.keys(rest).filter(k => !UNIT_OF[k] && !SETTLED.has(k))];
  return sortKeys({ ...entry, fieldAt: sortKeys(Object.fromEntries(units.map(u => [u, at]))) });
}

export function isLive(e) { return !!e && !e.deleted; }
export function liveEntries(list) { return (list || []).filter(isLive); }

// The instant just after `stamp` — so an edit is always newer than what the
// device editing it has seen, even on a clock running behind the one that
// wrote it (otherwise the next sync would quietly hand the field back).
const after = stamp => {
  const ms = toMs(stamp);
  return Number.isNaN(ms) ? null : iso(ms + 1);
};

/**
 * Edit an entry: any field, on any day — past days included, by design. Only
 * the units whose value actually changed are re-stamped, so saving an
 * untouched editor claims nothing over what the other device just wrote.
 * Returns the entry itself when nothing changed; throws a RangeError (the
 * entryProblem code) when the result isn't a valid entry, and Error('no-entry')
 * for a deleted or missing one.
 */
export function editEntry(entry, patch = {}, now = new Date(), by = null) {
  if (!entry || entry.deleted) throw new Error('no-entry');
  const at = instant(now);
  const next = applyPatch(entry, patch);
  const problem = entryProblem(next);
  if (problem) throw new RangeError(problem);

  const units = { ...UNITS };
  for (const k of Object.keys(next)) if (!UNIT_OF[k] && !SETTLED.has(k) && !units[k]) units[k] = [k];
  const fieldAt = { ...(entry.fieldAt || {}) };
  let latest = at;
  let changed = false;
  for (const [u, fields] of Object.entries(units)) {
    if (fields.every(f => stable(next[f]) === stable(entry[f]))) continue;
    const stamp = maxIso(at, after(unitStamp(entry, u, fields)));
    fieldAt[u] = stamp;
    latest = maxIso(latest, stamp);
    changed = true;
  }
  if (!changed) return entry;
  return sortKeys({
    ...next,
    fieldAt: sortKeys(fieldAt),
    updatedAt: maxIso(latest, after(entry.updatedAt)),
    updatedBy: by || entry.updatedBy || null
  });
}

/** Delete an entry: a tombstone, so the other device can't copy it back. */
export function tombstone(entry, now = new Date(), by = null) {
  if (!entry) throw new Error('no-entry');
  if (entry.deleted) return entry;
  const at = maxIso(instant(now), after(entry.updatedAt));
  return sortKeys({ ...entry, deleted: true, deletedAt: at, updatedAt: at, updatedBy: by || entry.updatedBy || null });
}

// --- merge ----------------------------------------------------------------------

// The newer row, for who wrote it last: by stamp (lwwRecord), then by device,
// then by canonical form — so the answer never depends on which side is mine.
function newerOf(a, b) {
  const sa = a.updatedAt || a.createdAt || '';
  const sb = b.updatedAt || b.createdAt || '';
  if (sa !== sb) return lwwRecord(a, b);
  const ua = a.updatedBy || '';
  const ub = b.updatedBy || '';
  if (ua !== ub) return ub > ua ? b : a;
  return stable(b) > stable(a) ? b : a;
}

const pick = (e, fields) => Object.fromEntries(fields.map(f => [f, e[f]]));

/**
 * One entry from two devices. Per UNIT the later stamp wins (a tie goes to
 * the canonically larger value — arbitrary, but the same on both devices),
 * and the winning stamps are kept, so merging in steps gives what merging at
 * once does. A unit one side lacks is the other side's. A tombstone is final:
 * a delete on one device beats any edit on the other, in either order, and
 * nothing a merge does brings an entry back.
 *
 * Commutative, associative and idempotent — each unit is a max over one total
 * order, and so is every field settled by rule.
 */
export function mergeEntry(mine, theirs) {
  if (!mine) return theirs;
  if (!theirs) return mine;
  const units = { ...UNITS };
  for (const k of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
    if (!SETTLED.has(k) && !UNIT_OF[k] && !units[k]) units[k] = [k];
  }
  const values = {};
  const stamps = {};
  for (const u of Object.keys(units).sort()) {
    const fields = units[u];
    const a = unitStamp(mine, u, fields);
    const b = unitStamp(theirs, u, fields);
    if (!a && !b) continue;
    const src = a !== b
      ? (b > a ? theirs : mine)
      : (stable(pick(theirs, fields)) > stable(pick(mine, fields)) ? theirs : mine);
    for (const f of fields) if (src[f] !== undefined) values[f] = src[f];
    stamps[u] = a > b ? a : b;
  }
  const win = newerOf(mine, theirs);
  const deleted = !!(mine.deleted || theirs.deleted);
  return sortKeys({
    ...values,
    id: mine.id || theirs.id,
    createdAt: minIso(mine.createdAt, theirs.createdAt),
    updatedAt: maxIso(mine.updatedAt, theirs.updatedAt),
    updatedBy: win.updatedBy || null,
    deleted,
    deletedAt: deleted
      ? maxIso(mine.deleted ? mine.deletedAt || mine.updatedAt : null,
               theirs.deleted ? theirs.deletedAt || theirs.updatedAt : null)
      : null,
    fieldAt: sortKeys(stamps)
  });
}

// Both lists are folded through the merge, not only the incoming one:
// mergeById lets a later duplicate on the `mine` side overwrite an earlier
// one, and throwing one copy's edits away would make the result depend on
// which side a list was passed as.
export function mergeEntries(mine, theirs) {
  return mergeById(mergeById([], mine, mergeEntry), theirs, mergeEntry);
}

// --- reading a day ----------------------------------------------------------------
//
// A day reads top to bottom: what has no clock first — all-day events, then
// notes — and then what has one, by its start (a moment before a span at the
// same start). Ties fall to the order they were made in, then to the id, so
// two devices list one day the same way.

const rankOf = e => (isTimed(e) ? 2 : e.kind === 'note' ? 1 : 0);

export function compareEntries(a, b) {
  return rankOf(a) - rankOf(b)
    || (isTimed(a) && isTimed(b) ? cmp(a.time, b.time) || cmp(a.endTime || '', b.endTime || '') : 0)
    || cmp(a.createdAt || '', b.createdAt || '')
    || cmp(a.id || '', b.id || '');
}

/** The live entries on one day, in the day's order. */
export function entriesForDay(entries, key) {
  return liveEntries(entries).filter(e => e.date === key).sort(compareEntries);
}

/** The live entries from `startKey` to `endKey` inclusive, by day, then in each day's order. */
export function entriesInRange(entries, startKey, endKey) {
  return liveEntries(entries)
    .filter(e => typeof e.date === 'string' && e.date >= startKey && e.date <= endKey)
    .sort((a, b) => cmp(a.date, b.date) || compareEntries(a, b));
}

/** The same, as a Map of day key → that day's entries — built once for a month. */
export function entriesByDay(entries, startKey, endKey) {
  const map = new Map();
  for (const e of entriesInRange(entries, startKey, endKey)) {
    if (!map.has(e.date)) map.set(e.date, []);
    map.get(e.date).push(e);
  }
  return map;
}

// --- when, as instants ------------------------------------------------------------

function localAt(key, hhmm) {
  const w = parseKey(key);
  if (!w || !isTime(hhmm)) return NaN;
  const [h, mi] = hhmm.split(':').map(Number);
  const x = new Date(0);
  x.setFullYear(w.y, w.m, w.d);
  x.setHours(h, mi, 0, 0);
  return x.getTime();
}

/** When a timed entry starts, on this device's clock (ms), or NaN. */
export function startAt(e) { return isTimed(e) ? localAt(e.date, e.time) : NaN; }

/** When a timed entry with an end ends (ms), or NaN. */
export function endAt(e) { return isTimed(e) && isTime(e.endTime) ? localAt(e.date, e.endTime) : NaN; }

/**
 * When a live, timed entry's reminder is due (ms) — its start, minus the
 * reminder's minutes as real minutes (across a DST change too) — or null when
 * it has none to give.
 */
export function reminderAt(e) {
  if (!isLive(e) || !isTimed(e)) return null;
  const m = e.reminderMinutes;
  if (!(Number.isInteger(m) && m >= 0 && m <= REMINDER_MAX)) return null;
  const s = startAt(e);
  return Number.isNaN(s) ? null : s - m * 60000;
}

/** Is the start reminder delivered as a full-screen alarm (vs a notification)? */
export function isFullscreen(e) {
  return !!e && isTimed(e) && !!e.fullscreen;
}

/**
 * When a live, timed, full-screen entry's take-over alarm is due (ms) — the
 * same moment as its reminder, but if no lead was chosen it fires at the start
 * (a full-screen alarm with no time would be pointless). Null when it isn't a
 * full-screen entry.
 */
export function fullscreenAt(e) {
  if (!isLive(e) || !isTimed(e) || !e.fullscreen) return null;
  const m = Number.isInteger(e.reminderMinutes) && e.reminderMinutes >= 0 ? e.reminderMinutes : 0;
  const s = startAt(e);
  return Number.isNaN(s) ? null : s - m * 60000;
}

/** When the optional end nudge is due (ms) — the entry's end time — or null. */
export function endReminderAt(e) {
  if (!isLive(e) || !isTimed(e) || !e.endRemind || !isTime(e.endTime)) return null;
  const t = endAt(e);
  return Number.isNaN(t) ? null : t;
}

// --- labels ------------------------------------------------------------------------
//
// Fixed-format and locale-free, so a notification's text (written once, when
// its alarm is set) reads the same wherever it is shown.

/** 'All day', '14:00', '14:00–15:30', '' for a note. */
export function timeLabel(e) {
  if (!e || e.kind === 'note') return '';
  if (!isTimed(e)) return 'All day';
  return isTime(e.endTime) && e.endTime !== e.time ? `${e.time}–${e.endTime}` : e.time;
}

/** The choices the editor offers; any other stored value is offered too. */
export const REMINDERS = [null, 0, 5, 10, 15, 30, 60, 120, 1440, 4320, 10080, 20160];

/** 'No reminder', 'At the start', '15 min before', '2 h before', '1 day before'. */
export function reminderLabel(m) {
  if (m == null) return 'No reminder';
  if (!Number.isInteger(m) || m < 0) return '';
  if (m === 0) return 'At the start';
  if (m % 1440 === 0) return `${m / 1440} day${m === 1440 ? '' : 's'} before`;
  if (m % 60 === 0) return `${m / 60} h before`;
  return m > 60 ? `${Math.floor(m / 60)} h ${m % 60} min before` : `${m} min before`;
}

// --- the editor's draft ---------------------------------------------------------------
//
// The editor works on a DRAFT — flat, every value a string the way form
// controls hold them — and turns it into a patch only on save; the translation
// lives here so "what does the form mean" is testable without rendering.

/**
 * A draft for `entry`, or for a new one on `date`. A new event starts at a
 * time — the next full hour on today, 09:00 on any other day — as calendars
 * do; "All day" is one tap away.
 */
export function draftOfEntry(entry, { date = null, kind = 'event', now = new Date() } = {}) {
  if (entry) {
    const timed = isTimed(entry);
    return {
      kind: KINDS.includes(entry.kind) ? entry.kind : 'event',
      title: entry.title || '',
      date: entry.date || '',
      allDay: entry.kind === 'event' && !timed,
      time: timed ? entry.time : '',
      endTime: timed && isTime(entry.endTime) ? entry.endTime : '',
      location: entry.location || '',
      note: entry.note || '',
      reminder: timed && Number.isInteger(entry.reminderMinutes) ? String(entry.reminderMinutes) : '',
      fullscreen: timed && !!entry.fullscreen,
      cls: alarmClass(entry.cls),
      endRemind: timed && isTime(entry.endTime) && !!entry.endRemind,
      image: (timed && entry.image) || null,
      area: entry.area || null,
      sub: entry.sub || null
    };
  }
  const n = new Date(toMs(now));
  const today = dayKeyOf(n);
  const next = n.getHours() + 1;
  const time = date === today && next <= 23 ? `${pad(next)}:00` : '09:00';
  return {
    kind: KINDS.includes(kind) ? kind : 'event',
    title: '',
    date: date || today,
    allDay: false,
    time,
    endTime: '',
    location: '',
    note: '',
    reminder: '',
    fullscreen: false,
    cls: '1',
    endRemind: false,
    image: null,
    area: null,
    sub: null
  };
}

/** The values a draft stands for, in stored form — every field, every unit. */
export function entryPatchOf(draft) {
  const note = draft.kind === 'note';
  const allDay = !note && !!draft.allDay;
  const timed = !note && !allDay;
  const time = timed ? normTime(draft.time) : null;
  return {
    kind: draft.kind,
    title: String(draft.title || '').trim(),
    date: draft.date || null,
    allDay,
    time,
    endTime: timed && time != null ? normTime(draft.endTime) : null,
    // a note has no place — what the form no longer shows, it doesn't keep
    location: note ? '' : String(draft.location || '').trim(),
    note: String(draft.note || '').trim() ? String(draft.note) : '',
    reminderMinutes: timed && time != null && draft.reminder !== '' && draft.reminder != null
      ? Number(draft.reminder)
      : null,
    fullscreen: timed && time != null ? !!draft.fullscreen : false,
    cls: alarmClass(draft.cls),
    endRemind: timed && time != null && normTime(draft.endTime) != null ? !!draft.endRemind : false,
    image: timed && time != null ? (draft.image || null) : null,
    area: draft.area || null,
    sub: draft.area ? (draft.sub || null) : null
  };
}

/**
 * Why a draft can't be saved, or null — entryProblem's codes, and one of the
 * form's own: 'time-needed', an event at a time with no start given (the form
 * offers All day for that).
 */
export function entryDraftProblem(draft) {
  if (!String(draft.title || '').trim()) return 'title';
  if (!isDayKey(draft.date)) return 'date';
  if (draft.kind === 'event' && !draft.allDay && normTime(draft.time) == null) return 'time-needed';
  return entryProblem(entryPatchOf(draft));
}

/**
 * What saving `draft` should write: for a new entry (`base` null) every field;
 * for an edit, only the units that differ from what the editor opened with —
 * whole units, so a changed end travels with its start and kind. Sending the
 * untouched ones too would stamp them as edited now, and a rename the other
 * device synced in while this editor was open would be reverted by a save
 * that never touched the title.
 */
export function entryDraftChanges(base, draft) {
  const next = entryPatchOf(draft);
  if (!base) return next;
  const was = entryPatchOf(base);
  const out = {};
  for (const fields of Object.values(UNITS)) {
    if (fields.some(f => stable(next[f]) !== stable(was[f]))) for (const f of fields) out[f] = next[f];
  }
  return out;
}

/** Is `key` before the day `now` falls on (this device's clock)? */
export function isPastDay(key, now = new Date()) {
  return typeof key === 'string' && key < dayKeyOf(new Date(toMs(now)));
}

