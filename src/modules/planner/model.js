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
    reminderId: null,
    repeat: 'none',      // none | daily | weekdays | weekly
    planned: null,       // 'YYYY-MM-DD' this item is on the daily plan for
    slot: null,          // '135' slot: big | medium | small
    rank: null,          // Ivy Lee order 1..6
    order: 0,            // manual ordering (fixed dailies)
    completions: {},     // { 'YYYY-MM-DD': true }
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

// Stamp a change. Every mutation goes through this so updatedAt is never missed.
export function touch(item, deviceId = null) {
  return { ...item, updatedAt: new Date().toISOString(), updatedBy: deviceId || item.updatedBy || null };
}

export function tombstone(item, deviceId = null) {
  const now = new Date().toISOString();
  return { ...item, deleted: true, deletedAt: now, updatedAt: now, updatedBy: deviceId || null };
}

// Conflict resolution for one item.
//
// Last-write-wins on the row as a whole, with ONE exception: `completions` are
// merged additively. Ticking Monday on the phone and Tuesday on the Mac are not
// competing edits — plain LWW would silently discard one of them, and ticking
// things off is the most common thing you do, so it's also the most likely
// conflict. Union keeps both.
//
// Known trade-off: because completions only ever accumulate, *un*-ticking a day
// on one device can be undone by the other device still holding the tick. That's
// the rarer action, and re-doing an untick is cheaper than losing a day's work.
export function mergeItem(mine, theirs) {
  if (!mine) return theirs;
  if (!theirs) return mine;
  const a = mine.updatedAt || mine.createdAt || '';
  const b = theirs.updatedAt || theirs.createdAt || '';
  const winner = b > a ? theirs : mine;
  const loser = b > a ? mine : theirs;
  return {
    ...winner,
    completions: { ...(loser.completions || {}), ...(winner.completions || {}) }
  };
}

// Merge two whole collections by item id. Order-independent and idempotent:
// merging twice, or in either direction, gives the same result — which is what
// makes it safe to run on every sync without tracking what changed.
export function mergeItems(mine, theirs) {
  const byId = new Map();
  for (const it of mine || []) if (it && it.id) byId.set(it.id, it);
  for (const it of theirs || []) {
    if (!it || !it.id) continue;
    const existing = byId.get(it.id);
    byId.set(it.id, existing ? mergeItem(existing, it) : it);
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

// One completion model for both one-off and repeating items.
export function isDone(item, key = dateKey()) {
  if (!item) return false;
  if (item.repeat && item.repeat !== 'none') return !!item.completions[key];
  return Object.keys(item.completions || {}).length > 0;
}

export function toggleDone(item, key = dateKey()) {
  const done = isDone(item, key);
  const completions = { ...(item.completions || {}) };
  if (done) {
    if (item.repeat && item.repeat !== 'none') delete completions[key];
    else Object.keys(completions).forEach(k => delete completions[k]);
  } else {
    completions[key] = true;
  }
  return { ...item, completions };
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
  const plan = items.filter(it => it.planned === key);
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

// Move those leftovers onto `key`, respecting the method's capacity — carrying
// ten tasks into a six-task plan would defeat the constraint that makes Ivy Lee
// work. Anything that doesn't fit stays put and is reported, not dropped: it's
// still in Lists, just not on today's plan.
export function applyCarryOver(items, key = dateKey(), method = 'ivy', deviceId = null) {
  const pending = unfinishedBefore(items, key);
  if (!pending.length) return { items, moved: 0, skipped: 0 };

  const counts = planCounts(items, key);
  let nextRank = Math.max(0, ...items.filter(i => i.planned === key).map(i => i.rank ?? 0)) + 1;
  const patches = new Map();

  for (const it of pending) {
    if (method === 'ivy') {
      if (counts.total >= 6) break;
      counts.total++;
      patches.set(it.id, { planned: key, rank: nextRank++, slot: null });
    } else {
      const order = ['big', 'medium', 'small'];
      // Keep the size it was given before, if that slot still has room.
      const slot = (it.slot && counts[it.slot] < SLOTS[it.slot])
        ? it.slot
        : order.find(sName => counts[sName] < SLOTS[sName]);
      if (!slot) break;
      counts[slot]++;
      patches.set(it.id, { planned: key, slot, rank: null });
    }
  }

  const next = items.map(i => (patches.has(i.id) ? touch({ ...i, ...patches.get(i.id) }, deviceId) : i));
  return { items: next, moved: patches.size, skipped: pending.length - patches.size };
}

export function sortPlan(items, method) {
  const list = [...items];
  if (method === 'ivy') {
    return list.sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || byPriority(a, b));
  }
  const order = { big: 0, medium: 1, small: 2 };
  return list.sort((a, b) => (order[a.slot] ?? 9) - (order[b.slot] ?? 9) || byPriority(a, b));
}
