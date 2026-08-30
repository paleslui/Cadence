#!/usr/bin/env node
// Unit test for the widget pending-op reconcile (src/services/widgetOps.js).
//
// Run:  node scripts/test-widget-ops.mjs
// (Pure dependency-free ESM, like the snapshot builder test; the usual
// esbuild→node harness works too.)
//
// applyWidgetOps is the app-side half of tick-from-widget: the native tap
// receiver queues {id, done, date, ts} ops, and this fold applies them to the
// real planner items through the model's own toggleDone/touch — re-stamped
// with the op's ts so the existing merge arbitrates conflicts. These checks
// pin the drop rules (deleted task, outranked op, replay) and that no
// malformed queue can ever throw. applyOpToSnapshot is the JS statement of
// the native optimistic patch (CadenceWidgetTapReceiver.recordToggle); this
// test exercises only the JS spelling — the Java side has no harness, so
// when either changes, re-check the other by eye.
import { applyOpToSnapshot, applyWidgetOps } from '../src/services/widgetOps.js';
import { isDone, newItem } from '../src/modules/planner/model.js';

let failures = 0;
function check(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) { console.log(`  ok  ${name}`); return; }
  failures++;
  console.error(`FAIL  ${name}\n      expected ${e}\n      got      ${a}`);
}

const KEY = '2026-03-04';
const DEVICE = 'dev_widgettest';
// All fixture items were last touched at T0; op timestamps sit after it.
const T0 = '2026-03-04T08:00:00.000Z';
const ts = minsAfter => Date.parse(T0) + minsAfter * 60000;
const at = partial => ({ ...newItem(partial), createdAt: T0, updatedAt: T0 });
const op = (id, done, tsMins, date = KEY) => ({ id, done, date, ts: ts(tsMins) });

// --- the fixture the spec asks for: normal / deleted / duplicate / outranked
{
  const items = [
    at({ id: 'i-plain', title: 'Write the report', planned: KEY, rank: 1, method: 'ivy' }),
    at({ id: 'i-dead', title: 'Deleted since', planned: KEY, rank: 2, method: 'ivy', deleted: true, deletedAt: T0 }),
    at({ id: 'i-flip', title: 'Tapped twice', planned: KEY, rank: 3, method: 'ivy' }),
    // Changed IN APP at 09:00 — newer than the widget tap below.
    { ...at({ id: 'i-newer', title: 'Edited in app', planned: KEY, rank: 4, method: 'ivy' }),
      updatedAt: '2026-03-04T09:00:00.000Z' },
    at({ id: 'i-alone', title: 'Untouched', planned: KEY, rank: 5, method: 'ivy' })
  ];
  const ops = [
    op('i-plain', true, 10),         // a normal toggle
    op('i-dead', true, 10),          // task deleted since → dropped
    op('i-gone', true, 10),          // task never existed → dropped
    op('i-flip', true, 10),          // two ops, same id: the later untick wins
    op('i-flip', false, 12),
    op('i-newer', true, 30)          // 08:30 tap vs 09:00 in-app edit → dropped
  ];
  const res = applyWidgetOps(items, ops, DEVICE);
  const get = id => res.items.find(i => i.id === id);
  console.log('Reconcile fixture');
  check('normal toggle applies', isDone(get('i-plain'), KEY), true);
  check('applied count: only real changes', res.applied, 1);
  check('deleted task keeps its tombstone, unticked', [get('i-dead').deleted, isDone(get('i-dead'), KEY)], [true, false]);
  check('unknown id adds nothing', res.items.length, items.length);
  check('same-id ops coalesce to the last tap', isDone(get('i-flip'), KEY), false);
  check('coalesced no-op leaves the item untouched', get('i-flip').updatedAt, T0);
  check('op older than an in-app change is dropped', [isDone(get('i-newer'), KEY), get('i-newer').updatedAt], [false, '2026-03-04T09:00:00.000Z']);
  check('untouched item stays byte-identical', get('i-alone'), items[4]);
  check('changed lists exactly the applied items', res.changed.map(i => i.id), ['i-plain']);
}

// --- the applied change reads exactly like an in-app toggle, at the tap's time
{
  const items = [at({ id: 'i-1', title: 'Task', planned: KEY, rank: 1, method: 'ivy' })];
  const res = applyWidgetOps(items, [op('i-1', true, 15)], DEVICE);
  const it = res.items[0];
  console.log('Stamping');
  // The completion carries the tap's own time, so a later sync settles it on
  // its merits rather than on when the app happened to wake up.
  check('completion recorded for the op\'s day, at the TAP time',
    it.completions, { [KEY]: { done: true, at: '2026-03-04T08:15:00.000Z' } });
  check('updatedAt is the TAP time, not drain time', it.updatedAt, '2026-03-04T08:15:00.000Z');
  check('updatedBy is this device', it.updatedBy, DEVICE);
}

