// modules/planner/model.js — pure, UI-free logic for the planner.
// Kept separate so it can be reasoned about (and tested) without React.

export const AREAS = [
  {
    id: 'business', label: 'Businesses', accent: '#E0A458',
    subs: [
      { id: 'p4rk',  label: 'P4RK',        accent: '#E07B39' }, // orange
      { id: 'rhre',  label: 'RH RE',       accent: '#C0453F' }, // red
      { id: 'admin', label: 'Admin & rest', accent: '#8A8580' }  // grey
    ]
  },
  { id: 'school',  label: 'School',  accent: '#5B84B1', subs: [] },
  { id: 'private', label: 'Private', accent: '#7E9B6A', subs: [] }
];

export function areaOf(id) {
  return AREAS.find(a => a.id === id) || AREAS[2];
}

export function subsOf(areaId) {
  return areaOf(areaId).subs || [];
}

export function subLabel(areaId, subId) {
  if (!subId) return null;
  return (subsOf(areaId).find(s => s.id === subId) || {}).label || null;
}

export function subAccent(areaId, subId) {
  if (!subId) return null;
  return (subsOf(areaId).find(s => s.id === subId) || {}).accent || null;
}

// The colour an item should wear: its sub-list's if it has one, else its area's.
// Used for row borders, chips and calendar dots so a colour means one thing everywhere.
export function accentFor(item) {
  if (!item) return AREAS[2].accent;
  return subAccent(item.area, item.sub) || areaOf(item.area).accent;
}

// ABCDE — A is must-do, E is eliminate. Order here is the sort order.
export const PRIORITIES = [
  { id: 'A', label: 'Must do',   hint: 'Serious consequences if skipped' },
  { id: 'B', label: 'Should do', hint: 'Mild consequences' },
  { id: 'C', label: 'Nice to do', hint: 'No consequences' },
  { id: 'D', label: 'Delegate',  hint: 'Someone else should do it' },
  { id: 'E', label: 'Eliminate', hint: 'Drop it' }
];

export const METHODS = [
  { id: 'ivy', label: 'Ivy Lee', hint: 'Six tasks, ranked, done in order' },
  { id: '135', label: '1-3-5',   hint: 'One big, three medium, five small' }
];

export const SLOTS = { big: 1, medium: 3, small: 5 };

// --- dates ----------------------------------------------------------------

