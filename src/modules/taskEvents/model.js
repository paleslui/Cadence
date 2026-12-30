// modules/taskEvents/model.js — pure logic for task events.
//
// A task event is a recurring *mission* with a lifecycle: it is announced, you
// start it, it ends. Two kinds of record live in two synced collections:
//
//   taskEvents.items — the DEFINITION: a title, a schedule, a default duration.
//   taskEvents.runs  — one record per concrete RUN of a definition: when it was
//                      announced, when it really started, when it really ended.
//
// The rule everything in this file serves: a time stored on a run is a time
// somebody MEANT — never "when the app happened to look". An automatic end is
// dated to the planned end even when the app only opens days later; an end
// typed in by hand is the time typed. A run is never stretched by a phone left
// in a drawer, and never stretched by a merge either.
//
// UI-free and deterministic: every function that needs the clock takes `now`
// (a Date, an epoch number or an ISO string), so all of it can be tested
// without a device or a fake timer.
import { lwwRecord, mergeById } from '../../services/merge.js';
import { alarmClass } from '../../services/alarmClass.js';

// --- time ------------------------------------------------------------------
//
// Two clocks, deliberately. Instants (announcedAt, startedAt, …) are stored as
// UTC ISO strings, the same as every other timestamp in the app. Schedules are
// WALL time — "the first of the month at 09:00" means 09:00 on the clock on the
// wall, across daylight saving — so the recurrence arithmetic below works on
// year/month/day and never adds raw milliseconds.
//
// Whose wall: the schedule's own zone (`schedule.tz`, the IANA zone of the
// device it was set on), not whichever device happens to be asking. Runs are
// created by the app on every device, under an id derived from the instant
// they announce — so two devices in different zones (a phone abroad, the
// laptop at home) must compute the SAME instant, or each would keep announcing
// its own version of the same occurrence and tombstoning the other's, sync
// after sync. A schedule without a zone (or with one this engine doesn't know)
// falls back to the device's local clock.

const DAY = 86400000;
const pad = n => String(n).padStart(2, '0');

/** Local calendar day of a date, 'YYYY-MM-DD' — the same key the planner uses. */
export function dateKey(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Any of Date | epoch ms | ISO string → epoch ms (NaN if it isn't a time). */
export function toMs(x) {
  if (x == null || x === '') return NaN;
  if (x instanceof Date) return x.getTime();
  if (typeof x === 'number') return x;
  return typeof x === 'string' ? Date.parse(x) : NaN;
}

const iso = ms => new Date(ms).toISOString();

// A time a record is stamped with. Refused outright when it isn't one — a
// record written with "Invalid Date" for a time would poison every merge after.
function instant(x) {
  const ms = toMs(x);
  if (Number.isNaN(ms)) throw new RangeError('bad-now');
  return iso(ms);
}

// The epoch instant of a UTC wall time. Through setUTCFullYear rather than
// Date.UTC, which reads years 0–99 as 1900–1999.
function utcOf(y, m, d, h = 0, mi = 0) {
  const x = new Date(0);
  x.setUTCFullYear(y, m, d);
  x.setUTCHours(h, mi, 0, 0);
  return x.getTime();
}

// A wall date's day number, and back. Counting in UTC days means a 23- or
// 25-hour day (the two DST Sundays) is still exactly one.
const dayNo = w => Math.round(utcOf(w.y, w.m, w.d) / DAY);
const fromDayNo = n => {
  const x = new Date(n * DAY);
  return { y: x.getUTCFullYear(), m: x.getUTCMonth(), d: x.getUTCDate() };
};

function parseKey(key) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof key === 'string' ? key : '');
  if (!m) return null;
  const w = fromDayNo(Math.round(utcOf(+m[1], +m[2] - 1, +m[3]) / DAY));
  // 2026-02-31 would roll over into March; a key that doesn't survive the
  // round trip was never a real day.
  return w.y === +m[1] && w.m === +m[2] - 1 && w.d === +m[3] ? w : null;
}
const keyOf = w => `${String(w.y).padStart(4, '0')}-${pad(w.m + 1)}-${pad(w.d)}`;

function parseTime(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(typeof hhmm === 'string' ? hhmm : '');
  if (!m) return null;
  const h = +m[1];
  const mi = +m[2];
  return h <= 23 && mi <= 59 ? { h, mi } : null;
}

// --- clocks: wall time ↔ instant, in a zone or on this device ---------------------

const LOCAL = {
  wall(ms) {
    const x = new Date(ms);
    return { y: x.getFullYear(), m: x.getMonth(), d: x.getDate(), h: x.getHours(), mi: x.getMinutes() };
  },
  at(y, m, d, h, mi) {
    const x = new Date(0);
    x.setFullYear(y, m, d);
    x.setHours(h, mi, 0, 0);
    return x.getTime();
  }
};

const formatters = new Map();
function formatterFor(tz) {
  if (typeof tz !== 'string' || !tz) return null;
  if (!formatters.has(tz)) {
    let f = null;
    try {
      f = new Intl.DateTimeFormat('en-US', {
        timeZone: tz, hourCycle: 'h23', era: 'short',
        year: 'numeric', month: 'numeric', day: 'numeric',
        hour: 'numeric', minute: 'numeric', second: 'numeric'
      });
    } catch { f = null; }
    formatters.set(tz, f);
  }
  return formatters.get(tz);
}

function zoned(f) {
  const wallFull = ms => {
    const p = {};
    for (const part of f.formatToParts(new Date(ms))) p[part.type] = part.value;
    const year = +p.year;
    return {
      y: /^B/.test(p.era || '') ? 1 - year : year,
      m: +p.month - 1, d: +p.day, h: +p.hour % 24, mi: +p.minute, s: +p.second
    };
  };
  // The zone's offset at an instant: its wall time read as if it were UTC,
  // minus the instant (to the second — offsets are whole seconds or more).
  const offsetAt = ms => {
    const w = wallFull(ms);
    return utcOf(w.y, w.m, w.d, w.h, w.mi) + w.s * 1000 - Math.floor(ms / 1000) * 1000;
  };
  return {
    wall(ms) {
      const w = wallFull(ms);
      return { y: w.y, m: w.m, d: w.d, h: w.h, mi: w.mi };
    },
    // The instant a wall time names. Around a transition there are two
    // candidates — with the offset from before it and from after. Both valid
    // (the repeated autumn hour): the earlier, as a local Date picks. Neither
    // (the spring gap): the one moved forward past the gap, as a local Date
    // does too — 02:30 on the spring Sunday is 03:30.
    at(y, m, d, h, mi) {
      const g = utcOf(y, m, d, h, mi);
      const n = new Date(g);
      const want = [n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate(), n.getUTCHours(), n.getUTCMinutes()].join();
      const valid = t => { const w = wallFull(t); return [w.y, w.m, w.d, w.h, w.mi].join() === want; };
      // A day either side: the instants a wall time can name lie within
      // ±14 h of it read as UTC, so half a day is not enough — at +12/+13
      // (New Zealand) both samples would land on the same side of the change.
      const before = g - offsetAt(g - DAY);
      const after = g - offsetAt(g + DAY);
      const a = valid(before);
      const b = valid(after);
      if (a && b) return Math.min(before, after);
      if (b) return after;
      return before;
    }
  };
}

const clocks = new Map();
function clockFor(tz) {
  if (!clocks.has(tz)) {
    const f = formatterFor(tz);
    clocks.set(tz, f ? zoned(f) : LOCAL);
  }
  return clocks.get(tz);
}

/** This device's IANA zone, or null where the engine won't say. */
export function deviceZone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch { return null; }
}

/** The wall-calendar day an instant falls on in `tz` (this device's if none). */
export function dayKeyIn(tz, at) {
  const ms = toMs(at);
  return Number.isNaN(ms) ? null : keyOf(clockFor(tz).wall(ms));
}

