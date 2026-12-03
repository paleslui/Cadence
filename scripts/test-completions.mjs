#!/usr/bin/env node
// Unit test for timestamped completions and their per-day merge
// (src/modules/planner/model.js, and the widget reconcile that rides on it).
//
// Run:  node scripts/test-completions.mjs
// (The planner model is dependency-free ESM, so no bundling is needed; the
// usual esbuild→node harness works too:
//   npx esbuild scripts/test-completions.mjs --bundle --platform=node \
//     --outfile=/tmp/t.cjs && node /tmp/t.cjs)
//
// The bug these pin down: completions used to be `{ 'YYYY-MM-DD': true }`,
// unioned on merge, so un-ticking — which removed the key — was undone by the
// other device still holding it. The task re-checked itself for good. Each day
// now carries the time its state was set and merges on that, so "not done" is
// a state that can win an argument. The checks below are mostly about the ways
// that could still go wrong: order-dependence, a migration that dates a legacy
// tick too generously, and the exact live sequence the user hit.
import {
  LEGACY_COMPLETION_AT, applyCarryOver, dayStartMinutes, isDone, mergeCompletions, mergeItem,
  mergeItems, newItem, normalizeCompletions, normalizeItem, normalizeItems,
  plannedAlarms, todayKey, toggleDone, tombstone, touch
} from '../src/modules/planner/model.js';
import { applyWidgetOps } from '../src/services/widgetOps.js';

let failures = 0;
function check(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) { console.log(`  ok  ${name}`); return; }
  failures++;
  console.error(`FAIL  ${name}\n      expected ${e}\n      got      ${a}`);
}

const DAY = '2026-08-30';
const DAY2 = '2026-08-29';
const T_OLD = '2026-08-30T08:00:00.000Z';
const T_NEW = '2026-08-30T10:00:00.000Z';

// The instant a legacy tick for `key` migrates to: LOCAL midnight of that day,
// the clock a day key is written in. Computed rather than hardcoded so these
// checks mean the same thing in every timezone — and hardcoding UTC midnight
// here is precisely the bug the model used to have.
const dayStart = key => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toISOString();
};
const DAY_START = dayStart(DAY);

// An item as it sat in storage BEFORE this change: bare `true`s. Its row stamp
// sits just after DAY began, as a real ticked row's would — a row last written
// BEFORE the day it is ticked on is not a state the app can produce, and the
// migration rule leans on that (it dates a legacy tick to its day, unless the
// row is older still, which is what a tick on a future day looks like).
const legacy = (completions, partial = {}) => ({
  ...newItem({ id: 'i-1', title: 'A task', ...partial }),
  createdAt: '2026-08-01T09:00:00.000Z',
  updatedAt: '2026-08-30T09:00:00.000Z',
  completions
});

