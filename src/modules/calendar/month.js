// modules/calendar/month.js — pure aggregation for the calendar.
//
// Read-only over planner.items: nothing here mutates, schedules or scores. For
// the planner's work the calendar stays a second *reading* of the same records
// — a task with a date already IS a calendar entry, and copying it into a
// collection of the calendar's own would mean two answers to "what's on
// Thursday". What the calendar stores itself (./entries.js) is what was never
// planner work: an appointment, an all-day day, a marker — things that happen
// on a day rather than things to get done. A day shows both, and the runs of
// task events, as one timeline (dayOrder), each still told apart by its shape.
//
// Kept apart from the screen for the same reason week.js is: the month grid,
// the day's agenda and the spine's next-up are each one function of
// (items, a date), testable without React.
import {
  accentFor, addDays, atTime, byTime, dateKey, fixedItems, fromKey, isDone,
  isFixed, itemsOnDate, monthGrid
} from '../planner/model.js';
import { weekStartKey } from '../planner/week.js';
import { isTimed } from './entries.js';

// A day cell carries only what the grid draws, so the component does no
// arithmetic while rendering 42 of them.
//
// One dot per still-open entry, in that entry's own area colour — volume and
// composition in the same mark. Four is the cap a cell can hold at phone size;
// past it the count takes over, because five dots read as "some" just like four.
export const DOT_CAP = 4;

export function dayCell(items, d, monthOfCursor = d.getMonth(), todayKey = dateKey()) {
  const key = dateKey(d);
  const on = itemsOnDate(items, d);
  const open = on.filter(i => !isDone(i, key));
  return {
    key,
    day: d.getDate(),
    outside: d.getMonth() !== monthOfCursor,
    today: key === todayKey,
    past: key < todayKey,
    total: on.length,
    open: open.length,
    done: on.length - open.length,
    // Sorted by time so the dots read left-to-right like the day does.
    dots: [...open].sort(byTime).slice(0, DOT_CAP).map(accentFor),
    more: Math.max(0, open.length - DOT_CAP),
    // Days you have already picked tasks for — the planner's own mark, kept
    // because "I've planned this one" is a different fact from "things fall on it".
    planned: items.some(i => i.planned === key)
  };
}

// Six rows, always — the grid must not change height as you page through months.
export function monthCells(items, year, month, todayKey = dateKey()) {
  return monthGrid(year, month).map(d => dayCell(items, d, month, todayKey));
}

// The marks a day cell draws, three kinds in one budget of DOT_CAP: a SQUARE
// per calendar entry (the calendar's own records), a DOT per still-open task
// in its area's colour, a RING per task-event run — so the three never read as
// one another. Every kind the day holds gets at least one mark; what is left
// of the budget goes in drawing order (squares, dots, rings), and whatever
// doesn't fit is counted in "+n".
//
//   dots      the open tasks' colours, soonest first (dayCell's, at most DOT_CAP)
//   dotTotal  how many open tasks there are in all
//   squares   how many calendar entries
//   rings     how many runs
export function cellMarks({ dots = [], dotTotal = dots.length, squares = 0, rings = 0 }, cap = DOT_CAP) {
  const want = { squares, dots: dotTotal, rings };
  const kinds = ['squares', 'dots', 'rings'].filter(k => want[k] > 0);
  const got = { squares: 0, dots: 0, rings: 0 };
  let left = cap;
  for (const k of kinds) if (left > 0) { got[k] = 1; left--; }
  for (const k of kinds) {
    const more = Math.min(left, want[k] - got[k], k === 'dots' ? dots.length - got[k] : Infinity);
    if (more > 0) { got[k] += more; left -= more; }
  }
  return {
    squares: got.squares,
    dots: dots.slice(0, got.dots),
    rings: got.rings,
    more: (squares - got.squares) + (dotTotal - got.dots) + (rings - got.rings)
  };
}

const minutesOf = hhmm => {
  const [h, m] = String(hhmm || '').split(':').map(Number);
  return h * 60 + m;
};

