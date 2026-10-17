# ADR-008: Completions carry the time they were set, and merge per day
Date: 2026-08-30   Status: accepted

## Context
A task's completions were a set of days: `completions: { 'YYYY-MM-DD': true }`,
merged between devices with a union (`{ ...loser, ...winner }` in `mergeItem`).
The union was chosen deliberately (ADR-007, and the comment it replaced): ticking
Monday on the phone and Tuesday on the Mac are not competing edits, and plain
row-level last-write-wins would silently throw one of them away.

The union has a hole, and it was documented as an accepted trade rather than a
bug: **it cannot represent un-ticking.** Un-ticking removed the key; the other
device still held it; the union copied it straight back. The task re-checked
itself on the next sync, and no number of taps could clear it — the state "not
done on this day" was unsayable, so it could never win an argument with a state
that was.

That is not a rare edge. It is one of the two things a checkbox does. It also
takes the rest of the planner with it: `plannedAlarms` stops scheduling for a
day it thinks is finished, `unfinishedBefore` and `applyCarryOver` skip the row,
`plannedFor` drops it from the plan, and the week review counts it as work done.

## Decision
A completion is a small record instead of a flag:

```js
completions: { '2026-08-30': { done: true, at: '2026-08-30T09:14:22.104Z' } }
```

- `done: false` is a real, storable state — an explicit un-tick, not an absence.
- `at` is when *this device* set that state.
- **Merge rule:** per day key, the entry with the later `at` wins. Days only one
  side knows about survive untouched, exactly as the union left them. Everything
  else about the row stays last-write-wins as before.
- **Ties** (the same `at` to the millisecond) go to `done: false`. Losing an
  un-tick resurrects a task and it stays resurrected; losing a tick costs one
  tap. It also makes the rule symmetric, so the result never depends on which
  side is called "mine" — the property `merge.js` is built around.

**Migration is normalize-on-read, with no rewrite pass.** `normalizeCompletions`
upgrades a legacy map and is pure, total and idempotent, so it can run on every
read; `mergeItems` and the planner store's hydration are the two doors old data
comes through, and `toggleDone` normalizes the item it is handed for the paths
that bypass both (the dashboard row controls and the widget drain both toggle
items read straight out of storage). Normalized data persists on the next write.
`isDone` reads both shapes, which is what allows the laziness — the widget's
snapshot builder reads the stored array with no boundary in between.

A legacy `true` is dated to **the earlier of the start of the day it marks and
the item's own last write** (`updatedAt`, then `createdAt`, then the epoch). One
rule, used at every normalize site, because a given entry must migrate to the
same instant whichever path reaches it first.

The guess is biased early on purpose: a migrated tick has no real provenance and
should lose to any state a user actually recorded, never beat it. Each half of
the rule covers the other's hole — the day alone is wrong for a tick on a
*future* day (it would migrate to a future timestamp and beat a present-day
un-tick), and `updatedAt` alone is wrong for a row edited since (renaming a task
in August would drag July's tick forward with it, promoting a stale tick past a
genuine un-tick). It also converges: for any tick older than the row's last
edit, the answer is the day key alone, which two devices agree on before they
have ever synced the row.

## Alternatives considered
- **Keep the union; make un-ticking write a separate `uncompleted` set.** Two
  maps to merge, the same tie question, and a third state (in both sets) that
  means nothing. One timestamped map answers it once.
- **Row-level LWW for completions too** (drop the exception). Simple, and loses
  a day's ticking whenever two devices worked the same task — the exact loss the
  union existed to prevent.
- **Date legacy ticks from the day key alone**, or from `updatedAt` alone. Each
  has a hole the other closes; the rule above takes the earlier of the two.
- **A `completionsV: 2` marker per item.** Adds a field to every row to answer a
  question the shape already answers — an entry is either an object or it isn't.

## Consequences
Un-ticking works across devices. `unionMap` stays where it is: `vocab.learned`
and habits' check-ins. Both of those are also un-tickable in the UI, so both
still carry the bug in miniature — a day un-ticked on one device can be restored
by the other. That is now a known limitation rather than a considered trade, and
this ADR is the pattern to copy if it ever bites: it is one map, one timestamp,
and one merge function each.

*Note, 2026-10:* the Habits module has since been removed, collection and all
(see README, *Habits — removed*), so `vocab.learned` is the one map still
unioned.

Two costs, both accepted and both bounded:

- **Old builds misread the new shape.** `{ done: false, at }` is a truthy object
  and a present key, so a device still running the previous version reads an
  un-tick as *done* — and cannot clear it, since its union restores the object
  after every local un-tick. It resolves the moment that device is updated;
  nothing is corrupted meanwhile. Install the APK and deploy the web build
  together, as a single release.
- **A one-off's done-ness is not per-day**, but the merge is. Un-ticking a
  one-off records `done: false` on every day it knows about *and* on the day
  tapped; a tick the other device made on some *third* day, never yet synced,
  still survives and still reads as done. The union resurrected that case too,
  so it is strictly improved rather than solved, and it needs the two devices to
  have ticked the same one-off on two different days without syncing in between.