// --- unticking, and repeats keyed to the op's day ---------------------------
{
  const items = [
    at({ id: 'r-daily', title: 'Daily walk', planned: KEY, rank: 1, method: 'ivy', repeat: 'daily',
      completions: { [KEY]: true, '2026-03-03': true } }),
    at({ id: 'i-done', title: 'One-off, done', planned: KEY, rank: 2, method: 'ivy', completions: { [KEY]: true } })
  ];
  const res = applyWidgetOps(items, [op('r-daily', false, 5), op('i-done', true, 5)], DEVICE);
  console.log('Repeats and unticks');
  // The un-tick RECORDS not-done for the op's day rather than deleting it (a
  // deleted day loses a merge to a device still holding the tick — see
  // model.js), and leaves the other day alone. The legacy `true` it was stored
  // with is upgraded on the way through, dated to the day it marks.
  // The surviving day is dated to LOCAL midnight — computed, not hardcoded, so
  // this reads the same in every timezone.
  check('untick records not-done for the op\'s day only', res.items[0].completions, {
    '2026-03-03': { done: true, at: new Date(2026, 2, 3).toISOString() },
    '2026-03-04': { done: false, at: '2026-03-04T08:05:00.000Z' }
  });
  check('the un-ticked day reads not done', isDone(res.items[0], KEY), false);
  check('the other day is still done', isDone({ ...res.items[0], repeat: 'daily' }, '2026-03-03'), true);
  check('replayed op (already done) is a no-op', [res.applied, res.items[1].updatedAt], [1, T0]);
}

// --- malformed queues: dropped, never thrown --------------------------------
{
  const items = [at({ id: 'i-1', title: 'Task', planned: KEY, rank: 1, method: 'ivy' })];
  const junk = [
    null, 42, 'op', {}, [],
    { id: 'i-1' },                                   // no done, no ts
    { id: 'i-1', done: 'yes', ts: ts(1) },           // done not boolean
    { id: 'i-1', done: true, ts: 'now' },            // ts not a number
    { id: 'i-1', done: true, ts: NaN },
    { id: '', done: true, ts: ts(1) },
    { id: 7, done: true, ts: ts(1) }
  ];
  console.log('Malformed ops');
  let res = null;
  let threw = false;
  try { res = applyWidgetOps(items, junk, DEVICE); } catch { threw = true; }
  check('junk queue never throws', threw, false);
  check('junk queue applies nothing', [res.applied, res.items === items], [0, true]);
  try { res = applyWidgetOps(items, null, DEVICE); } catch { threw = true; }
  check('null queue never throws', threw, false);
  // A valid op with no date falls back to today (a pre-`date` op) — it must
  // still apply rather than be dropped.
  const dateless = applyWidgetOps(items, [{ id: 'i-1', done: true, ts: Date.now() }], DEVICE);
  check('dateless op still applies (today)', dateless.applied, 1);
}

// --- optimistic snapshot patch ---------------------------------------------
{
  const snap = {
    v: 1, date: KEY, label: 'Wed 4 Mar', method: 'ivy', done: 1, total: 3,
    tasks: [
      { id: 'a', title: 'First', done: true, badge: '1' },
      { id: 'b', title: 'Second', done: false, badge: '2' },
      { id: 'c', title: 'Third', done: false, badge: '3' }
    ]
  };
  console.log('Snapshot optimistic patch');
  const ticked = applyOpToSnapshot(snap, { id: 'b', done: true, ts: ts(1) });
  check('exactly that row flips', ticked.tasks.map(t => t.done), [true, true, false]);
  check('count follows the flip', [ticked.done, ticked.total], [2, 3]);
  const unticked = applyOpToSnapshot(snap, { id: 'a', done: false, ts: ts(1) });
  check('untick drops the count', [unticked.tasks.map(t => t.done), unticked.done], [[false, false, false], 0]);
  check('unknown id changes nothing', applyOpToSnapshot(snap, { id: 'zzz', done: true }), snap);
  check('already-matching state changes nothing', applyOpToSnapshot(snap, { id: 'a', done: true }), snap);
  check('count clamps at total', applyOpToSnapshot({ ...snap, done: 3 }, { id: 'b', done: true }).done, 3);
  check('malformed snapshot passes through', applyOpToSnapshot(null, { id: 'a', done: true }), null);
  check('original snapshot is not mutated', snap.tasks[1].done, false);
}

if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nAll widget op checks passed');