export function dateKey(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function fromKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(d, n) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

export function sameKey(a, b) { return dateKey(a) === dateKey(b); }

export function isToday(key) { return key === dateKey(); }

// --- the checklist's logical "today" --------------------------------------
//
// A day need not end at midnight. Someone who finishes at 1 or 2 a.m. is still
// in "today" as they live it, and a daily ticked then should count for the day
// they were up for — not the next one the clock has just rolled into. `dayStart`
// (planner.settings, device-local) moves that boundary: with it at 03:00, the
// hours from midnight to 3 a.m. still belong to the day before. 0 — the default
// — is plain midnight, so nothing shifts unless it is set. This is the planner's
// own notion of today ONLY; the calendar keeps real dates, where a thing at
// 00:30 genuinely falls on that date.

/** Minutes past midnight the day begins — tolerant of a number or 'HH:MM'. */
export function dayStartMinutes(settings) {
  const v = settings && settings.dayStart;
  if (typeof v === 'number' && Number.isFinite(v)) return Math.min(1439, Math.max(0, Math.floor(v)));
  if (typeof v === 'string') {
    const m = /^(\d{1,2}):(\d{2})$/.exec(v.trim());
    if (m) { const h = +m[1], mi = +m[2]; if (h < 24 && mi < 60) return h * 60 + mi; }
  }
  return 0;
}

/**
 * The checklist's "today": the calendar date `now` falls on once the day is
 * taken to begin at `dayStart` rather than at midnight. Read off the local wall
 * clock (not a millisecond offset), so it is right across DST — a time of day
 * before the start belongs to the day before.
 */
export function todayKey(settings, now = new Date()) {
  const start = dayStartMinutes(settings);
  if (!start) return dateKey(now);
  const d = new Date(now);
  if (d.getHours() * 60 + d.getMinutes() < start) d.setDate(d.getDate() - 1);
  return dateKey(d);
}

// Short human label for a day: "today", "tomorrow", "Fri 24 Jul".
export function dayLabel(key) {
  const today = dateKey();
  if (key === today) return 'today';
  if (key === dateKey(addDays(new Date(), 1))) return 'tomorrow';
  if (key === dateKey(addDays(new Date(), -1))) return 'yesterday';
  return fromKey(key).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
}

// Combine a 'YYYY-MM-DD' + 'HH:MM' into a local Date.
export function atTime(key, hhmm) {
  const d = fromKey(key);
  if (!hhmm) return d;
  const [h, m] = hhmm.split(':').map(Number);
  d.setHours(h || 0, m || 0, 0, 0);
  return d;
}

// Month grid starting Monday; always 6 rows so the layout never jumps.
export function monthGrid(year, month) {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7; // Mon = 0
  const start = addDays(first, -offset);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

// --- items ----------------------------------------------------------------

export function newItem(partial = {}) {
  const now = new Date().toISOString();
  return {
    id: 'itm_' + Math.random().toString(36).slice(2, 10),
    kind: 'task',        // 'task' = lists/plan work · 'fixed' = a fixed daily
    title: '',
    area: 'private',
    sub: null,           // sub-list within the area (e.g. 'p4rk')
    priority: 'B',
    notes: '',
    date: null,          // 'YYYY-MM-DD' — presence makes it a calendar entry
    start: null,         // 'HH:MM'
    remind: false,
    fullscreen: false,   // deliver the reminder as a full-screen alarm (phone only)
    image: null,         // that alarm's wallpaper: a filename in the app's data dir
    reminderId: null,
    repeat: 'none',      // none | daily | weekdays | weekly
    planned: null,       // 'YYYY-MM-DD' this item is on the daily plan for
    slot: null,          // '135' slot: big | medium | small
    rank: null,          // Ivy Lee order 1..6
    method: null,        // 'ivy' | '135' — which method last placed it on a plan
    order: 0,            // manual ordering (fixed dailies)
    completions: {},     // { 'YYYY-MM-DD': { done, at } } — see below
    createdAt: now,
    // --- sync metadata (unused until sync exists, but recorded from the start:
    // retrofitting these onto months of data is far harder than carrying them) ---
    updatedAt: now,      // last local change; the basis for last-write-wins
    updatedBy: null,     // which device made that change
    deleted: false,      // tombstone: deletes are marked, never dropped, or a
    deletedAt: null,     // delete on one device gets resurrected by the other
    ...partial
  };
}

// A fixed daily: always on the day's plan, never in the lists or the picker.
export function newFixed(partial = {}) {
  return newItem({ kind: 'fixed', repeat: 'daily', priority: 'A', ...partial });
}

export function isFixed(item) { return item && item.kind === 'fixed'; }

// Work often doesn't end so much as turn into the next thing. "Mutate" finishes
// an item and opens a fresh one carrying its context — same area, sub-list,
// priority and notes — so the follow-up doesn't have to be re-entered. It's a
// NEW record on purpose: the finished one stays finished, and its history with it.
export function successorOf(item) {
  return newItem({
    title: item.title,
    area: item.area,
    sub: item.sub,
    priority: item.priority,
    notes: item.notes
  });
}

// --- sync metadata helpers -------------------------------------------------

// A tombstoned item still exists in storage but must never be shown.
export function isLive(item) { return !!item && !item.deleted; }
export function liveItems(items) { return (items || []).filter(isLive); }

// Stamp a change. Every mutation goes through this so updatedAt is never missed
// — which makes it also the right place to normalize completions, and the
// normalize has to happen HERE rather than at the caller. An old tick with no
// time of its own is dated relative to the row's last write (legacyAtFor), so a
// path that advanced updatedAt while leaving the map legacy would silently
// re-date that tick forward, and a stale tick that moves forward can overtake a
// genuine un-tick. Several paths would: the dashboard's carry-over alert and
// its row menu both read planner.items straight out of storage, passing no
// other boundary. Normalizing first, then stamping, closes it for all of them.
export function touch(item, deviceId = null) {
  return {
    ...normalizeItem(item),
    updatedAt: new Date().toISOString(),
    updatedBy: deviceId || item.updatedBy || null
  };
}

export function tombstone(item, deviceId = null) {
  const now = new Date().toISOString();
  return { ...normalizeItem(item), deleted: true, deletedAt: now, updatedAt: now, updatedBy: deviceId || null };
}

// --- completions -----------------------------------------------------------
//
// A day's completion is `{ done: boolean, at: '<ISO>' }`, keyed by 'YYYY-MM-DD'.
//
// It used to be a bare `true`, and the two maps were UNIONED on merge. That kept
// both devices' ticks (ticking Monday on the phone and Tuesday on the Mac are
// not competing edits) but it could not represent an *un*-tick: un-ticking
// removed the key, the other device still held it, and the union copied it
// straight back. The task re-checked itself, permanently — no sequence of taps
// could clear it, because the state "not done" was unsayable.
//
// Carrying the *time* the state was set makes it sayable: two devices with an
// entry for the same day settle it by which was written last, so a `done:false`
// from a minute ago beats the `done:true` from this morning. Different days
// still both survive, so nothing the union protected is lost.

// What a legacy `true` is dated when nothing better is known. The epoch on
// purpose: an entry with no provenance at all must lose to any dated write.
export const LEGACY_COMPLETION_AT = '1970-01-01T00:00:00.000Z';

// Read one stored entry, tolerating both shapes. The old `true` still has to
// read as done wherever it survives: not every reader passes through a
// normalize boundary (services/widgetSnapshot.js builds from the raw stored
// array), so tolerating it here is what lets migration be lazy.
function entryDone(entry) {
  return entry === true || !!(entry && typeof entry === 'object' && entry.done === true);
}

// Upgrade a stored completions map to the timestamped shape. Pure, total and
// idempotent — safe to run on every read, which is exactly how the migration
// works: there is no rewrite pass, old data is upgraded as it is loaded and
// persists in the new shape the next time anything is written.
//
// Entries are rebuilt down to exactly { done, at } and the keys come back
// sorted, so a map has ONE canonical form. Two devices that learned the same
// facts in different orders then hold byte-identical maps, which is what makes
// "order-independent" true of the stored JSON and not just of its meaning.
//
// `bound` dates legacy `true`s, which carry no time of their own: it is the
// item's own last-write stamp, and each legacy entry is dated to whichever is
// EARLIER, that or the start of the day it marks (see legacyAt).
export function normalizeCompletions(raw, bound = LEGACY_COMPLETION_AT) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const limit = typeof bound === 'string' && bound ? bound : LEGACY_COMPLETION_AT;
  // Built through fromEntries rather than by assignment: a stored map is
  // JSON off a disk, and `out[key] = …` for the key '__proto__' would set the
  // prototype instead of adding the day. (The union this replaced was spread-
  // based and had the same protection for free.)
  return Object.fromEntries(Object.keys(raw).sort().map(key => {
    const entry = raw[key];
    const dated = entry && typeof entry === 'object' && !Array.isArray(entry)
      ? { done: entry.done === true, at: typeof entry.at === 'string' && entry.at ? entry.at : legacyAt(key, limit) }
      // Legacy: a bare `true` meant done, and nothing else was ever written.
      : { done: entry === true, at: legacyAt(key, limit) };
    return [key, dated];
  }));
}

// When a legacy tick is deemed to have happened: the earlier of the start of
// the day it marks and the item's own last write. Both readings are guesses —
// the old shape recorded no time at all — so the guess is biased EARLY on
// purpose. A migrated tick has no real provenance and should lose to any state
// a user actually recorded, never beat it.
//
// Each half covers the other's hole. The day alone is wrong for a tick on a
// *future* day: it would migrate to a future timestamp and beat a present-day
// un-tick. `updatedAt` alone is wrong for a tick the row has been edited since:
// renaming a task in August would drag July's tick forward to August with it,
// promoting a stale tick past a genuine un-tick — the very resurrection this
// change exists to stop. The earlier of the two is wrong in neither.
//
// It also converges. For any tick older than the row's last edit — nearly all
// of them — the answer is the day key alone, so two devices agree on it even
// before they have ever synced the row. (Rejected outright: wall-clock "now",
// which differs per device and per read; normalize would not be pure.)
//
// The day starts at LOCAL midnight, via fromKey — the same clock every other
// date in this file runs on, since a day key is a local calendar date. Writing
// `${key}T00:00:00.000Z` instead would put the bound *inside* the local day for
// anyone east of UTC (02:00 in Zurich, 13:00 in Auckland), which is precisely
// where the "biased early" promise would stop being true. Two devices in
// different zones do then date the same legacy tick differently, which costs
// nothing: both hold `done:true`, both see both values once synced, and both
// pick the later one.
function legacyAt(key, bound) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return bound;
  const start = fromKey(key);
  if (Number.isNaN(start.getTime())) return bound;
  const dayStart = start.toISOString();
  return dayStart < bound ? dayStart : bound;
}