// =============================================================== normalize ===
{
  console.log('normalizeCompletions');
  check('legacy true becomes a done entry dated to its day',
    normalizeCompletions({ [DAY]: true }, '2026-08-31T09:00:00.000Z'),
    { [DAY]: { done: true, at: DAY_START } });

  // The bound wins when it is EARLIER than the day — which is what a tick
  // recorded on a future day looks like.
  check('a future-day tick is dated to the row\'s last write, not the future',
    normalizeCompletions({ '2027-01-01': true }, '2026-08-28T09:00:00.000Z'),
    { '2027-01-01': { done: true, at: '2026-08-28T09:00:00.000Z' } });

  check('already-new entries are left exactly as they are',
    normalizeCompletions({ [DAY]: { done: false, at: T_NEW } }, T_OLD),
    { [DAY]: { done: false, at: T_NEW } });

  check('entries are rebuilt down to done+at, extra fields dropped',
    normalizeCompletions({ [DAY]: { done: true, at: T_NEW, by: 'phone', junk: 1 } }),
    { [DAY]: { done: true, at: T_NEW } });

  check('a new-shape entry with no at falls back like a legacy one',
    normalizeCompletions({ [DAY]: { done: true } }, T_OLD),
    { [DAY]: { done: true, at: DAY_START } });

  check('empty stays empty', normalizeCompletions({}), {});
  check('undefined is safe', normalizeCompletions(undefined), {});
  check('null is safe', normalizeCompletions(null), {});
  check('a non-object is safe', normalizeCompletions('nope'), {});
  check('an array is safe', normalizeCompletions([1, 2]), {});
  check('a falsy legacy value reads as not done',
    normalizeCompletions({ [DAY]: false }, T_OLD), { [DAY]: { done: false, at: DAY_START } });
  check('a garbage value reads as not done',
    normalizeCompletions({ [DAY]: 'yes' }, T_OLD), { [DAY]: { done: false, at: DAY_START } });
  check('a non-date key falls back to the bound',
    normalizeCompletions({ nonsense: true }, T_OLD), { nonsense: { done: true, at: T_OLD } });
  check('no bound at all lands on the epoch',
    normalizeCompletions({ nonsense: true }), { nonsense: { done: true, at: LEGACY_COMPLETION_AT } });

  // Stored maps are JSON off a disk, so a hostile-looking key has to be data.
  // `out[key] = …` for '__proto__' would set the prototype and silently lose
  // the day; the spread-based union this replaced was immune, and so is this.
  const proto = JSON.parse('{"__proto__": true, "2026-08-30": true}');
  check('a __proto__ key stays an ordinary day',
    Object.keys(normalizeCompletions(proto, T_OLD)).sort(), ['2026-08-30', '__proto__']);
  check('and survives a merge',
    Object.keys(mergeCompletions(normalizeCompletions(proto, T_OLD), {})).sort(),
    ['2026-08-30', '__proto__']);
  // The other half of the same trap: a key naming an Object.prototype member
  // reads as a truthy inherited FUNCTION on the side that lacks it, so a merge
  // that looked it up plainly would compare a real entry against that function
  // and keep the garbage.
  const protoish = normalizeCompletions(JSON.parse('{"constructor": true}'), T_OLD);
  check('an absent prototype-named day does not read as an entry',
    mergeCompletions({}, protoish), protoish);
  check('...in either direction', mergeCompletions(protoish, {}), protoish);

  // The day bound is LOCAL midnight — the clock a day key is written in. Built
  // as `${key}T00:00:00.000Z` it would land inside the local day east of UTC,
  // which is exactly where "biased early" would stop being true.
  check('a legacy tick is dated to LOCAL midnight of its day',
    normalizeCompletions({ [DAY]: true }, '2027-01-01T00:00:00.000Z')[DAY].at,
    dayStart(DAY));
  check('...which is at or before that day for any zone',
    normalizeCompletions({ [DAY]: true }, '2027-01-01T00:00:00.000Z')[DAY].at <= `${DAY}T23:59:59.999Z`, true);
  check('a non-string bound lands on the epoch, never on null',
    normalizeCompletions({ nonsense: true }, null), { nonsense: { done: true, at: LEGACY_COMPLETION_AT } });

  check('keys come back sorted, whatever order they went in',
    Object.keys(normalizeCompletions({ '2026-08-30': true, '2026-01-02': true, '2026-08-01': true })),
    ['2026-01-02', '2026-08-01', '2026-08-30']);

  const once = normalizeCompletions({ [DAY]: true, [DAY2]: { done: false, at: T_NEW } }, T_OLD);
  check('idempotent: normalizing twice changes nothing', normalizeCompletions(once, T_OLD), once);

  console.log('normalizeItem');
  const it = legacy({ [DAY2]: true });
  check('an item is dated from its own row stamp',
    normalizeItem(it).completions, { [DAY2]: { done: true, at: dayStart(DAY2) } });
  check('the rest of the item is untouched',
    { ...normalizeItem(it), completions: null }, { ...it, completions: null });
  check('normalizeItem tolerates null', normalizeItem(null), null);
  check('normalizeItems maps the array', normalizeItems([it]).length, 1);
  check('normalizeItems tolerates nothing', normalizeItems(undefined), []);

  // updatedAt missing → createdAt; both missing → epoch.
  check('falls back to createdAt',
    normalizeItem({ id: 'x', createdAt: '2020-01-01T00:00:00.000Z', completions: { nonsense: true } }).completions,
    { nonsense: { done: true, at: '2020-01-01T00:00:00.000Z' } });
  check('falls back to the epoch',
    normalizeItem({ id: 'x', completions: { nonsense: true } }).completions,
    { nonsense: { done: true, at: LEGACY_COMPLETION_AT } });

  // The reason the day is clamped by updatedAt at all: renaming a task must not
  // drag an old tick's timestamp forward with the row.
  const renamedLater = legacy({ [DAY2]: true }, {});
  renamedLater.updatedAt = '2026-12-01T09:00:00.000Z';
  check('a later edit does not promote an old tick',
    normalizeItem(renamedLater).completions[DAY2].at, dayStart(DAY2));

  // For a tick on a FUTURE day the clamp has nothing to offer — the day is
  // ahead of the row's last write, so the row's stamp IS the date. Which is
  // why touch() normalizes BEFORE it advances that stamp: otherwise any path
  // that touches a still-legacy row drags the tick forward with it, and a
  // stale tick that moves forward can overtake a genuine un-tick.
  console.log('touch normalizes before it stamps');
  const FUTURE = '2027-01-01';
  const stale = legacy({ [FUTURE]: true }, { repeat: 'daily', planned: '2026-08-28' });
  const touched = touch(stale, 'dev_a');
  check('a touched legacy row keeps its tick where it was',
    touched.completions[FUTURE].at, stale.updatedAt);
  check('...while the row stamp does advance', touched.updatedAt > stale.updatedAt, true);
  check('tombstone normalizes too', tombstone(stale).completions[FUTURE].at, stale.updatedAt);

  // The path that actually reaches it: the dashboard's carry-over alert hands
  // applyCarryOver the raw stored array, having passed no normalize boundary.
  const carried = applyCarryOver([stale], DAY, 'dev_a');
  check('carry-over moved it', carried.moved, 1);
  check('and did not re-date its tick', carried.items[0].completions[FUTURE].at, stale.updatedAt);
}