// --- schedules --------------------------------------------------------------
//
//   { kind: 'once', at: '<ISO>' }
//   { kind: 'recurring', every: 'month'|'week'|'day', n, anchor: 'start'|'end',
//     time: 'HH:MM', startsOn: 'YYYY-MM-DD', tz: '<IANA zone>' }
//
// "Every n months, at the start of the month, at 09:00."
//
//   · month, anchor 'start' → the 1st;  anchor 'end' → the LAST day of that
//     month — 28, 29, 30 or 31, whichever the month has (built as day 0 of the
//     next month, so February and leap years need no table).
//   · week → weeks start on MONDAY, as everywhere else in this app (the
//     calendar grid, the planner's Progress). anchor 'start' → Monday;
//     anchor 'end' → Sunday, the last day of that same week.
//   · day → the day itself; `anchor` means nothing and is ignored.
//
// `startsOn` (an addition to the brief, and a necessary one) fixes the PHASE of
// "every n". Every 2 months is a different series depending on where you begin
// counting — Nov/Jan/Mar or Oct/Dec/Feb — and a series that re-phased itself
// whenever it was asked would drift. The series' first period is the one whose
// occurrence is the first on or after the start of that day; every n-th period
// from there belongs to it. It is also a lower bound: nothing is ever announced
// before `startsOn`. newEvent and updateEvent always fill it in (see
// firstDayOf); a recurring schedule without one — hand-written data — is phased
// from the day being asked about, which for n = 1 is the same thing.

export const EVERY = ['month', 'week', 'day'];
export const ANCHORS = ['start', 'end'];

const PERIOD = {
  // The index of the period a wall date falls in, and the wall date its
  // occurrence falls on.
  month: {
    of: w => w.y * 12 + w.m,
    day: (p, anchor) => {
      const y = Math.floor(p / 12);
      const m = p - y * 12;
      // day 0 of next month = the last day of this one
      return anchor === 'end' ? fromDayNo(Math.round(utcOf(y, m + 1, 0) / DAY)) : { y, m, d: 1 };
    }
  },
  week: {
    // Day 0 (1 Jan 1970) was a Thursday; +3 makes Monday the first day of a week.
    of: w => Math.floor((dayNo(w) + 3) / 7),
    day: (p, anchor) => fromDayNo(p * 7 - 3 + (anchor === 'end' ? 6 : 0))
  },
  day: {
    of: w => dayNo(w),
    day: p => fromDayNo(p)
  }
};

/**
 * The first occurrence of `schedule` strictly AFTER `fromDate`, as an ISO
 * string — or null when there is none (a one-off in the past, a schedule that
 * doesn't parse).
 *
 * Strictly after, because the question is always "what comes after this", and
 * the moment asked about must not answer it with itself. WHICH moment to ask
 * about is expectedNextAt's business — the one rule for a definition's next
 * announcement, below.
 */
export function nextOccurrence(schedule, fromDate) {
  const from = toMs(fromDate);
  if (!schedule || typeof schedule !== 'object' || Number.isNaN(from)) return null;

  if (schedule.kind === 'once') {
    const at = toMs(schedule.at);
    return !Number.isNaN(at) && at > from ? iso(at) : null;
  }
  if (schedule.kind !== 'recurring') return null;

  const unit = PERIOD[schedule.every];
  const n = Number(schedule.n);
  const t = parseTime(schedule.time);
  if (!unit || !Number.isInteger(n) || n < 1 || !t) return null;
  const anchor = schedule.every === 'day' ? 'start' : (schedule.anchor === 'end' ? 'end' : 'start');
  const clock = clockFor(schedule.tz);
  const occurrence = p => {
    const w = unit.day(p, anchor);
    return clock.at(w.y, w.m, w.d, t.h, t.mi);
  };

  // The series' first period: where startsOn falls, or the one after it when
  // that period's occurrence lands before startsOn began (a month whose 1st
  // was already behind you, a week whose Monday was).
  const start = parseKey(schedule.startsOn) || clock.wall(from);
  const startMs = clock.at(start.y, start.m, start.d, 0, 0);
  let origin = unit.of(start);
  if (occurrence(origin) < startMs) origin += 1;

  // Begin at the period holding `from`, rounded onto the series — and then one
  // series step earlier still: an occurrence normally lies inside its own
  // period, but a DST gap at 23:xx (Greenland's, since 2024) pushes it past
  // midnight into the next one, where it would otherwise be skipped. The loop
  // returns the first candidate after `from`, so starting early costs a step.
  let k = unit.of(clock.wall(from)) - origin;
  k = k <= 0 ? 0 : Math.ceil(k / n) * n;
  k = Math.max(0, k - n);
  for (let guard = 0; guard < 12; guard++, k += n) {
    const at = occurrence(origin + k);
    if (at > from) return iso(at);
  }
  return null;
}

/**
 * The startsOn a recurring schedule gets when nobody chose one: the day of its
 * first occurrence after `now` — so "every 12 months, on the 1st" set up on
 * the 1st at 10:00 starts next month, rather than being phased on an
 * occurrence that had already passed and first announcing a year from now.
 */
export function firstDayOf(schedule, now = new Date()) {
  const today = dayKeyIn(schedule && schedule.tz, now);
  const first = nextOccurrence({ ...schedule, kind: 'recurring', n: 1, startsOn: today }, now);
  return first ? dayKeyIn(schedule.tz, first) : today;
}

// A schedule as it should be stored: a recurring one always carries its zone
// and its phase. `prev` is the schedule it replaces, whose phase and zone are
// kept when the new one doesn't say — changing only the time of a fortnightly
// event must not move it to the other week.
function completeSchedule(schedule, now, prev = null) {
  if (!schedule || schedule.kind !== 'recurring') return schedule;
  const tz = schedule.tz || (prev && prev.kind === 'recurring' && prev.tz) || deviceZone() || undefined;
  const withTz = tz ? { ...schedule, tz } : { ...schedule };
  if (parseKey(withTz.startsOn)) return withTz;
  const kept = prev && prev.kind === 'recurring' && parseKey(prev.startsOn) ? prev.startsOn : null;
  return { ...withTz, startsOn: kept || firstDayOf(withTz, now) };
}

// --- durations ---------------------------------------------------------------
//
// { value, unit: 'hours' | 'days' }. Hours are exact; days are CALENDAR days
// on the starting device's clock, so "2 days" from Friday 18:00 ends Sunday
// 18:00 even across the DST night — the wall clock you planned against, not 48
// physical hours. A fractional day adds its fraction as hours on top of the
// whole days. Between a minute and ten years: anything outside that is a typo,
// and would make a run that ends as it starts or whose end can't be written.

export const UNITS = ['hours', 'days'];
const LIMITS = { hours: [1 / 60, 24 * 3660], days: [1 / 1440, 3660] };

export function normalizeDuration(d) {
  if (!d || typeof d !== 'object' || !UNITS.includes(d.unit)) return null;
  const value = Number(d.value);
  const [lo, hi] = LIMITS[d.unit];
  if (!Number.isFinite(value) || value < lo || value > hi) return null;
  return { value, unit: d.unit };
}

export function addDuration(start, duration) {
  const d = normalizeDuration(duration);
  const s = toMs(start);
  if (!d || Number.isNaN(s)) return NaN;
  if (d.unit === 'hours') return s + Math.round(d.value * 3600000);
  const whole = Math.floor(d.value);
  const fraction = Math.round((d.value - whole) * DAY);
  // No calendar step without whole days: setDate rebuilds the instant from the
  // wall clock, and in the repeated autumn hour that lands on its FIRST pass —
  // an hour earlier — which could put the end before the start.
  if (!whole) return s + fraction;
  const x = new Date(s);
  x.setDate(x.getDate() + whole);
  return x.getTime() + fraction;
}