// The ONE date rule for an item's legacy ticks, and it has to be one rule: an
// item reaches a normalize from four directions — the store's hydration, the
// sync merge, toggleDone, and touch/tombstone — because the dashboard's row
// menu, its carry-over alert and the widget drain all work on items read
// straight out of storage, having passed no boundary at all. If those rules
// disagreed, the same stored tick would migrate to a different instant
// depending on which path happened to reach it first, and two devices holding
// identical bytes would settle a merge differently.
function legacyAtFor(item) {
  return (item && (item.updatedAt || item.createdAt)) || LEGACY_COMPLETION_AT;
}

// Normalize a whole item — the form the read boundaries use.
export function normalizeItem(item) {
  if (!item) return item;
  return { ...item, completions: normalizeCompletions(item.completions, legacyAtFor(item)) };
}

export function normalizeItems(items) {
  return (items || []).map(normalizeItem);
}

// Merge two completions maps day by day, keeping whichever state was written
// last. Days only one side knows about survive untouched, exactly as the union
// left them.
//
// A tie — the same `at` to the millisecond — goes to `done:false`. Losing an
// un-tick resurrects a task and it stays resurrected, which is the failure this
// whole shape exists to kill; losing a tick costs one tap. It also makes the
// rule symmetric, so the answer never depends on which side is called "mine".
//
// Both sides are normalized first, so this is correct on legacy maps too.
export function mergeCompletions(a, b) {
  const mine = normalizeCompletions(a);
  const theirs = normalizeCompletions(b);
  const days = [...new Set([...Object.keys(mine), ...Object.keys(theirs)])].sort();
  // Looked up as OWN properties: a stored day key that happens to name an
  // Object.prototype member ('constructor', 'toString') would otherwise read as
  // a truthy inherited function on whichever side lacks it, and the merge would
  // compare a real entry against that instead of seeing an absent day.
  const own = (map, key) => (Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined);
  return Object.fromEntries(days.map(key => {
    const x = own(mine, key);
    const y = own(theirs, key);
    if (!x || !y) return [key, x || y];
    if (x.at === y.at) return [key, x.done ? y : x];   // tie → not-done
    return [key, y.at > x.at ? y : x];
  }));
}