// ================================================================== merge ====
{
  console.log('mergeCompletions');
  const tick = at => ({ [DAY]: { done: true, at } });
  const untick = at => ({ [DAY]: { done: false, at } });

  check('the later write wins', mergeCompletions(tick(T_OLD), tick(T_NEW)), tick(T_NEW));

  // THE BUG. A newer un-tick beats an older tick — under the old union this
  // was impossible to express, and the task came back done.
  check('a newer untick beats an older tick', mergeCompletions(untick(T_NEW), tick(T_OLD)), untick(T_NEW));
  check('...and the same the other way round', mergeCompletions(tick(T_OLD), untick(T_NEW)), untick(T_NEW));

  check('a newer tick beats an older untick', mergeCompletions(tick(T_NEW), untick(T_OLD)), tick(T_NEW));
  check('...and the same the other way round', mergeCompletions(untick(T_OLD), tick(T_NEW)), tick(T_NEW));

  check('an exact tie goes to not-done', mergeCompletions(tick(T_NEW), untick(T_NEW)), untick(T_NEW));
  check('...in either order', mergeCompletions(untick(T_NEW), tick(T_NEW)), untick(T_NEW));

  check('disjoint days both survive, as the union did',
    mergeCompletions({ [DAY]: { done: true, at: T_OLD } }, { [DAY2]: { done: true, at: T_OLD } }),
    { [DAY2]: { done: true, at: T_OLD }, [DAY]: { done: true, at: T_OLD } });

  check('a day only one side knows is kept untouched',
    mergeCompletions({ [DAY]: { done: false, at: T_NEW } }, {}),
    { [DAY]: { done: false, at: T_NEW } });

  check('merging with nothing is safe', mergeCompletions(null, undefined), {});

  // Order-independence and idempotence, over a mixed legacy/new pair.
  const A = { [DAY]: { done: false, at: T_NEW }, [DAY2]: true, '2026-08-01': { done: true, at: T_OLD } };
  const B = { [DAY]: true, '2026-07-04': { done: true, at: T_OLD } };
  const ab = mergeCompletions(A, B);
  const ba = mergeCompletions(B, A);
  check('order-independent, down to the JSON', ab, ba);
  check('idempotent: merging the result back in changes nothing', mergeCompletions(ab, B), ab);
  check('idempotent with itself', mergeCompletions(ab, ab), ab);
  check('three-way convergence, either association',
    mergeCompletions(mergeCompletions(A, B), { [DAY]: { done: true, at: T_OLD } }),
    mergeCompletions(A, mergeCompletions(B, { [DAY]: { done: true, at: T_OLD } })));
}