// One day as one timeline — the week's rows and the agenda read it alike:
//
//   · calendar entries without a clock first — all-day events, then notes —
//     in the order entriesForDay gives them;
//   · a run carried in from an earlier day (it began before this one, or it
//     has waited since then);
//   · everything with a clock by the clock: entries, tasks, runs — at the same
//     minute in that order;
//   · tasks without a time last, as the planner lists them.
//
// Returns [{ type: 'entry'|'task'|'run', value }] — the inputs, in the day's
// order; each list is expected in its own order already (entriesForDay,
// byTime, runsIndex), which ties keep.
export function dayOrder({ entries = [], tasks = [], runs = [] } = {}) {
  const at = d => d.getHours() * 60 + d.getMinutes();
  return [
    ...entries.map(e => ({ type: 'entry', value: e, at: isTimed(e) ? minutesOf(e.time) : -2 })),
    ...tasks.map(t => ({ type: 'task', value: t, at: t.start ? minutesOf(t.start) : 24 * 60 })),
    ...runs.map(r => ({ type: 'run', value: r, at: r.continues || r.carried ? -1 : at(new Date(r.from)) }))
  ]
    .map((x, i) => ({ ...x, i }))
    .sort((a, b) => a.at - b.at || a.i - b.i)
    .map(({ type, value }) => ({ type, value }));
}

// What a month amounts to, for the line under its name.
export function monthLoad(cells) {
  const inside = cells.filter(c => !c.outside);
  return {
    days: inside.filter(c => c.total > 0).length,
    entries: inside.reduce((n, c) => n + c.total, 0),
    open: inside.reduce((n, c) => n + c.open, 0)
  };
}

// One day's agenda. Timed entries first and in clock order (byTime already
// sorts untimed ones last, by priority). Fixed dailies come back separately:
// they land on every day, so listing them inline would say nothing about THIS
// one — but leaving them out entirely would misreport the day's load.
export function dayAgenda(items, key) {
  return {
    key,
    entries: [...itemsOnDate(items, fromKey(key))].sort(byTime),
    fixed: fixedItems(items)
  };
}

// The seven days of the week `anchorKey` sits in, each with its own agenda.
// Monday-first, via the same rule the weekly review uses — there is one answer
// in this app to "which Monday", and it lives in week.js.
export function weekCells(items, anchorKey, todayKey = dateKey()) {
  const start = fromKey(weekStartKey(anchorKey));
  return Array.from({ length: 7 }, (_, i) => {
    const d = addDays(start, i);
    const key = dateKey(d);
    return {
      ...dayCell(items, d, d.getMonth(), todayKey),
      date: d,
      entries: [...itemsOnDate(items, d)].sort(byTime)
    };
  });
}

export function weekRange(anchorKey) {
  const startKey = weekStartKey(anchorKey);
  return { startKey, endKey: dateKey(addDays(fromKey(startKey), 6)) };
}

// Today's appointments, for the dashboard spine — the planner's timeline hook
// verbatim, now that the calendar is the module that owns "when". Same items,
// same times, same labels: only the module the row is attributed to changed.
//
// Fixed dailies are included. They repeat, but a fixed daily WITH a time is an
// appointment like any other — it is the ones without a time that say nothing,
// and those are filtered out here by the same rule as everything else.
export function todayTimeline(items, now = new Date()) {
  const key = dateKey(now);
  return [...itemsOnDate(items, now), ...fixedItems(items)]
    .filter(i => i.start && !isDone(i, key))
    .map(i => ({
      id: i.id,
      at: atTime(key, i.start),
      label: i.title + (isFixed(i) ? ' · daily' : '')
    }));
}

// The next few dated things, whenever they are — what the tile says when today
// is empty. Untimed entries count: "something is on Thursday" is the answer.
//
// One-offs only. A repeating item's `date` is the day it STARTS, not a day it
// happens, so an ongoing weekly would either be read as long past or, worse,
// announced as if it were next — and its real next occurrence is a question for
// the grid, which asks occursOn day by day.
export function nextUp(items, now = new Date(), count = 2) {
  const todayKey = dateKey(now);
  return items
    .filter(i => !isFixed(i) && (!i.repeat || i.repeat === 'none')
      && i.date && i.date >= todayKey && !isDone(i, i.date))
    .sort((a, b) => (a.date || '').localeCompare(b.date || '') || byTime(a, b))
    .slice(0, count);
}