// --- canonical form ------------------------------------------------------------
//
// Merged records come back with their keys sorted, so two devices that learned
// the same facts in a different order hold byte-identical JSON — the planner's
// completions do the same (normalizeCompletions), for the same reason.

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

// The newer of two versions of one record. lwwRecord decides whenever the
// stamps differ; a tie falls to updatedBy and then to the record's canonical
// form, so the answer never depends on which side is called "mine".
function newerOf(a, b) {
  const sa = a.updatedAt || a.createdAt || '';
  const sb = b.updatedAt || b.createdAt || '';
  if (sa !== sb) return lwwRecord(a, b);
  const ua = a.updatedBy || '';
  const ub = b.updatedBy || '';
  if (ua !== ub) return ub > ua ? b : a;
  return stable(b) > stable(a) ? b : a;
}

// The record in `list` with the earliest `key` instant; a tie goes to the
// canonically smaller `tie` value. Total, so merges built on it are symmetric.
function earliest(list, key, tie) {
  let best = null;
  for (const x of list) {
    if (!best) { best = x; continue; }
    const a = toMs(key(x));
    const b = toMs(key(best));
    if (a < b || (a === b && stable(tie(x)) < stable(tie(best)))) best = x;
  }
  return best;
}

const rand = () => Math.random().toString(36).slice(2, 10);

// Every field a merge doesn't settle by a rule of its own is settled PER FIELD:
// the side that wrote it last wins, by its stamp in `fieldAt` (or the row's
// updatedAt when it has none) — and a side that doesn't HAVE the field makes
// no claim to it at all, or a device running an older version, which has
// never heard of a field, would overwrite a newer edit of it just by touching
// the row. The stamps the winners carried are kept in the merged `fieldAt`, so
// merging in steps, in any grouping, gives the same answer as merging at once.
const looseStamp = (e, k) => (e[k] === undefined ? '' : (e.fieldAt && e.fieldAt[k]) || e.updatedAt || e.createdAt || '');

function mergeLoose(mine, theirs, settled) {
  const keys = [...new Set([...Object.keys(mine), ...Object.keys(theirs)])]
    .filter(k => !settled.has(k)).sort();
  const values = {};
  const stamps = {};
  for (const k of keys) {
    const a = looseStamp(mine, k);
    const b = looseStamp(theirs, k);
    const src = a !== b ? (b > a ? theirs : mine) : (stable(theirs[k]) > stable(mine[k]) ? theirs : mine);
    values[k] = src[k];
    stamps[k] = a > b ? a : b;
  }
  return { values, stamps };
}

// --- definitions (taskEvents.items) ---------------------------------------------

// The fields a person edits. Each carries the time it was last set
// (`fieldAt`), and a merge settles them one by one: renaming on the phone while
// moving the schedule on the laptop keeps both, rather than one device's edit
// silently erasing the other's — the planner's completions pattern, per field.
export const EVENT_FIELDS = ['title', 'schedule', 'defaultDuration', 'fullscreen', 'image', 'cls'];

// The parts of a definition a merge settles by rule; every other field — the
// edited ones and anything a later version adds — is settled per field.
const EVENT_SETTLED = new Set(['id', 'createdAt', 'updatedAt', 'updatedBy', 'deleted', 'deletedAt', 'fieldAt']);

export function newEvent(partial = {}, now = new Date()) {
  const at = instant(now);
  const event = {
    id: 'tev_' + rand(),
    title: '',
    defaultDuration: { value: 1, unit: 'hours' },
    schedule: { kind: 'recurring', every: 'week', n: 1, anchor: 'start', time: '09:00' },
    // When the run is announced (ready to start), deliver it as a full-screen
    // alarm rather than a quiet notification, optionally with a wallpaper. The
    // END nudge stays a plain notification regardless. Device-local file; only
    // the name syncs.
    fullscreen: false,
    image: null,
    cls: '1',
    createdAt: at,
    updatedAt: at,
    updatedBy: null,
    deleted: false,
    deletedAt: null,
    ...partial
  };
  return {
    ...event,
    schedule: completeSchedule(event.schedule, at),
    fieldAt: { ...Object.fromEntries(EVENT_FIELDS.map(f => [f, at])), ...(partial.fieldAt || {}) }
  };
}

export function isLiveEvent(e) { return !!e && !e.deleted; }
export function liveEvents(list) { return (list || []).filter(isLiveEvent); }

/**
 * Apply an edit. Only fields whose value actually changed are re-stamped, so
 * saving an untouched editor doesn't claim a newer schedule than the one the
 * other device just wrote. Returns the event itself when nothing changed.
 */
export function updateEvent(event, patch = {}, now = new Date(), by = null) {
  const at = instant(now);
  const next = { ...event, fieldAt: { ...(event.fieldAt || {}) } };
  let changed = false;
  const edits = 'schedule' in patch ? { ...patch, schedule: completeSchedule(patch.schedule, at, event.schedule) } : patch;
  for (const [key, value] of Object.entries(edits)) {
    if (stable(value) === stable(event[key])) continue;
    next[key] = value;
    if (!EVENT_SETTLED.has(key)) next.fieldAt[key] = at;
    changed = true;
  }
  if (!changed) return event;
  return { ...next, updatedAt: at, updatedBy: by || event.updatedBy || null };
}

export function tombstoneEvent(event, now = new Date(), by = null) {
  const at = instant(now);
  return { ...event, deleted: true, deletedAt: at, updatedAt: at, updatedBy: by || event.updatedBy || null };
}

/**
 * One definition from two devices. Per field the later stamp wins (a tie goes
 * to the canonically larger value — arbitrary, but the same on both devices),
 * so renaming on the phone while moving the schedule on the laptop keeps both;
 * a field one side lacks is the other side's. A tombstone is final: nothing in
 * the app can undelete, so a delete on one device beats any edit on the other,
 * in either order.
 */
export function mergeEvent(mine, theirs) {
  if (!mine) return theirs;
  if (!theirs) return mine;
  const win = newerOf(mine, theirs);
  const { values, stamps } = mergeLoose(mine, theirs, EVENT_SETTLED);
  const deleted = !!(mine.deleted || theirs.deleted);
  return sortKeys({
    ...values,
    id: win.id,
    createdAt: minIso(mine.createdAt, theirs.createdAt) || win.createdAt || null,
    updatedAt: win.updatedAt || null,
    updatedBy: win.updatedBy || null,
    deleted,
    deletedAt: deleted
      ? maxIso(mine.deleted ? mine.deletedAt || mine.updatedAt : null,
               theirs.deleted ? theirs.deletedAt || theirs.updatedAt : null)
      : null,
    fieldAt: sortKeys(stamps)
  });
}

// Both lists are folded through the merge, not only the incoming one: mergeById
// lets a later duplicate on the `mine` side overwrite an earlier one, and with
// derived run ids a duplicate is a real possibility rather than a corruption —
// throwing one copy's facts away would make the result depend on which side a
// list was passed as.
export function mergeEvents(mine, theirs) {
  return mergeById(mergeById([], mine, mergeEvent), theirs, mergeEvent);
}