// ============================================================ isDone/toggle ==
{
  console.log('isDone reads both shapes');
  const rep = p => newItem({ repeat: 'daily', ...p });
  const one = p => newItem({ ...p });

  check('repeating, legacy true', isDone(rep({ completions: { [DAY]: true } }), DAY), true);
  check('repeating, new done', isDone(rep({ completions: { [DAY]: { done: true, at: T_NEW } } }), DAY), true);
  check('repeating, new NOT done', isDone(rep({ completions: { [DAY]: { done: false, at: T_NEW } } }), DAY), false);
  check('repeating, another day only', isDone(rep({ completions: { [DAY2]: { done: true, at: T_NEW } } }), DAY), false);
  check('repeating, nothing at all', isDone(rep({}), DAY), false);
  check('repeating with no completions field at all', isDone({ id: 'x', repeat: 'daily' }, DAY), false);

  // A one-off has no day of its own: ANY ticked day means done. Same meaning
  // as before the change, read out of the new shape.
  check('one-off, legacy true on another day', isDone(one({ completions: { [DAY2]: true } }), DAY), true);
  check('one-off, new done on another day', isDone(one({ completions: { [DAY2]: { done: true, at: T_NEW } } }), DAY), true);
  check('one-off, every day explicitly not done', isDone(one({ completions: { [DAY2]: { done: false, at: T_NEW } } }), DAY), false);
  check('one-off, mixed — any done wins',
    isDone(one({ completions: { [DAY2]: { done: false, at: T_NEW }, [DAY]: { done: true, at: T_NEW } } }), DAY), true);
  check('no item', isDone(null, DAY), false);

  console.log('toggleDone round-trips');
  const flip = (item, key, at) => toggleDone(item, key, at);

  // Repeating: only the toggled day moves.
  let r = rep({ completions: {} });
  r = flip(r, DAY, T_OLD);
  check('repeating tick', r.completions, { [DAY]: { done: true, at: T_OLD } });
  check('repeating tick reads done', isDone(r, DAY), true);
  r = flip(r, DAY, T_NEW);
  check('repeating untick RECORDS not-done rather than deleting',
    r.completions, { [DAY]: { done: false, at: T_NEW } });
  check('repeating untick reads not done', isDone(r, DAY), false);
  r = flip(r, DAY, '2026-08-30T11:00:00.000Z');
  check('and back again', isDone(r, DAY), true);

  let r2 = rep({ completions: { [DAY2]: { done: true, at: T_OLD } } });
  r2 = flip(r2, DAY, T_NEW);
  check('a repeating tick leaves other days alone',
    r2.completions, { [DAY2]: { done: true, at: T_OLD }, [DAY]: { done: true, at: T_NEW } });

  // One-off: un-ticking has to clear every day, since any one of them means done.
  let o = one({ completions: { [DAY2]: { done: true, at: T_OLD }, '2026-08-01': { done: true, at: T_OLD } } });
  check('one-off starts done', isDone(o, DAY), true);
  o = flip(o, DAY, T_NEW);
  check('one-off untick clears every day it knows, and stamps the day tapped',
    o.completions, {
      '2026-08-01': { done: false, at: T_NEW },
      [DAY2]: { done: false, at: T_NEW },
      [DAY]: { done: false, at: T_NEW }
    });
  check('one-off untick reads not done', isDone(o, DAY), false);
  o = flip(o, DAY, '2026-08-30T11:00:00.000Z');
  check('one-off ticks again on the day tapped', isDone(o, DAY), true);

  // Legacy input is upgraded on the way through, with the days it did not touch
  // dated by the same rule the read boundaries use.
  const upgraded = flip(legacy({ [DAY2]: true, '2026-08-01': true }, { repeat: 'daily' }), DAY, T_NEW);
  check('toggling a legacy item upgrades the whole map', upgraded.completions, {
    '2026-08-01': { done: true, at: dayStart('2026-08-01') },
    [DAY2]: { done: true, at: dayStart(DAY2) },
    [DAY]: { done: true, at: T_NEW }
  });
  check('untouched days are dated exactly as normalizeItem would date them',
    upgraded.completions[DAY2].at, normalizeItem(legacy({ [DAY2]: true })).completions[DAY2].at);

  check('toggleDone does not mutate its input',
    legacy({ [DAY2]: true }).completions, { [DAY2]: true });
  // Sorted even when the day tapped sorts BEFORE everything already there —
  // appending would leave it first-written, not first-sorted, so this is what
  // actually pins the closing re-normalize.
  check('stored maps come back key-sorted, even toggling an earlier day',
    Object.keys(toggleDone(rep({ completions: { '2026-09-05': { done: true, at: T_OLD } } }), '2026-01-02', T_NEW).completions),
    ['2026-01-02', '2026-09-05']);
  check('...and the usual way round', Object.keys(upgraded.completions),
    ['2026-08-01', DAY2, DAY]);
}