// Conflict resolution for one item: last-write-wins on the row as a whole, with
// ONE exception — `completions`, which merge per day (see above). Ticking
// things off is the most common thing you do here, so it is also the most
// likely conflict, and plain row-level LWW would silently discard one device's
// worth of it.
//
// Normalizing both sides on the way in means a legacy map merges correctly
// without any migration having run first.
export function mergeItem(mine, theirs) {
  if (!mine) return theirs ? normalizeItem(theirs) : theirs;
  if (!theirs) return normalizeItem(mine);
  const a = normalizeItem(mine);
  const b = normalizeItem(theirs);
  const aAt = a.updatedAt || a.createdAt || '';
  const bAt = b.updatedAt || b.createdAt || '';
  const winner = bAt > aAt ? b : a;
  return { ...winner, completions: mergeCompletions(a.completions, b.completions) };
}

// Merge two whole collections by item id. Order-independent and idempotent:
// merging twice, or in either direction, gives the same set of items — the
// array order follows whichever side was passed first, and nothing reads it
// (every view sorts for itself). That is what makes it safe to run on every
// sync without tracking what changed.
//
// Every item passes through normalizeItem, including ids only one side has, so
// the sync merge is also one of the two places old data is upgraded.
export function mergeItems(mine, theirs) {
  const byId = new Map();
  for (const it of mine || []) if (it && it.id) byId.set(it.id, normalizeItem(it));
  for (const it of theirs || []) {
    if (!it || !it.id) continue;
    const existing = byId.get(it.id);
    byId.set(it.id, existing ? mergeItem(existing, it) : normalizeItem(it));
  }
  return [...byId.values()];
}