// --- runs (taskEvents.runs) ---------------------------------------------------------
//
//   announced  startedAt == null, endedAt == null      waiting for "Start"
//   running    startedAt set, endedAt == null           plannedEnd set, or
//                                                        extended: no end planned
//   ended      endedAt set                              endReason says how
//
// endReason: 'manual'           ended early, by hand. The app passes the moment
//                               End was pressed (the brief's endedAt = now); the
//                               model takes any time from the start up to now
//                               that is still inside the plan — an equally meant
//                               time, "I stopped at ten past".
//            'auto'             reached its plannedEnd;  endedAt = plannedEnd
//            'extended-manual'  extended, then ended by hand at a time the
//                               person typed (≥ startedAt, ≤ now)
//            'skipped'          an announcement dismissed without ever starting —
//                               an addition to the brief: without it, the only way
//                               to clear an unwanted announcement would be a fake
//                               zero-length run in the history.
//            'superseded'       closed at the moment the event's NEXT run was
//                               started. Only a merge can need it: one device
//                               extended a run while the other, not knowing,
//                               auto-ended it and went on to start the next one.
//                               The extension stands (somebody said "keep going"),
//                               but you don't do one mission twice at once — so
//                               the reopened run ends where the next one began.
//
// A run's id is derived from its event and its announcement, `${eventId}@${ISO}`.
// Runs are mostly made by the app rather than by a person — the next one is
// created when the current one ends, and the auto-end can be discovered on two
// devices independently. Both then make the SAME record under the SAME id, and
// the merge folds them into one instead of leaving a duplicate behind.
//
// FACTS. Those fields are what everything reads, but they are not what a merge
// works on. Each thing that can happen to a run is also kept as a FACT — when
// it happened on whichever device it happened first:
//
//   facts.start      { at, plannedEnd }  the first Start, and the plan it made
//   facts.extendedAt                     the first Extend
//   facts.handEnd    { at, reason }      the first end given by hand
//   facts.autoEnd                        the first auto-end any device wrote down
//   facts.skippedAt                      the first Skip
//   facts.supersededAt                   the start of a LATER run of the same event,
//                                        while this one was still open (see
//                                        supersedeRun)
//
// A device only ever adds facts, the merge keeps the earliest of each, and the
// visible fields are worked out from the facts (deriveRun) — never merged
// themselves. That is what makes the merge safe to do in any order and any
// grouping: the case that needs it is Start pressed on BOTH devices before they
// synced, where each device's later taps (its plan, its extension, its End)
// are relative to its own start. Merging the visible fields would mix one
// device's plan with the other's end; merging facts and reading them against
// the real (first) start gets one consistent story.

export const REASONS = ['manual', 'auto', 'extended-manual', 'skipped', 'superseded', 'edited'];

// `override` is the one non-phase fact: a deliberate correction to a finished
// run's span (editRun), applied wholesale by deriveRun and settled last-write-
// wins — see joinFacts/pickOverride. The phase facts beneath it stay put.
const NO_FACTS = { start: null, extendedAt: null, handEnd: null, autoEnd: null, skippedAt: null, supersededAt: null, override: null };

export function runIdFor(eventId, announcedAt) {
  return `${eventId}@${iso(toMs(announcedAt))}`;
}

export function newRun(eventId, announcedAt, extra = {}, now = new Date()) {
  const at = instant(announcedAt);
  const stamp = instant(now);
  return {
    id: extra.id || runIdFor(eventId, at),
    eventId,
    announcedAt: at,
    // A copy of the event's title at the time, so history still reads after
    // its definition has been deleted and eventually purged.
    title: typeof extra.title === 'string' ? extra.title : '',
    ...deriveRun(NO_FACTS),
    facts: { ...NO_FACTS },
    createdAt: stamp,
    updatedAt: stamp,
    updatedBy: null,
    deleted: false,
    deletedAt: null
  };
}

export function isLiveRun(r) { return !!r && !r.deleted; }
export function liveRuns(list) { return (list || []).filter(isLiveRun); }

/**
 * The facts of a run. A record written without them (by hand, or by anything
 * older than the facts) has them read back out of its visible fields — the
 * one thing that can't be recovered is the plan of a run that was extended,
 * which only matters to a merge against a second start.
 */
export function factsOf(run) {
  if (!run) return { ...NO_FACTS };
  if (run.facts && typeof run.facts === 'object') return { ...NO_FACTS, ...run.facts };
  const reason = run.endReason || (run.endedAt ? 'manual' : null);
  return {
    start: run.startedAt
      ? { at: run.startedAt, plannedEnd: run.plannedEnd || (reason === 'auto' ? run.endedAt : null) || null }
      : null,
    extendedAt: run.extended ? run.extendedAt || run.updatedAt || null : null,
    handEnd: run.endedAt && reason !== 'auto' && reason !== 'skipped' ? { at: run.endedAt, reason } : null,
    autoEnd: run.endedAt && reason === 'auto' ? run.endedAt : null,
    skippedAt: run.endedAt && reason === 'skipped' ? run.endedAt : null
  };
}

const sortFacts = f => sortKeys({
  ...f,
  start: f.start ? sortKeys(f.start) : null,
  handEnd: f.handEnd ? sortKeys(f.handEnd) : null,
  override: f.override ? sortKeys(f.override) : null
});

// The manual edit override is settled last-write-wins on its own stamp — a
// correction is a decision, and the most recent one is the one meant (unlike
// the phase facts, which are earliest-wins records of WHEN things happened).
// Ties break by content so two devices settle them the same way.
function pickOverride(a, b) {
  if (!a) return b || null;
  if (!b) return a || null;
  const ta = toMs(a.at);
  const tb = toMs(b.at);
  if (tb > ta) return b;
  if (ta > tb) return a;
  return stable(b) > stable(a) ? b : a;
}

/** Two devices' facts: the earliest of each (the override, the latest). */
export function joinFacts(a, b) {
  const pickStart = earliest([a.start, b.start].filter(Boolean), s => s.at,
    s => ({ at: s.at, plannedEnd: s.plannedEnd || null }));
  const pickHand = earliest([a.handEnd, b.handEnd].filter(Boolean), e => e.at,
    e => ({ at: e.at, reason: e.reason || 'manual' }));
  // Facts a later version adds are kept too — the larger value when both
  // sides hold one, which is arbitrary but the same on both devices.
  const extra = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (k in NO_FACTS) continue;
    extra[k] = !(k in a) ? b[k] : !(k in b) ? a[k] : stable(b[k]) > stable(a[k]) ? b[k] : a[k];
  }
  return sortFacts({
    ...extra,
    start: pickStart ? { at: pickStart.at, plannedEnd: pickStart.plannedEnd || null } : null,
    extendedAt: minIso(a.extendedAt, b.extendedAt),
    handEnd: pickHand ? { at: pickHand.at, reason: pickHand.reason || 'manual' } : null,
    autoEnd: minIso(a.autoEnd, b.autoEnd),
    skippedAt: minIso(a.skippedAt, b.skippedAt),
    supersededAt: minIso(a.supersededAt, b.supersededAt),
    override: pickOverride(a.override, b.override)
  });
}

/**
 * What a run's facts add up to — the visible fields. The story is read
 * against the FIRST start S, whose plan ends at P:
 *
 *   · an Extend counts only if it came while that plan was still running
 *     (before P); one pressed later, on a device that had started later, came
 *     after the run had already ended by its plan.
 *   · the run ends at the earliest of
 *       – the first end given by hand,
 *       – an auto-end some device wrote down — unless an Extend came before it
 *         (that device didn't know the person had said "keep going"),
 *       – P itself — unless the Extend counted, and only once some fact proves
 *         P has passed (no fact means no clock: statusOf reads the clock, and
 *         reconcile writes the auto-end down when it gets there);
 *     an exact tie goes to the auto-end — a hand end at the plan's very end
 *     is one the plan had already made. A hand end keeps the reason its
 *     device gave it: 'manual' on a run that turns out to have been extended
 *     elsewhere is the one device pressing End without knowing — a real end,
 *     pressed rather than typed, which is all 'manual' says.
 *   · without a start, the first Skip ends it.
 *
 * So no end is ever later than one a device actually recorded, never later
 * than the plan of the real start unless that plan was extended in time, and
 * never in the future (P only counts once something happened at or past it).
 */
