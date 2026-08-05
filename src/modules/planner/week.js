// modules/planner/week.js — pure aggregation for the weekly review.
// Read-only over planner.items: nothing here mutates, schedules or scores.
// Kept apart from model.js so the review can be tested (and reasoned about)
// as one function: items + a day → the week that day sits in, summarised.
import { addDays, dateKey, fixedItems, fromKey, isDone, isFixed, liveItems } from './model.js';

// The Monday of the week containing `key` (the calendar grid starts Monday too).
export function weekStartKey(key) {
  const d = fromKey(key);
  const offset = (d.getDay() + 6) % 7; // Mon = 0
  return dateKey(addDays(d, -offset));
}

// One week at a glance. For every day: how many tasks are attributed to it
// (`planned === key`), how many of those are done, and how the fixed dailies
// went. `open` on a past day is exactly the carry-over candidate count the
// Today view offers to move.
//
// Honest limitation, by design: carrying an item over rewrites its `planned`
// day, so a task planned Monday and carried to Wednesday counts under
// Wednesday. The review reads the data the planner keeps; it doesn't invent a
// history the model never stored.
export function weekSummary(rawItems, anchorKey = dateKey()) {
  const items = liveItems(rawItems);
  const fixed = fixedItems(items);
  const startKey = weekStartKey(anchorKey);
  const start = fromKey(startKey);

  const days = Array.from({ length: 7 }, (_, i) => {
    const key = dateKey(addDays(start, i));
    const planned = items.filter(it => !isFixed(it) && it.planned === key);
    const done = planned.filter(it => isDone(it, key)).length;
    return {
      key,
      planned: planned.length,
      done,
      open: planned.length - done,
      fixedDone: fixed.filter(f => isDone(f, key)).length,
      fixedTotal: fixed.length
    };
  });

  const planned = days.reduce((n, d) => n + d.planned, 0);
  const done = days.reduce((n, d) => n + d.done, 0);
  return {
    startKey,
    endKey: days[6].key,
    days,
    totals: {
      planned,
      done,
      open: planned - done,
      rate: planned ? done / planned : null
    }
  };
}