// ========================================= the user's bug, end to end ========
//
// A task done on both devices (both holding the pre-change `true`), then
// un-ticked on one. Before this change the union put the tick straight back and
// the task was done forever. Asserted for a repeating task and a one-off, in
// both merge directions, and then merged a second time to prove it stays gone.
for (const repeat of ['daily', 'none']) {
  console.log(`Resurrection — repeat: ${repeat}`);
  const shared = { repeat, title: 'The stuck task', planned: DAY, rank: 1, method: 'ivy' };

  // Both devices hold the same legacy row, ticked on DAY.
  const deviceB = legacy({ [DAY]: true }, shared);
  // Device A un-ticks it now. That goes through the store's own path: toggle,
  // then touch — exactly what usePlanner.toggle does.
  const deviceA = { ...touch(toggleDone(legacy({ [DAY]: true }, shared), DAY, T_NEW), 'dev_a'), updatedAt: T_NEW };

  check('A shows it not done', isDone(deviceA, DAY), false);
  check('B still shows it done (it has not synced yet)', isDone(deviceB, DAY), true);

  const aThenB = mergeItem(deviceA, deviceB);
  const bThenA = mergeItem(deviceB, deviceA);
  check('merged A←B: still not done', isDone(aThenB, DAY), false);
  check('merged B←A: still not done', isDone(bThenA, DAY), false);
  check('both directions agree exactly', aThenB, bThenA);

  // Sync runs again — and again. Nothing brings it back.
  check('a second merge does not resurrect it', isDone(mergeItem(aThenB, deviceB), DAY), false);
  check('a third, against the merged copy', isDone(mergeItem(mergeItem(aThenB, deviceB), aThenB), DAY), false);
  check('the merge has settled (idempotent)', mergeItem(aThenB, deviceB), aThenB);

  // And the whole-collection path the sync registry actually calls.
  const merged = mergeItems([deviceA], [deviceB]);
  const byId = list => [...list].sort((x, y) => x.id.localeCompare(y.id));
  check('mergeItems: not done', isDone(merged[0], DAY), false);
  check('mergeItems is order-independent', byId(mergeItems([deviceB], [deviceA])), byId(merged));
  check('mergeItems is idempotent', mergeItems(merged, [deviceB]), merged);

  // The legacy tick must lose because it is dated to its own day, not to now.
  check('the migrated tick is dated to the day it marks',
    normalizeItem(deviceB).completions[DAY].at, DAY_START);

  // Ticking a different day on B must still survive the un-tick on A — this is
  // what the union was protecting, and it is not given up. Repeating items
  // only: for a one-off, tapping any day of an already-done task is an untick,
  // so there is no "different day" to tick.
  if (repeat !== 'none') {
    const bOtherDay = { ...touch(toggleDone(legacy({ [DAY]: true }, shared), DAY2, T_OLD), 'dev_b'), updatedAt: T_OLD };
    const both = mergeItem(deviceA, bOtherDay);
    check('the other device\'s different-day tick survives', both.completions[DAY2].done, true);
    check('while the un-ticked day stays un-ticked', both.completions[DAY].done, false);
  }
}

