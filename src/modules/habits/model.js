// modules/habits/model.js — pure habit logic.
// A habit is a title and a map of days it was done. Records sync, so they
// carry the same metadata the planner's and notes' do: updatedAt for
// last-write-wins, tombstones so a delete isn't resurrected — plus one
// exception: check-ins union on merge, because ticking Monday on the phone and
// Tuesday on the Mac are not competing edits. The planner made the same
// exception for completions and has since replaced it with a timestamp per day
// (see mergeHabit below, and docs/ADR-008).
import { lwwRecord } from '../../services/merge.js';

export function newHabit(partial = {}) {
  const now = new Date().toISOString();
  return {
    id: 'hab_' + Math.random().toString(36).slice(2, 10),
    title: '',
    order: 0,
    days: {},             // { 'YYYY-MM-DD': true } — the whole history
    createdAt: now,
    updatedAt: now,
    updatedBy: null,
    deleted: false,
    deletedAt: null,
    ...partial
  };
}

export function isLive(h) { return !!h && !h.deleted; }
export function liveHabits(list) { return (list || []).filter(isLive); }

export function touch(habit, deviceId = null) {
  return { ...habit, updatedAt: new Date().toISOString(), updatedBy: deviceId || habit.updatedBy || null };
}

export function tombstone(habit, deviceId = null) {
  const now = new Date().toISOString();
  return { ...habit, deleted: true, deletedAt: now, updatedAt: now, updatedBy: deviceId || null };
}

// One habit from two devices: the row follows the later write, the check-ins
// keep both sides. The price of a union is that un-ticking a day can be undone
// by the other device still holding the tick — the planner's completions used
// to make the same trade and no longer do (they timestamp each day and merge
// per day, planner/model.js). Habits keep it for now: one tick a day, ticked
// on the device you're holding, is a far quieter conflict than a task plan
// shared across two.
export function mergeHabit(mine, theirs) {
  if (!mine) return theirs;
  if (!theirs) return mine;
  const winner = lwwRecord(mine, theirs);
  const loser = winner === mine ? theirs : mine;
  return { ...winner, days: { ...(loser.days || {}), ...(winner.days || {}) } };
}

export function sortHabits(list) {
  return [...(list || [])].sort((a, b) =>
    (a.order ?? 0) - (b.order ?? 0) || (a.createdAt || '').localeCompare(b.createdAt || ''));
}

// --- days -------------------------------------------------------------------
const pad = n => String(n).padStart(2, '0');
export const dateKey = (d = new Date()) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

export function isDone(habit, key) {
  return !!(habit && habit.days && habit.days[key]);
}

export function toggleDay(habit, key) {
  const days = { ...(habit.days || {}) };
  if (days[key]) delete days[key]; else days[key] = true;
  return { ...habit, days };
}

/** The Monday-first keys of the week containing `key` — the week grid. */
export function weekKeys(key) {
  const d = fromKey(key);
  const monday = addDays(d, -((d.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => dateKey(addDays(monday, i)));
}

/** Consecutive done days ending at today — today itself forgiven while
 *  unticked, so a streak doesn't read 0 at breakfast. */
export function streak(habit, todayKey) {
  let n = 0;
  let d = fromKey(todayKey);
  for (let i = 0; i < 4000; i++) {
    if (isDone(habit, dateKey(d))) n++;
    else if (i > 0) break;
    d = addDays(d, -1);
  }
  return n;
}

/** A streak worth protecting that today hasn't fed yet. The dashboard's
 *  "about to break" reads this. */
export function atRisk(habit, todayKey) {
  return !isDone(habit, todayKey) && streak(habit, todayKey) >= 2;
}

export function doneCount(habit) {
  return Object.keys(habit?.days || {}).length;
}