// Tombstones can't be kept forever. Once both devices have certainly seen a
// delete, the row is dead weight — but dropping it too early resurrects it.
export function purgeTombstones(items, days = 180) {
  const cutoff = new Date(Date.now() - days * 86400000).toISOString();
  return (items || []).filter(i => !(i.deleted && (i.deletedAt || '') < cutoff));
}

export function fixedItems(items) {
  return items
    .filter(isFixed)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.createdAt || '').localeCompare(b.createdAt || ''));
}

// One completion model for both one-off and repeating items: a repeating item
// is done on the day you ticked, a one-off has no day of its own and so counts
// as done if ANY day is ticked (which is what lets it be ticked from one day's
// plan and read as finished everywhere else). Unchanged meaning — only the
// shape of what's read changed.
//
// Reads BOTH shapes. Old data reaches readers that pass through no normalize
// boundary — services/widgetSnapshot.js and services/widget.js build from the
// stored array directly — so tolerating a bare `true` here is what allows the
// migration to be lazy instead of a rewrite pass.
export function isDone(item, key = dateKey()) {
  if (!item) return false;
  const completions = item.completions || {};
  if (item.repeat && item.repeat !== 'none') return entryDone(completions[key]);
  return Object.values(completions).some(entryDone);
}

// Flip a day's completion.
//
// `at` is when the flip happened. It defaults to now and exists as a parameter
// for the widget reconcile, which passes the time of the TAP rather than of the
// drain — so a tick made on the home screen at 10:05 outranks another device's
// 10:00 state even though the app only folded it in at noon.
//
// Un-ticking RECORDS `{ done: false }` where the old code deleted the key. That
// is the whole fix: under any merge an absent day loses to a present one, so
// deleting was precisely the move the other device could undo. Only a state
// that was written down can win.
export function toggleDone(item, key = dateKey(), at = new Date().toISOString()) {
  const done = isDone(item, key);
  const completions = normalizeCompletions(item.completions, legacyAtFor(item));
  if (done && !(item.repeat && item.repeat !== 'none')) {
    // A one-off is done if ANY day is ticked, so un-ticking has to clear every
    // one of them — where the old code deleted them all, this records them all
    // as not-done. The tapped day is stamped too, even if it held nothing: it
    // is the day the user acted on, and stamping it is what beats a tick the
    // other device made on that day and hasn't synced yet.
    for (const k of Object.keys(completions)) completions[k] = { done: false, at };
    completions[key] = { done: false, at };
  } else {
    completions[key] = { done: !done, at };
  }
  // Back through normalize so the stored map is always in canonical form —
  // rebuilt entries, keys sorted — whatever order the writes happened in. The
  // same bound as the first pass, so an `at` that isn't a usable ISO string
  // (a caller handing over a raw epoch number, say) falls back to the item's
  // own date rather than silently to 1970.
  return { ...item, completions: normalizeCompletions(completions, legacyAtFor(item)) };
}

// Does a repeating item apply on this date?
export function occursOn(item, d) {
  if (!item.repeat || item.repeat === 'none') return item.date === dateKey(d);
  if (item.repeat === 'daily') return true;
  if (item.repeat === 'weekdays') { const w = d.getDay(); return w >= 1 && w <= 5; }
  if (item.repeat === 'weekly') {
    if (!item.date) return true;
    return fromKey(item.date).getDay() === d.getDay();
  }
  return false;
}