// =================================================== mergeItems, generally ===
{
  console.log('mergeItems');
  const a = legacy({ [DAY]: true }, { id: 'only-a' });
  const b = legacy({ [DAY]: true }, { id: 'only-b' });
  const merged = mergeItems([a], [b]);
  check('ids present on one side only both survive', merged.map(i => i.id).sort(), ['only-a', 'only-b']);
  check('a one-sided item is normalized too, not passed through raw',
    merged.find(i => i.id === 'only-b').completions, { [DAY]: { done: true, at: DAY_START } });
  check('empty sides are safe', mergeItems(null, undefined), []);
  check('junk rows without ids are skipped', mergeItems([null, {}, a], [undefined]).length, 1);

  // Row-level last-write-wins is unchanged: the newer row's fields win outright.
  const older = { ...legacy({}, { id: 'r', title: 'Old title' }), updatedAt: T_OLD };
  const newer = { ...legacy({}, { id: 'r', title: 'New title' }), updatedAt: T_NEW };
  check('the later row still wins the non-completion fields',
    mergeItem(older, newer).title, 'New title');
  check('...in either direction', mergeItem(newer, older).title, 'New title');
  check('a missing side is returned normalized', mergeItem(null, b).completions[DAY].done, true);
  check('a missing side, other way', mergeItem(a, null).completions[DAY].done, true);
  check('two missing sides', mergeItem(null, null), null);

  // The case the whole field-level exception exists FOR: the row race and the
  // day race point OPPOSITE ways. B renamed the task at 11:00 — later than A's
  // 10:00 un-tick, so B wins the row outright — but B is still holding the tick
  // A un-ticked. Without a per-day merge the rename would drag the tick back in
  // with it, and the task would be done again for good.
  const unticked = { ...touch(toggleDone(legacy({ [DAY]: true }, { repeat: 'daily' }), DAY, T_NEW), 'dev_a'), updatedAt: T_NEW };
  const renamed = { ...legacy({ [DAY]: true }, { repeat: 'daily', title: 'Task renamed' }), updatedAt: '2026-08-30T11:00:00.000Z' };
  check('the row LOSER\'s later untick still wins its day', isDone(mergeItem(unticked, renamed), DAY), false);
  check('...while the row winner still takes the title', mergeItem(unticked, renamed).title, 'Task renamed');
  check('...same in the other argument order', isDone(mergeItem(renamed, unticked), DAY), false);
  check('...title too', mergeItem(renamed, unticked).title, 'Task renamed');
  check('...and it stays settled', mergeItem(mergeItem(unticked, renamed), renamed), mergeItem(unticked, renamed));

  // An equal-millisecond row race (a widget drain and an in-app touch can land
  // on the same stamp). The row keeps its existing left-argument bias; the DAY
  // is settled by the completion rule regardless, which is the point.
  const sameMsA = { ...legacy({ [DAY]: { done: false, at: T_NEW } }, { repeat: 'daily', title: 'A' }), updatedAt: T_NEW };
  const sameMsB = { ...legacy({ [DAY]: { done: true, at: T_OLD } }, { repeat: 'daily', title: 'B' }), updatedAt: T_NEW };
  check('an equal-updatedAt row race still settles the day on its own stamp',
    [isDone(mergeItem(sameMsA, sameMsB), DAY), isDone(mergeItem(sameMsB, sameMsA), DAY)], [false, false]);
}