export function deriveRun(facts) {
  const f = { ...NO_FACTS, ...(facts || {}) };
  // A manual correction to a finished run's span (editRun) replaces the derived
  // story wholesale — it is a deliberate decision about what happened, settled
  // last-write-wins in the merge (pickOverride), not another phase fact to
  // reconcile against the clock. The phase facts stay beneath it untouched, so
  // removing the override would restore the original reading.
  if (f.override && f.override.startedAt) {
    const ended = f.override.endedAt || null;
    return {
      startedAt: f.override.startedAt,
      plannedEnd: ended,
      extended: false,
      extendedAt: null,
      endedAt: ended,
      endReason: ended ? (f.override.endReason || 'edited') : null
    };
  }
  const none = { startedAt: null, plannedEnd: null, extended: false, extendedAt: null, endedAt: null, endReason: null };
  if (!f.start) return f.skippedAt ? { ...none, endedAt: f.skippedAt, endReason: 'skipped' } : none;

  const P = f.start.plannedEnd || null;
  const E = f.extendedAt;
  const extendedInTime = !!E && (!P || toMs(E) < toMs(P));

  const candidates = [];
  if (f.handEnd) candidates.push({ at: f.handEnd.at, reason: f.handEnd.reason || 'manual', rank: 1 });
  if (f.autoEnd && !(E && toMs(E) < toMs(f.autoEnd))) candidates.push({ at: f.autoEnd, reason: 'auto', rank: 0 });
  if (f.supersededAt) candidates.push({ at: maxIso(f.supersededAt, f.start.at), reason: 'superseded', rank: 2 });
  if (P && !extendedInTime) {
    const passed = [f.handEnd && f.handEnd.at, f.autoEnd, E, f.supersededAt].some(x => x && toMs(x) >= toMs(P));
    if (passed) candidates.push({ at: P, reason: 'auto', rank: 0 });
  }
  const end = earliest(candidates, c => c.at, c => ({ rank: c.rank, reason: c.reason }));

  const extended = extendedInTime && (!end || toMs(E) < toMs(end.at));
  return {
    startedAt: f.start.at,
    plannedEnd: extended ? null : end && end.reason === 'auto' ? end.at : P,
    extended,
    extendedAt: extended ? E : null,
    endedAt: end ? end.at : null,
    endReason: end ? end.reason : null
  };
}

// Add facts to a run and re-derive what it shows.
function withFacts(run, patch, at, by) {
  const facts = sortFacts({ ...factsOf(run), ...patch });
  return { ...run, ...deriveRun(facts), facts, updatedAt: at, updatedBy: by || run.updatedBy || null };
}

/**
 * 'announced' | 'running' | 'ended' at `now`. A run whose planned end has
 * passed reads as ended even before reconcile has written that down — the
 * screen must never show a run as live past the point its record will say it
 * stopped.
 */
export function statusOf(run, now = new Date()) {
  if (!run) return null;
  if (run.endedAt) return 'ended';
  if (run.startedAt) {
    return run.plannedEnd && toMs(now) >= toMs(run.plannedEnd) ? 'ended' : 'running';
  }
  return 'announced';
}

/** Start an announced run: startedAt = now, plannedEnd = now + duration. */
export function startRun(run, now = new Date(), duration, by = null) {
  if (!run || run.deleted) throw new Error('no-run');
  if (run.startedAt || run.endedAt) throw new Error('not-announced');
  const d = normalizeDuration(duration);
  if (!d) throw new RangeError('bad-duration');
  const at = instant(now);
  const end = addDuration(at, d);
  if (!Number.isFinite(end) || end <= toMs(at)) throw new RangeError('bad-duration');
  return withFacts(run, { start: { at, plannedEnd: iso(end) } }, at, by);
}

/**
 * Keep a running run open past its plan: the planned end (and with it the
 * auto-end) goes away, and the run has to be ended by hand, with a time.
 * Only possible BEFORE the planned end — once that has passed the run has
 * already ended, and extending it would rewrite a time that was meant.
 */
export function extendRun(run, now = new Date(), by = null) {
  const at = instant(now);
  if (!run || run.deleted || statusOf(run, at) !== 'running') throw new Error('not-running');
  if (run.extended) return run;
  return withFacts(run, { extendedAt: minIso(factsOf(run).extendedAt, at) }, at, by);
}

/**
 * Why `endRun(run, when, reason, now)` would refuse, or null if it wouldn't.
 * The editor asks this first, so the person sees the reason instead of an
 * exception.
 *
 *   'not-running'      not started, already ended (or past its planned end,
 *                      which is the same thing — see statusOf), or deleted
 *   'bad-now'          `now` isn't a time
 *   'bad-time'         `when` isn't a time
 *   'before-start'     an end before the run began
 *   'in-future'        an end that hasn't happened yet
 *   'not-extended'     'extended-manual' on a run that wasn't extended
 *   'extended'         'manual'/'auto' on a run that was: it has no planned
 *                      end, so it can only end at a time somebody gives it
 *   'too-early'        'auto' before the planned end
 *   'bad-reason'
 */
export function endProblem(run, when, reason, now = new Date()) {
  if (!run || run.deleted || !run.startedAt || run.endedAt) return 'not-running';
  if (!['manual', 'auto', 'extended-manual'].includes(reason)) return 'bad-reason';
  const n = toMs(now);
  if (Number.isNaN(n)) return 'bad-now';
  if (reason === 'auto') {
    if (run.extended || !run.plannedEnd) return 'extended';
    return n >= toMs(run.plannedEnd) ? null : 'too-early';
  }
  // Past its plan, a run on a plan has ended — by itself, at that plan. Ending
  // it by hand now would make the answer depend on whether reconcile happened
  // to write the auto-end down first.
  if (!run.extended && run.plannedEnd && n >= toMs(run.plannedEnd)) return 'not-running';
  const w = toMs(when);
  if (Number.isNaN(w)) return 'bad-time';
  if (w < toMs(run.startedAt)) return 'before-start';
  if (w > n) return 'in-future';
  if (reason === 'manual') return run.extended || !run.plannedEnd ? 'extended' : null;
  return run.extended ? null : 'not-extended';
}

/**
 * End a running run. 'auto' always dates the end to plannedEnd — never `when`,
 * never `now` — which is the whole point: the app noticing late must not move
 * the end. Throws (RangeError, message = the endProblem code) when refused.
 */
export function endRun(run, when, reason, now = new Date(), by = null) {
  const problem = endProblem(run, when, reason, now);
  if (problem) throw new RangeError(problem);
  const at = instant(now);
  const facts = factsOf(run);
  return reason === 'auto'
    ? withFacts(run, { autoEnd: minIso(facts.autoEnd, run.plannedEnd) }, at, by)
    : withFacts(run, { handEnd: { at: instant(when), reason } }, at, by);
}

/**
 * Why `editRun(run, { startedAt, endedAt }, now)` would refuse, or null. The
 * run editor asks this first, so the person sees the reason instead of an
 * exception.
 *
 *   'not-editable'  no run, deleted, or it never started (an announcement is
 *                   skipped, not edited — it has no span to correct)
 *   'not-ended'     still running: end it from the Events tab first, where a
 *                   live time still means something
 *   'bad-start'     the start isn't a time
 *   'bad-time'      the end isn't a time
 *   'before-start'  an end at or before the start
 *   'in-future'     a start or end that hasn't happened yet
 */
export function editProblem(run, { startedAt, endedAt } = {}, now = new Date()) {
  if (!run || run.deleted || !run.startedAt) return 'not-editable';
  if (statusOf(run, now) !== 'ended') return 'not-ended';
  const n = toMs(now);
  const s = toMs(startedAt);
  const e = toMs(endedAt);
  if (Number.isNaN(s)) return 'bad-start';
  if (Number.isNaN(e)) return 'bad-time';
  if (e <= s) return 'before-start';
  if (s > n || e > n) return 'in-future';
  return null;
}