// Everything landing on a given day: dated one-offs + active repeats.
// Fixed dailies are excluded — they render as their own block.
export function itemsOnDate(items, d) {
  const key = dateKey(d);
  return items.filter(it => {
    if (isFixed(it)) return false;
    if (it.repeat && it.repeat !== 'none') {
      if (it.date && fromKey(it.date) > d) return false; // not started yet
      return occursOn(it, d);
    }
    return it.date === key;
  });
}

// How an item's own due date relates to the day being planned. Drives the
// "this is really due on the 20th" marker when planning the 21st.
export function dueStatus(item, planKey) {
  if (!item.date || item.date === planKey) return null;
  return item.date < planKey ? 'overdue' : 'future';
}

// Candidate filtering for the Today tab's picker: a case-insensitive title
// search and an area chip. Pure so it's testable; the caller applies its own
// sort afterwards — search, area filter and sort all compose.
export function filterCandidates(items, { query = '', area = 'all' } = {}) {
  const q = (query || '').trim().toLowerCase();
  return (items || []).filter(i =>
    (area === 'all' || i.area === area) &&
    (!q || (i.title || '').toLowerCase().includes(q)));
}

export function byPriority(a, b) {
  const p = 'ABCDE';
  const d = p.indexOf(a.priority) - p.indexOf(b.priority);
  if (d !== 0) return d;
  return (a.createdAt || '').localeCompare(b.createdAt || '');
}

export function byTime(a, b) {
  if (a.start && b.start) return a.start.localeCompare(b.start);
  if (a.start) return -1;
  if (b.start) return 1;
  return byPriority(a, b);
}

// --- reminder scheduling --------------------------------------------------

// How many future occurrences of a repeating item we keep scheduled at once.
// Android's *repeating* alarms are inexact by design, which would defeat the
// point of this app — so each occurrence is scheduled as its own exact alarm and
// the window is topped up whenever the app is opened.
export const REMIND_HORIZON = 14;

// The next `count` dates on which this item occurs, at or after `from`.
export function occurrencesFrom(item, from = new Date(), count = 1) {
  const out = [];
  if (!item) return out;
  if (!item.repeat || item.repeat === 'none') {
    if (item.date) out.push(fromKey(item.date));
    return out;
  }
  let d = new Date(from);
  d.setHours(0, 0, 0, 0);
  const startsOn = item.date ? fromKey(item.date) : null;
  if (startsOn && startsOn > d) d = new Date(startsOn);
  let guard = 0;
  while (out.length < count && guard < 400) {
    if (occursOn(item, d)) out.push(new Date(d));
    d = addDays(d, 1);
    guard++;
  }
  return out;
}

// Can this item carry a reminder at all? A one-off needs a date; a repeating
// item only needs a time, since its dates come from the repeat rule.
export function canRemind(item) {
  if (!item || !item.start) return false;
  return (item.repeat && item.repeat !== 'none') ? true : !!item.date;
}

// Exactly which alarms an item should have scheduled right now. Pure, so the
// scheduling policy can be tested without touching the OS.
// Skips: times already past, days already ticked off, and items that can't remind.
export function plannedAlarms(item, now = new Date()) {
  if (!item || !item.remind || !canRemind(item)) return [];
  const repeating = !!item.repeat && item.repeat !== 'none';
  if (!repeating && isDone(item)) return [];
  // Generate a few extra days: today's slot may already be past and ticked-off
  // days drop out, so filtering first and trimming after keeps the window full.
  const wanted = repeating ? REMIND_HORIZON : 1;
  return occurrencesFrom(item, now, repeating ? REMIND_HORIZON + 3 : 1)
    .map(d => { const key = dateKey(d); return { key, at: atTime(key, item.start) }; })
    .filter(a => a.at > now && !(repeating && isDone(item, a.key)))
    .slice(0, wanted);
}

// --- daily plan -----------------------------------------------------------

export function plannedFor(items, key) {
  return items.filter(it => it.planned === key && !isDone(it, key));
}

export function planCounts(items, key) {
  // isLive: a tombstoned task must not keep occupying a slot it can't render in.
  const plan = items.filter(it => isLive(it) && it.planned === key);
  return {
    total: plan.length,
    big: plan.filter(i => i.slot === 'big').length,
    medium: plan.filter(i => i.slot === 'medium').length,
    small: plan.filter(i => i.slot === 'small').length
  };
}