// ================================================================= widget ====
{
  console.log('Widget');
  const KEY = DAY;
  const tapAt = Date.parse(T_NEW);
  const item = { ...legacy({ [KEY]: true }, { id: 'w-1', planned: KEY, rank: 1, method: 'ivy', repeat: 'daily' }) };

  // A widget UN-tick, folded in by the drain.
  const res = applyWidgetOps([item], [{ id: 'w-1', done: false, date: KEY, ts: tapAt }], 'dev_widget');
  check('the untick applied', res.applied, 1);
  check('the item reads not done', isDone(res.items[0], KEY), false);
  check('the completion carries the TAP time, not the drain time',
    res.items[0].completions[KEY], { done: false, at: T_NEW });
  check('and so does the row', res.items[0].updatedAt, T_NEW);

  // It must then survive a sync against the other device's legacy tick.
  const other = legacy({ [KEY]: true }, { id: 'w-1', planned: KEY, rank: 1, method: 'ivy', repeat: 'daily' });
  check('it survives a merge against a legacy tick', isDone(mergeItem(res.items[0], other), KEY), false);
  check('...in either direction', isDone(mergeItem(other, res.items[0]), KEY), false);
  check('...and a second merge', isDone(mergeItem(mergeItem(res.items[0], other), other), KEY), false);

  // A widget TICK at 10:05 must beat a synced un-tick from 10:00.
  const late = applyWidgetOps(
    [{ ...legacy({}, { id: 'w-2', repeat: 'daily' }), updatedAt: T_OLD }],
    [{ id: 'w-2', done: true, date: KEY, ts: Date.parse('2026-08-30T10:05:00.000Z') }], 'dev_widget');
  const synced = { ...legacy({ [KEY]: { done: false, at: '2026-08-30T10:00:00.000Z' } },
    { id: 'w-2', repeat: 'daily' }), updatedAt: '2026-08-30T10:00:00.000Z' };
  check('a 10:05 widget tick beats a 10:00 untick', isDone(mergeItem(late.items[0], synced), KEY), true);
}

// ================================================================= backup ====
{
  console.log('Backup round-trip');
  // services/backup.js is exactly JSON.stringify of what storage holds, and a
  // restore writes it straight back (it pulls in Capacitor, so it can't be
  // imported here — this asserts the property the file depends on). Pinned to a
  // literal rather than to itself: a self-comparison would hold for any shape.
  const stored = [normalizeItem(legacy({ [DAY]: true }, { repeat: 'daily' }))];
  const roundTripped = JSON.parse(JSON.stringify(stored));
  check('the new shape survives export/import unchanged',
    roundTripped[0].completions, { [DAY]: { done: true, at: DAY_START } });
  check('nothing else about the item moves either', roundTripped, stored);
  check('and still reads correctly afterwards', isDone(roundTripped[0], DAY), true);

  // An OLD backup — bare `true`s — restores and is upgraded on the next read.
  const oldBackup = JSON.parse(JSON.stringify([legacy({ [DAY]: true }, { repeat: 'daily' })]));
  check('an old backup still reads as done before any migration', isDone(oldBackup[0], DAY), true);
  check('and normalizes on read', normalizeItems(oldBackup)[0].completions,
    { [DAY]: { done: true, at: DAY_START } });
  // Restoring an old backup must not undo an un-tick made since.
  const untickedSince = { ...touch(toggleDone(oldBackup[0], DAY, T_NEW), 'dev_a'), updatedAt: T_NEW };
  check('an old backup merged in does not resurrect a later untick',
    isDone(mergeItem(untickedSince, oldBackup[0]), DAY), false);
}