/**
 * Correct a finished run's start and end by hand — the one way history is
 * rewritten, for a forgotten or mistimed stop, on any past day. It writes a
 * single `override` fact (last-write-wins across devices; see joinFacts) that
 * replaces the derived span, and leaves the phase facts untouched beneath it,
 * so the edit survives sync and a later edit supersedes an earlier one. Throws
 * (RangeError, message = the editProblem code) when refused.
 */
export function editRun(run, { startedAt, endedAt } = {}, now = new Date(), by = null) {
  const problem = editProblem(run, { startedAt, endedAt }, now);
  if (problem) throw new RangeError(problem);
  const at = instant(now);
  return withFacts(
    run,
    { override: { startedAt: instant(startedAt), endedAt: instant(endedAt), endReason: 'edited', at, by: by || null } },
    at, by
  );
}

/** Dismiss an announcement without running it. */
export function skipRun(run, now = new Date(), by = null) {
  if (!run || run.deleted || run.startedAt || run.endedAt) throw new Error('not-announced');
  const at = instant(now);
  return withFacts(run, { skippedAt: minIso(factsOf(run).skippedAt, at) }, at, by);
}

/** Write down an end that has already happened: the auto-end at plannedEnd. */
export function settleRun(run, now = new Date(), by = null) {
  if (!run || run.deleted || !run.startedAt || run.endedAt || run.extended || !run.plannedEnd) return run;
  const n = toMs(now);
  return !Number.isNaN(n) && n >= toMs(run.plannedEnd) ? endRun(run, run.plannedEnd, 'auto', now, by) : run;
}

/**
 * Close an open run at the moment a later run of the same event was started
 * (`at`) — reconcile's repair for the one merge that can leave an event with
 * two runs going at once (see 'superseded' above). Only a run still RUNNING at
 * `now`: one that has ended — by hand, or because its plan ran out, written
 * down or not — already has its end, and a later start doesn't move it. The
 * time is held between the run's own start and `now`.
 */
export function supersedeRun(run, at, now = new Date(), by = null) {
  const stamp = instant(now);
  if (!run || run.deleted || statusOf(run, stamp) !== 'running') return run;
  const when = minIso(maxIso(instant(at), run.startedAt), stamp);
  return withFacts(run, { supersededAt: minIso(factsOf(run).supersededAt, when) }, stamp, by);
}

/**
 * A deleted announcement. History is not deletable: a run that was started is
 * the record of something that happened, and this refuses it.
 */
export function tombstoneRun(run, now = new Date(), by = null) {
  if (!run) throw new Error('no-run');
  if (run.startedAt) throw new Error('started-runs-are-history');
  if (run.deleted) return run;
  const at = instant(now);
  return { ...run, deleted: true, deletedAt: at, updatedAt: at, updatedBy: by || run.updatedBy || null };
}

