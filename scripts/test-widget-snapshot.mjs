#!/usr/bin/env node
// Unit test for the widget snapshot builder (src/services/widgetSnapshot.js).
//
// Run:  node scripts/test-widget-snapshot.mjs
// (The builder and the planner model are dependency-free ESM, so no bundling
// is needed; the usual esbuild→node harness works too:
//   npx esbuild scripts/test-widget-snapshot.mjs --bundle --platform=node \
//     --outfile=/tmp/t.cjs && node /tmp/t.cjs)
import { buildWidgetSnapshot, WIDGET_MAX_TASKS, widgetDateLabel } from '../src/services/widgetSnapshot.js';
import { newItem, newFixed } from '../src/modules/planner/model.js';

let failures = 0;
function check(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) { console.log(`  ok  ${name}`); return; }
  failures++;
  console.error(`FAIL  ${name}\n      expected ${e}\n      got      ${a}`);
}

const KEY = '2026-03-04'; // a Wednesday
// The pre-timestamp completion shape. Still written by no one, still readable:
// this builder reads planner.items straight out of storage, with no normalize
// step in between, so old data reaches it unmigrated. The suite below covers
// both shapes deliberately — see "Completion shapes".
const doneOn = key => ({ [key]: true });
const doneAt = (key, at) => ({ [key]: { done: true, at } });
const notDoneAt = (key, at) => ({ [key]: { done: false, at } });

// --- Ivy day ---------------------------------------------------------------
{
  const items = [
    // Shuffled input order, gappy ranks: the badge is the POSITION in rank
    // order (what the in-app row shows), never the stored rank itself.
    newItem({ id: 'i-write', title: 'Write the report', planned: KEY, rank: 5, method: 'ivy' }),
    newItem({ id: 'i-call', title: 'Call the bank', planned: KEY, rank: 2, method: 'ivy', completions: doneOn(KEY) }),
    newItem({ id: 'i-mail', title: 'Clear the inbox', planned: KEY, rank: 9, method: 'ivy' }),
    // Noise that must not appear: an unplanned candidate, another day's plan,
    // and a tombstoned item still holding a plan slot. (A fixed daily DOES
    // appear now — it leads the list; see the Dailies case below.)
    newItem({ id: 'i-later', title: 'Someday', priority: 'C' }),
    newItem({ id: 'i-other', title: 'Tomorrow task', planned: '2026-03-05', rank: 1, method: 'ivy' }),
    newItem({ id: 'i-dead', title: 'Deleted', planned: KEY, rank: 1, method: 'ivy', deleted: true, deletedAt: '2026-03-01T00:00:00Z' })
  ];
  const snap = buildWidgetSnapshot(items, { method: 'ivy' }, KEY);
  console.log('Ivy day');
  check('method', snap.method, 'ivy');
  check('date + label', [snap.date, snap.label], [KEY, 'Wed 4 Mar']);
  check('order follows rank', snap.tasks.map(t => t.id), ['i-call', 'i-write', 'i-mail']);
  check('badges are positions, not ranks', snap.tasks.map(t => t.badge), ['1', '2', '3']);
  check('done flags', snap.tasks.map(t => t.done), [true, false, false]);
  check('done/total', [snap.done, snap.total], [1, 3]);
  check('task fields are display-only', Object.keys(snap.tasks[0]).sort(), ['badge', 'done', 'id', 'title']);
  check('snapshot fields', Object.keys(snap).sort(), ['date', 'done', 'label', 'method', 'tasks', 'total', 'v']);
}

// --- dailies: every day, leading the list, with a neutral dot --------------
{
  const items = [
    newFixed({ id: 'd-stretch', title: 'Stretch', order: 0 }),
    newFixed({ id: 'd-meds', title: 'Take meds', order: 1, completions: doneOn(KEY) }),
    newItem({ id: 'd-pick', title: 'Write the report', planned: KEY, rank: 1, method: 'ivy' })
  ];
  const snap = buildWidgetSnapshot(items, { method: 'ivy' }, KEY);
  console.log('Dailies');
  check('dailies lead, then the day’s picks', snap.tasks.map(t => t.id), ['d-stretch', 'd-meds', 'd-pick']);
  check('dailies wear the neutral dot; picks keep their position', snap.tasks.map(t => t.badge), ['·', '·', '1']);
  check('a daily tick counts (fixed dailies repeat, so the day decides)', snap.tasks.map(t => t.done), [false, true, false]);
  check('done/total spans dailies + picks', [snap.done, snap.total], [1, 3]);
  check('method still comes from the picks, not the dailies', snap.method, 'ivy');
}