// ================================================================= alarms ====
{
  console.log('Reminders still read doneness');
  const now = new Date('2026-08-30T06:00:00');
  const base = { repeat: 'daily', remind: true, start: '09:00', title: 'Walk' };

  const open = plannedAlarms(newItem({ ...base, completions: {} }), now);
  check('an open repeating day is scheduled', open.length > 0, true);
  check('the first alarm is today', open[0].key, DAY);

  const ticked = plannedAlarms(newItem({ ...base, completions: { [DAY]: { done: true, at: T_OLD } } }), now);
  check('a ticked day is skipped', ticked[0].key !== DAY, true);

  const untickedAgain = plannedAlarms(newItem({ ...base, completions: { [DAY]: { done: false, at: T_NEW } } }), now);
  check('an explicitly un-ticked day is scheduled again', untickedAgain[0].key, DAY);

  const legacyTicked = plannedAlarms(newItem({ ...base, completions: { [DAY]: true } }), now);
  check('a legacy tick is still skipped', legacyTicked[0].key !== DAY, true);

  // One-offs: done is done, whatever day it was ticked on.
  const oneOff = { repeat: 'none', remind: true, start: '09:00', date: DAY, title: 'File it' };
  check('an open one-off is scheduled',
    plannedAlarms(newItem({ ...oneOff, completions: {} }), now).length, 1);
  check('a done one-off is not',
    plannedAlarms(newItem({ ...oneOff, completions: { [DAY]: { done: true, at: T_OLD } } }), now).length, 0);
  check('an un-ticked one-off is scheduled again',
    plannedAlarms(newItem({ ...oneOff, completions: { [DAY]: { done: false, at: T_NEW } } }), now).length, 1);
}

// --- the checklist's logical "today" (the day-start setting) ---------------
// Local-time literals (no Z), so each means the same wall time in every zone.
{
  const earlyAM = new Date('2026-08-30T01:30:00');    // 01:30 local
  const justAfter = new Date('2026-08-30T03:30:00');  // 03:30 local
  const afternoon = new Date('2026-08-30T15:00:00');  // 15:00 local

  check('midnight default: no shift', todayKey({}, earlyAM), '2026-08-30');
  check('dayStart 03:00 — 01:30 still counts as the day before', todayKey({ dayStart: '03:00' }, earlyAM), '2026-08-29');
  check('dayStart 03:00 — 03:30 is the new day', todayKey({ dayStart: '03:00' }, justAfter), '2026-08-30');
  check('dayStart 03:00 — the afternoon is unaffected', todayKey({ dayStart: '03:00' }, afternoon), '2026-08-30');
  check('null/empty means midnight', [todayKey({ dayStart: null }, earlyAM), todayKey({ dayStart: '' }, earlyAM)], ['2026-08-30', '2026-08-30']);
  check('minutes form accepted (210 = 03:30, so 03:00 is still yesterday)', todayKey({ dayStart: 210 }, new Date('2026-08-30T03:00:00')), '2026-08-29');
  check('dayStartMinutes parses both shapes', [dayStartMinutes({ dayStart: '03:00' }), dayStartMinutes({ dayStart: 180 }), dayStartMinutes({})], [180, 180, 0]);
  check('dayStartMinutes rejects/clamps junk', [dayStartMinutes({ dayStart: '99:99' }), dayStartMinutes({ dayStart: -5 }), dayStartMinutes({ dayStart: 5000 })], [0, 0, 1439]);
}

if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nAll completion checks passed');