/** Announcements that are due and waiting for an answer, oldest first. */
export function dueAnnouncements(runs, now = new Date()) {
  const n = toMs(now);
  return liveRuns(runs)
    .filter(r => statusOf(r, now) === 'announced' && toMs(r.announcedAt) <= n)
    .sort((a, b) => toMs(a.announcedAt) - toMs(b.announcedAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

// --- the next announcement -----------------------------------------------------------
//
// ONE rule for when a definition's next run is announced, so that every device
// — and every path on one device (the end of a run, a reconcile days later, an
// edited schedule) — asks nextOccurrence the same question and gets the same
// instant, hence the same derived run id.

/** The instant a started or finished run used its schedule up to. */
export function consumedMark(run, since = -Infinity) {
  const a = toMs(run.announcedAt);
  const b = toMs(run.startedAt || run.endedAt);
  if (Number.isNaN(b)) return a;
  // Answered before the schedule last changed: its announcement belonged to
  // the schedule that was replaced, and must not swallow the new one's
  // occurrences — a monthly announcement for the 31st, skipped early, says
  // nothing about the Mondays of a weekly schedule set up since.
  return b >= since ? Math.max(a, b) : b;
}

/** When the event's schedule was last set — creating it counts. */
export function scheduleStamp(event) {
  return (event.fieldAt && event.fieldAt.schedule) || event.updatedAt || event.createdAt || null;
}

/**
 * When the next announcement of `event` falls, given its runs: the first
 * occurrence after everything already used up — the latest of each started or
 * finished run's announcement and start (a skipped one counts from when it was
 * skipped), and the moment the schedule was last set. (A run still running is
 * counted too, so the answer stays defined while one is open; reconcile only
 * announces once nothing is.)
 *
 * Measured from the START, not from the end, and that is a choice: a run's end
 * differs between devices (one ended it by hand, the other wrote down the
 * auto-end) where its start does not, and measuring from the start also means
 * a run started late doesn't leave a backlog of stale announcements behind it
 * — a daily mission ignored for a week asks once, not seven times. Measured
 * from the announcement as well, so a run started EARLY doesn't announce its
 * own occurrence a second time. And measured from the schedule's last change,
 * so an edited schedule starts afresh instead of announcing what the old one
 * would have owed.
 */
export function expectedNextAt(event, runs) {
  if (!event || event.deleted) return null;
  let mark = toMs(scheduleStamp(event));
  if (Number.isNaN(mark)) mark = 0;
  const since = mark;
  for (const r of runs || []) {
    if (!r || r.deleted || r.eventId !== event.id || !(r.endedAt || r.startedAt)) continue;
    const m = consumedMark(r, since);
    if (!Number.isNaN(m) && m > mark) mark = m;
  }
  return nextOccurrence(event.schedule, mark);
}

/**
 * Whether this device can work out `schedule` at all. False for a recurring
 * schedule in a zone this engine's Intl doesn't know (a zone newer than its
 * data), and for a kind, period or time it can't read — data from a newer
 * version, say. Such a schedule must be left to a device that CAN read it:
 * guessing (with the local clock, or by calling it "nothing ahead") would
 * name a different instant than that device does, and the two would replace
 * each other's announcement on every sync, for ever.
 */
export function canEvaluate(schedule) {
  if (!schedule || typeof schedule !== 'object') return false;
  if (schedule.kind === 'once') return !Number.isNaN(toMs(schedule.at));
  if (schedule.kind !== 'recurring') return false;
  const n = Number(schedule.n);
  if (!PERIOD[schedule.every] || !Number.isInteger(n) || n < 1 || !parseTime(schedule.time)) return false;
  return !schedule.tz || !!formatterFor(schedule.tz);
}

/**
 * One run from two devices: the earliest of each fact (joinFacts), and the
 * visible fields read back out of them (deriveRun). The completions pattern,
 * per phase of the run — each phase carries its own time and settles on its
 * own — with "earliest" rather than "latest" as the rule, because these are
 * facts about when something happened rather than states being overwritten:
 *
 *   START  the first press is when it began, and its plan is the plan.
 *   EXTEND counts if it came before that plan ran out.
 *   END    the earliest end that holds (see deriveRun). Never the latest-
 *          WRITTEN one: two ends of one run come from two devices that each
 *          thought it was still running, and taking the one written last would
 *          stretch the run — exactly what this model exists to prevent.
 *   DELETE a tombstone wins, except over a run that was started: history is
 *          never deleted by a merge.
 *
 * So an ended run stays ended against any open version of itself, older or
 * newer — the one exception being an auto-end that an earlier Extend makes
 * void. Facts are only ever added, each is a min, and the visible fields are
 * a function of the facts: the result is the same in either order and any
 * grouping, and merging again changes nothing.
 *
 * Fields this version doesn't know about are settled per field, each by when
 * it was written (see mergeLoose), so nothing is dropped and the grouping
 * still doesn't matter. A later version that needs more adds its own facts,
 * which are kept and merged like the rest (joinFacts).
 */
// What a run merge settles by rule: identity, the derived fields, the facts.
const RUN_SETTLED = new Set([
  'id', 'eventId', 'announcedAt', 'title', 'startedAt', 'plannedEnd', 'extended', 'extendedAt',
  'endedAt', 'endReason', 'facts', 'createdAt', 'updatedAt', 'updatedBy', 'deleted', 'deletedAt', 'fieldAt'
]);

export function mergeRun(mine, theirs) {
  if (!mine) return theirs;
  if (!theirs) return mine;
  const both = [mine, theirs];
  const win = newerOf(mine, theirs);
  const facts = joinFacts(factsOf(mine), factsOf(theirs));
  const deleted = !facts.start && both.some(r => r.deleted);
  const { values, stamps } = mergeLoose(mine, theirs, RUN_SETTLED);
  return sortKeys({
    ...values,
    ...(Object.keys(stamps).length ? { fieldAt: sortKeys(stamps) } : {}),
    // identity never changes; the newer row's copy, should two ever differ
    id: win.id,
    eventId: win.eventId,
    announcedAt: win.announcedAt,
    title: win.title !== undefined ? win.title : (mine.title ?? theirs.title ?? ''),
    updatedAt: win.updatedAt || null,
    updatedBy: win.updatedBy || null,
    ...deriveRun(facts),
    facts,
    deleted,
    deletedAt: deleted
      ? maxIso(...both.map(r => (r.deleted ? r.deletedAt || r.updatedAt : null)))
      : null,
    createdAt: minIso(mine.createdAt, theirs.createdAt) || win.createdAt || null
  });
}

export function mergeRuns(mine, theirs) {
  return mergeById(mergeById([], mine, mergeRun), theirs, mergeRun);
}

// --- reconcile: what the clock has already decided ---------------------------
//
// Alarms only NOTIFY; nothing writes a run's state while the app is closed. So
// whenever the app wakes (start, foreground, after a sync, on the clock tick
// while open) this brings the runs up to date, purely from the data and the
// clock:
//
//   1. a running run whose planned end has passed ends AT ITS PLANNED END —
//      however long the app was asleep (the time-true end);
//   2. a run still going while a LATER run of the same event has been started
//      is closed where that one began ('superseded') — the one state a merge
//      can produce that a merge can't repair (see supersedeRun);
//   3. every live definition holds exactly ONE open run: if one is running,
//      any waiting announcements beside it go (a duplicate from the other
//      device, say); otherwise the waiting one must be the announcement the
//      schedule calls for next, and a stale one (the schedule was edited, here
//      or on the other device) is replaced;
//   4. a definition with no open run gets its next announcement — which may
//      lie in the past, and is then due at once: a monthly mission that
//      finished late is still owed this month;
//   5. a deleted definition's waiting announcements go; a run already started
//      is left alone (history), and nothing new is announced;
//   6. a definition whose schedule this device can't read (canEvaluate) is
//      left exactly as it is — announcing it is the business of a device that
//      can.
//
// Deterministic: the same events, runs and `now` give the same answer, and a
// new run's id is derived from what it announces — so two devices reconciling
// the same data independently create the SAME record and sync folds them into
// one. Idempotent: reconciling the result again changes nothing. When nothing
// changes, the very same `runs` array comes back.

// A run id that is free in `taken`: the derived one, or — when a tombstone
// already holds it (the schedule was moved away and back) — the next suffix.
function freeId(eventId, at, taken) {
  const base = runIdFor(eventId, at);
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}#${i}`)) return `${base}#${i}`;
}

export function reconcile(events, runs, now = new Date()) {
  const list = Array.isArray(runs) ? runs : [];
  let out = null;                                   // copy on first write
  const write = (i, r) => { if (!out) out = list.slice(); out[i] = r; };
  const cur = () => out || list;
  const ended = [];
  const created = [];
  const removed = [];

  list.forEach((r, i) => {
    const s = settleRun(r, now);
    if (s !== r) { write(i, s); ended.push(s.id); }
  });

  const taken = new Set(list.filter(Boolean).map(r => r.id));
  const byId = (a, b) => (a.r.id < b.r.id ? -1 : a.r.id > b.r.id ? 1 : 0);
  const superseded = [];
  for (const ev of events || []) {
    if (!ev || !ev.id) continue;

    // "Later" by occurrence, then by start, then by id — a total order, so
    // two copies of the SAME occurrence (a schedule moved away and back on one
    // device while the other still held the original, each then started)
    // resolve too: the copy started first gives way to the one started after.
    const started = cur()
      .map((r, i) => ({ r, i }))
      .filter(({ r }) => r && !r.deleted && r.eventId === ev.id && r.startedAt);
    const after = (y, x) => {
      const d = toMs(y.announcedAt) - toMs(x.announcedAt) || toMs(y.startedAt) - toMs(x.startedAt);
      return d > 0 || (d === 0 && y.id > x.id);
    };
    for (const x of started) {
      if (x.r.endedAt) continue;
      const later = started.filter(({ r }) => after(r, x.r)).map(({ r }) => toMs(r.startedAt));
      if (!later.length) continue;
      const s = supersedeRun(x.r, iso(Math.min(...later)), now);
      if (s !== x.r) { write(x.i, s); superseded.push(s.id); }
    }

    const open = cur()
      .map((r, i) => ({ r, i }))
      .filter(({ r }) => r && !r.deleted && r.eventId === ev.id && !r.endedAt);
    const waiting = open.filter(({ r }) => !r.startedAt).sort(byId);
    const drop = ({ r, i }) => { write(i, tombstoneRun(r, now)); removed.push(r.id); };

    if (ev.deleted || open.some(({ r }) => r.startedAt)) { waiting.forEach(drop); continue; }
    // A schedule this device can't read is the other device's to announce.
    if (!canEvaluate(ev.schedule)) continue;

    const at = expectedNextAt(ev, cur());
    const keep = at ? waiting.find(({ r }) => toMs(r.announcedAt) === toMs(at)) : null;
    waiting.forEach(w => { if (w !== keep) drop(w); });
    if (!keep && at) {
      const run = newRun(ev.id, at, { id: freeId(ev.id, at, taken), title: ev.title || '' }, now);
      if (!out) out = list.slice();
      out.push(run);
      taken.add(run.id);
      created.push(run.id);
    }
  }
  return { runs: out || list, changed: !!out, ended, superseded, created, removed };
}

// --- labels --------------------------------------------------------------------
//
// Short, fixed-format phrases for notifications and rows. Fixed rather than
// locale-formatted: a notification's summary line is written once, when the
// alarm is set, and should read the same wherever it is shown.

const trimNum = v => String(Math.round(v * 100) / 100);

/** '45 min', '2 h', '1.5 h', '1 day', '3 days'. */
export function durationLabel(duration) {
  const d = normalizeDuration(duration);
  if (!d) return '';
  if (d.unit === 'hours') return d.value < 1 ? `${Math.round(d.value * 60)} min` : `${trimNum(d.value)} h`;
  return `${trimNum(d.value)} day${d.value === 1 ? '' : 's'}`;
}

const UNIT_WORDS = { month: ['Monthly', 'months'], week: ['Weekly', 'weeks'], day: ['Daily', 'days'] };

/** 'Monthly · 1st · 09:00', 'Every 2 weeks · Sunday · 18:00', 'Daily · 07:00', 'One-off'. */
export function scheduleLabel(schedule) {
  if (!schedule) return '';
  if (schedule.kind === 'once') return 'One-off';
  const words = UNIT_WORDS[schedule.every];
  const n = Number(schedule.n);
  if (!words || !Number.isInteger(n) || n < 1) return '';
  const head = n === 1 ? words[0] : `Every ${n} ${words[1]}`;
  const where = schedule.every === 'month'
    ? (schedule.anchor === 'end' ? 'last day' : '1st')
    : schedule.every === 'week'
      ? (schedule.anchor === 'end' ? 'Sunday' : 'Monday')
      : null;
  return [head, where, parseTime(schedule.time) ? schedule.time : null].filter(Boolean).join(' · ');
}

// --- the editor's draft -----------------------------------------------------------
//
// The definition editor works on a DRAFT — flat, every value a string the way
// form controls hold them — and turns it into an event only on save. Keeping
// the translation here makes "what does the form mean" testable without
// rendering anything, and keeps every toggle's half alive while you flip: set
// "every 2 weeks", look at One-off, come back, and the 2 is still there.

const localInput = ms => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** A draft for `event`, or for a new one when `event` is null. */
export function draftOf(event, now = new Date()) {
  const s = event && event.schedule;
  const recurring = s && s.kind === 'recurring' ? s : null;
  const once = s && s.kind === 'once' ? s : null;
  const d = normalizeDuration(event && event.defaultDuration) || { value: 1, unit: 'hours' };
  // a one-off that hasn't got a time yet is offered the next full hour — a
  // LOCAL hour, which in India or Newfoundland is not a UTC one
  const nextHour = (() => { const x = new Date(toMs(now) + 60000); x.setMinutes(60, 0, 0); return x.getTime(); })();
  const base = recurring || { every: 'week', n: 1, anchor: 'start', time: '09:00' };
  return {
    title: (event && event.title) || '',
    kind: once ? 'once' : 'recurring',
    at: localInput(once && !Number.isNaN(toMs(once.at)) ? toMs(once.at) : nextHour),
    every: EVERY.includes(base.every) ? base.every : 'week',
    n: String(Number.isInteger(Number(base.n)) && Number(base.n) >= 1 ? Number(base.n) : 1),
    anchor: base.anchor === 'end' ? 'end' : 'start',
    time: parseTime(base.time) ? base.time : '09:00',
    // empty for a new event: the model picks the first occurrence's day
    // (firstDayOf) — shown as a placeholder until somebody chooses
    startsOn: recurring && parseKey(recurring.startsOn) ? recurring.startsOn : '',
    tz: (recurring && recurring.tz) || null,
    value: String(d.value),
    unit: d.unit,
    fullscreen: !!(event && event.fullscreen),
    image: (event && event.image) || null,
    cls: alarmClass(event && event.cls)
  };
}

/** The schedule a draft describes (startsOn may still be empty). */
export function scheduleOfDraft(draft) {
  if (draft.kind === 'once') {
    const ms = toMs(draft.at ? new Date(draft.at) : NaN);
    return { kind: 'once', at: Number.isNaN(ms) ? null : iso(ms) };
  }
  const out = {
    kind: 'recurring',
    every: draft.every,
    n: Number(draft.n),
    anchor: draft.every === 'day' ? 'start' : draft.anchor,
    time: draft.time
  };
  if (draft.startsOn) out.startsOn = draft.startsOn;
  if (draft.tz) out.tz = draft.tz;
  return out;
}

export const durationOfDraft = draft => ({ value: Number(draft.value), unit: draft.unit });

/**
 * Why a draft can't be saved, or null:
 *   'title'      nothing to call it
 *   'once-at'    a one-off with no time, or one moved into the past
 *   'n'          "every" isn't a whole number from 1 to 99
 *   'time'       no time of day
 *   'starts-on'  a start date that isn't a date
 *   'duration'   a duration outside a minute … ten years
 *
 * `base` is the draft the editor opened with (null for a new event). A
 * one-off's time must lie ahead only when it is being SET: one whose time has
 * come can still be renamed, or given another duration before it's started.
 */
export function draftProblem(draft, now = new Date(), base = null) {
  if (!String(draft.title || '').trim()) return 'title';
  if (draft.kind === 'once') {
    const ms = toMs(draft.at ? new Date(draft.at) : NaN);
    const kept = base && base.kind === 'once' && draft.at === base.at;
    if (Number.isNaN(ms) || (ms <= toMs(now) && !kept)) return 'once-at';
  } else {
    const n = Number(draft.n);
    if (!Number.isInteger(n) || n < 1 || n > 99) return 'n';
    if (!parseTime(draft.time)) return 'time';
    if (draft.startsOn && !parseKey(draft.startsOn)) return 'starts-on';
  }
  return normalizeDuration(durationOfDraft(draft)) ? null : 'duration';
}

/** The patch a valid draft makes: title, schedule and duration. */
export function eventPatchOf(draft) {
  return {
    title: String(draft.title).trim(),
    schedule: scheduleOfDraft(draft),
    defaultDuration: normalizeDuration(durationOfDraft(draft)),
    fullscreen: !!draft.fullscreen,
    image: draft.image || null,
    cls: alarmClass(draft.cls)
  };
}

/**
 * What saving `draft` should write: for a new event (`base` null) the whole
 * patch; for an edit, ONLY the fields that differ from what the editor opened
 * with. Sending the untouched ones too would stamp them as edited now — and a
 * rename the other device synced in while this editor was open would be
 * reverted by a save that never touched the title.
 */
export function draftChanges(base, draft) {
  const next = eventPatchOf(draft);
  if (!base) return next;
  const was = eventPatchOf(base);
  return Object.fromEntries(Object.entries(next).filter(([k, v]) => stable(v) !== stable(was[k])));
}

/**
 * What a definition is waiting on, in one answer — the list row and the
 * editor both read it, so they can't disagree:
 *   { kind: 'running', run, since, next }  a run is going (next: what comes after it)
 *   { kind: 'waiting', run, since }        an announcement waits for an answer
 *   { kind: 'next', run, at }              the next announcement, still ahead
 *   { kind: 'none' }                        nothing ahead on this schedule
 * Read it against reconciled runs (reconcile's preview), as the screens do.
 */
export function upcomingOf(event, runs, now = new Date()) {
  const open = (runs || []).find(r => r && !r.deleted && r.eventId === event.id && !r.endedAt
    && statusOf(r, now) !== 'ended');
  if (open && open.startedAt) {
    return { kind: 'running', run: open, since: open.startedAt, next: expectedNextAt(event, runs) };
  }
  if (open) {
    return toMs(open.announcedAt) <= toMs(now)
      ? { kind: 'waiting', run: open, since: open.announcedAt }
      : { kind: 'next', run: open, at: open.announcedAt };
  }
  const at = expectedNextAt(event, runs);
  return at ? { kind: 'next', run: null, at } : { kind: 'none' };
}

/**
 * The start date the editor shows — and therefore saves. Picked by hand
 * (`touched`), it stands. Otherwise it follows the schedule: a new event
 * starts on its first occurrence (firstDayOf); an existing one keeps its
 * phase — unless its period itself changed (every, n, first/last day), when
 * the old phase means nothing and could hold the first run back for weeks.
 * '' while the schedule half of the draft doesn't make sense yet.
 */
export function startsOnOf(base, draft, touched, now = new Date()) {
  if (draft.kind !== 'recurring') return '';
  if (touched && parseKey(draft.startsOn)) return draft.startsOn;
  const shape = x => [x.every, x.n, x.every === 'day' ? 'start' : x.anchor].join();
  if (base && base.kind === 'recurring' && shape(base) === shape(draft) && parseKey(base.startsOn)) return base.startsOn;
  const probe = { ...draft, title: 'x', value: '1', unit: 'hours', startsOn: '' };
  if (draftProblem(probe, now, base)) return '';
  return firstDayOf(scheduleOfDraft(probe), now);
}