// --- repeating items: done-ness must be judged against the snapshot's day --
{
  const items = [
    // A weekly task ticked on some OTHER day is NOT done today (for repeats
    // isDone reads completions[key]; only one-offs count any completion).
    newItem({ id: 'r-week', title: 'Weekly review', planned: KEY, rank: 1, method: 'ivy', repeat: 'weekly', date: KEY, completions: doneOn('2026-02-25') }),
    newItem({ id: 'r-daily', title: 'Daily walk', planned: KEY, rank: 2, method: 'ivy', repeat: 'daily', completions: doneOn(KEY) })
  ];
  const snap = buildWidgetSnapshot(items, { method: 'ivy' }, KEY);
  console.log('Repeating items');
  check('other-day tick does not count today', snap.tasks.find(t => t.id === 'r-week').done, false);
  check('same-day tick counts', snap.tasks.find(t => t.id === 'r-daily').done, true);
  check('done count follows the day', [snap.done, snap.total], [1, 2]);
}

// --- 1-3-5 day -------------------------------------------------------------
{
  const items = [
    newItem({ id: 't-small', title: 'Small thing', planned: KEY, slot: 'small', method: '135' }),
    newItem({ id: 't-big', title: 'The big one', planned: KEY, slot: 'big', method: '135' }),
    newItem({ id: 't-med', title: 'Medium thing', planned: KEY, slot: 'medium', method: '135', completions: doneOn(KEY) }),
    // A finished task converted from an Ivy day: method-stamped but slotless.
    // It sorts last and wears the neutral badge — never a blank.
    newItem({ id: 't-conv', title: 'Converted done', planned: KEY, slot: null, method: '135', completions: doneOn(KEY) })
  ];
  const snap = buildWidgetSnapshot(items, { method: 'ivy' }, KEY);
  console.log('1-3-5 day');
  check('method from the tasks, not the setting', snap.method, '135');
  check('order big → medium → small → slotless', snap.tasks.map(t => t.id), ['t-big', 't-med', 't-small', 't-conv']);
  check('badges are slot letters', snap.tasks.map(t => t.badge), ['B', 'M', 'S', '·']);
  check('done/total', [snap.done, snap.total], [2, 4]);
}

// --- empty day -------------------------------------------------------------
{
  const snap = buildWidgetSnapshot([newItem({ id: 'e-1', title: 'Unplanned' })], { method: '135' }, KEY);
  console.log('Empty day');
  check('method is none', snap.method, 'none');
  check('no rows, zero counts', [snap.tasks, snap.done, snap.total], [[], 0, 0]);
  check('label still set', snap.label, 'Wed 4 Mar');
}

// --- cap -------------------------------------------------------------------
{
  const items = Array.from({ length: WIDGET_MAX_TASKS + 2 }, (_, i) =>
    newItem({ id: 'c-' + i, title: 'Task ' + i, planned: KEY, rank: i + 1, method: 'ivy' }));
  const snap = buildWidgetSnapshot(items, {}, KEY);
  console.log('Overfull day');
  check(`rows capped at ${WIDGET_MAX_TASKS}`, snap.tasks.length, WIDGET_MAX_TASKS);
  check('total counts the whole plan', snap.total, WIDGET_MAX_TASKS + 2);
}

// --- legacy items: no rank, no slot, no method stamp -----------------------
{
  const items = [newItem({ id: 'l-1', title: 'Old data', planned: KEY })];
  const snap = buildWidgetSnapshot(items, { method: '135' }, KEY);
  console.log('Legacy day');
  check('setting decides the method', snap.method, '135');
  check('slotless badge is the neutral dot', snap.tasks[0].badge, '·');
}

// --- completion shapes -----------------------------------------------------
//
// The widget path is the one that never passes through a normalize boundary,
// so the builder has to read both shapes correctly — and in particular must
// not fall for the trap that `{ done: false }` is a truthy object. A row the
// user un-ticked showing as done on the home screen would be the old
// resurrection bug wearing a different hat.
{
  const T = '2026-03-04T08:15:00.000Z';
  const items = [
    newItem({ id: 's-legacy', title: 'Legacy tick', planned: KEY, rank: 1, method: 'ivy', repeat: 'daily', completions: doneOn(KEY) }),
    newItem({ id: 's-done', title: 'New-shape tick', planned: KEY, rank: 2, method: 'ivy', repeat: 'daily', completions: doneAt(KEY, T) }),
    newItem({ id: 's-undone', title: 'Explicitly un-ticked', planned: KEY, rank: 3, method: 'ivy', repeat: 'daily', completions: notDoneAt(KEY, T) }),
    newItem({ id: 's-oneoff', title: 'One-off un-ticked', planned: KEY, rank: 4, method: 'ivy', completions: notDoneAt('2026-03-01', T) }),
    newItem({ id: 's-empty', title: 'Never touched', planned: KEY, rank: 5, method: 'ivy', repeat: 'daily', completions: {} })
  ];
  const snap = buildWidgetSnapshot(items, { method: 'ivy' }, KEY);
  console.log('Completion shapes');
  check('both shapes read as done, and neither un-tick does',
    snap.tasks.map(t => t.done), [true, true, false, false, false]);
  check('the count follows', [snap.done, snap.total], [2, 5]);
}

// --- date label ------------------------------------------------------------
{
  console.log('Date label');
  check('start of year', widgetDateLabel('2026-01-01'), 'Thu 1 Jan');
  check('end of year', widgetDateLabel('2026-12-31'), 'Thu 31 Dec');
}

if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nAll widget snapshot checks passed');