// Can this item still be added to the plan under the chosen method?
export function canPlan(items, key, method, slot) {
  const c = planCounts(items, key);
  if (method === 'ivy') return c.total < 6;
  if (!slot) return false;
  return c[slot] < SLOTS[slot];
}

export function planFull(items, key, method) {
  const c = planCounts(items, key);
  if (method === 'ivy') return c.total >= 6;
  return c.big >= SLOTS.big && c.medium >= SLOTS.medium && c.small >= SLOTS.small;
}

// --- which method a plan is in ---------------------------------------------

// A task belongs to the method it was planned under. The explicit `method`
// stamp (written whenever an item is placed on a plan) is authoritative; items
// from before the stamp existed fall back to whichever positional field they
// carry. Slot wins over rank for the same reason as in activeMethod.
export function methodOfItem(item) {
  if (!item) return null;
  if (item.method === 'ivy' || item.method === '135') return item.method;
  if (item.slot) return '135';
  if (item.rank != null) return 'ivy';
  return null;
}

// The method a day's plan is in — derived from the tasks on it, not a setting,
// so two devices can't disagree about it. Any slotted task makes the day 1-3-5;
// otherwise any ranked task makes it Ivy. (A task with both fields is data
// corruption; preferring slot keeps the answer deterministic.) An empty plan
// has no method yet — either is available.
export function activeMethod(items, key) {
  const plan = (items || []).filter(i => isLive(i) && i.planned === key);
  if (plan.some(i => i.slot)) return '135';
  if (plan.some(i => i.rank != null)) return 'ivy';
  const stamped = plan.find(i => i.method === 'ivy' || i.method === '135');
  return stamped ? stamped.method : null;
}

// True when the day already holds tasks under the *other* method. The UI turns
// this into a lock on the segment; the model just answers the question.
export function methodLocked(items, key, method) {
  const active = activeMethod(items, key);
  return active != null && active !== method;
}

// The letter a 1-3-5 task wears (B / M / S). Never an empty string: a task
// that somehow has no slot gets a neutral dot rather than a blank badge.
export function slotLetter(item) {
  return item && item.slot ? item.slot[0].toUpperCase() : '·';
}

// Convert one day's plan to the other method — the pure core of the guided
// switch. The component only collects `choices`; every placement decision
// lives (and is tested) here. Nothing is dropped: a task either stays on the
// plan under the new method or goes back to Lists unplanned.
//
// choices, ivy -> 135: { [id]: 'big' | 'medium' | 'small' | 'lists' } — the
//   slot picked for each task ('lists' sends it back). A task with no entry
//   is unplanned too: better back in Lists than in a slot nobody chose.
// choices, 135 -> ivy: an ordered array of ids to KEEP, ranked 1..n in that
//   order (at most six). Omitted: the whole plan in slot order, trimmed to six.
export function convertPlan(items, key, toMethod, choices = null, deviceId = null) {
  const from = toMethod === 'ivy' ? '135' : 'ivy';
  const plan = sortPlan((items || []).filter(i => isLive(i) && i.planned === key), from);
  if (!plan.length) return { items, kept: 0, unplanned: 0 };

  // Finished tasks convert automatically and NEVER leave the day — the week
  // review counts done work by `planned`, so unplanning one would quietly
  // rewrite history. They take no capacity either: no slot is guessed at
  // (they wear the neutral badge and sort last), and their ranks trail the
  // open tasks'. Only OPEN tasks are placed by `choices`.
  const open = plan.filter(i => !isDone(i, key));
  const done = plan.filter(i => isDone(i, key));

  const patches = new Map();
  if (toMethod === '135') {
    for (const it of open) {
      const slot = choices ? choices[it.id] : null;
      if (slot === 'big' || slot === 'medium' || slot === 'small') {
        patches.set(it.id, { planned: key, slot, rank: null, method: '135' });
      } else {
        patches.set(it.id, { planned: null, slot: null, rank: null });
      }
    }
    for (const it of done) patches.set(it.id, { planned: key, slot: null, rank: null, method: '135' });
  } else {
    const ids = open.map(i => i.id);
    const keep = (Array.isArray(choices) && choices.length ? choices.filter(id => ids.includes(id)) : ids)
      .slice(0, 6);
    keep.forEach((id, i) => patches.set(id, { planned: key, rank: i + 1, slot: null, method: 'ivy' }));
    for (const it of open) {
      if (!patches.has(it.id)) patches.set(it.id, { planned: null, slot: null, rank: null });
    }
    done.forEach((it, i) => patches.set(it.id, { planned: key, rank: keep.length + i + 1, slot: null, method: 'ivy' }));
  }

  const kept = [...patches.values()].filter(p => p.planned === key).length;
  const next = items.map(i => (patches.has(i.id) ? touch({ ...i, ...patches.get(i.id) }, deviceId) : i));
  return { items: next, kept, unplanned: patches.size - kept };
}

// --- carry-over ------------------------------------------------------------

// Items that were planned for an earlier day and never finished. The whole point
// of a daily method is deciding what matters today, so yesterday's leftovers
// shouldn't quietly vanish — nor should they need hunting down again in Lists.
export function unfinishedBefore(items, key = dateKey()) {
  return (items || [])
    .filter(i => isLive(i) && !isFixed(i) && i.planned && i.planned < key && !isDone(i, i.planned))
    .sort((a, b) => (a.planned || '').localeCompare(b.planned || '')
      || (a.rank ?? 99) - (b.rank ?? 99)
      || byPriority(a, b));
}

// Move those leftovers onto `key` — each under its OWN method, not a global
// one. An Ivy leftover comes back ranked; a 1-3-5 leftover returns to the slot
// it held. One day holds one method, so if leftovers from both exist (possible
// across an old method switch), only one side moves: the method the target day
// is already in wins, or — on an empty day — the most recent leftover day's.
// The other side goes back to Lists (unplanned) and is reported as skipped:
// visible and replannable there, never dropped, never silently converted.
// Same-method leftovers are never dropped either — if they somehow exceed the
// nominal caps they overflow visibly rather than vanish.
export function applyCarryOver(items, key = dateKey(), deviceId = null) {
  const pending = unfinishedBefore(items, key);
  if (!pending.length) return { items, moved: 0, skipped: 0 };

  let target = activeMethod(items, key);
  if (!target) {
    const lastDay = pending[pending.length - 1].planned;
    const recent = pending.filter(p => p.planned === lastDay);
    target = recent.some(p => methodOfItem(p) === '135') ? '135' : 'ivy';
  }

  const counts = planCounts(items, key);
  let nextRank = Math.max(0, ...items.filter(i => isLive(i) && i.planned === key).map(i => i.rank ?? 0)) + 1;
  const patches = new Map();
  let skipped = 0;

  for (const it of pending) {
    const m = methodOfItem(it) || target; // an unlabelled leftover joins the day
    if (m !== target) {
      patches.set(it.id, { planned: null, slot: null, rank: null });
      skipped++;
    } else if (target === 'ivy') {
      patches.set(it.id, { planned: key, rank: nextRank++, slot: null, method: 'ivy' });
    } else {
      // The slot it held; one somehow without a slot takes the first with
      // room, or overflows into small — never dropped.
      const slot = it.slot
        || Object.keys(SLOTS).find(s => counts[s] < SLOTS[s])
        || 'small';
      counts[slot]++;
      patches.set(it.id, { planned: key, slot, rank: null, method: '135' });
    }
  }

  const next = items.map(i => (patches.has(i.id) ? touch({ ...i, ...patches.get(i.id) }, deviceId) : i));
  return { items: next, moved: patches.size - skipped, skipped };
}

export function sortPlan(items, method) {
  const list = [...items];
  if (method === 'ivy') {
    return list.sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || byPriority(a, b));
  }
  const order = { big: 0, medium: 1, small: 2 };
  // `?? 9`: a task somehow without a slot sorts last but stays on the list —
  // visible, with a neutral badge from slotLetter, never silently missing.
  return list.sort((a, b) => (order[a.slot] ?? 9) - (order[b.slot] ?? 9) || byPriority(a, b));
}
