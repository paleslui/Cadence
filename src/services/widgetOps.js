// widgetOps.js — pure logic for the widget's pending toggle ops (stage 2).
//
// A widget tick can't touch the real store: the store is encrypted and the
// passphrase lives only in the running app. So the native tap receiver queues
// plaintext ops — { id, done, date, ts } — and the app folds them in on its
// next run (services/widget.js, drainWidgetOps). This module is the fold:
// pure functions over plain data, tested in scripts/test-widget-ops.mjs
// without a device.
//
// The rules are the planner's own, not new ones. A toggle goes through the
// model's toggleDone/touch — the exact path an in-app tick takes — and is
// then re-stamped with the op's `ts`, both on the item's updatedAt and on the
// completion itself, so each says when the USER acted rather than when the app
// woke. Those timestamps are what let the existing per-item last-write-wins
// merge (and the per-day merge inside it) settle a widget tick against a
// concurrent change from this or another device, with no second conflict rule
// anywhere.
import { dateKey, isDone, toggleDone, touch } from '../modules/planner/model.js';

// Is this a pending op the reconcile can act on? Anything else — junk in the
// queue, a hand-rolled shape, a field of the wrong type — is dropped, never
// thrown on: a malformed op must not be able to break app startup.
function isSaneOp(op) {
  return !!op
    && typeof op.id === 'string' && op.id.length > 0
    && typeof op.done === 'boolean'
    && typeof op.ts === 'number' && Number.isFinite(op.ts);
}

// Fold the widget's pending ops into the real planner items.
//
// Per op: find the live item; toggle it through the model if — and only if —
// the op still applies. An op is dropped when
//   - its item was deleted (or never existed): nothing to tick;
//   - the item changed AFTER the tap (updatedAt newer than op.ts): the same
//     "older write loses" the merge would rule, applied locally;
//   - the item already shows the op's done state: a redelivered op (say, a
//     crash between applying and clearing) must not un-toggle on replay.
// Ops are coalesced by id first (newest ts wins — the native side already
// coalesces, but a malformed queue must not double-toggle), and one bad op
// never blocks the rest.
//
// Known trade-off of the "older write loses" drop: it is a ROW-level rule
// applied to a per-day fact. Completions now merge per day on their own
// timestamps (model.js, mergeCompletions), so a sync would settle this tap
// against, say, a title edit stamped minutes ahead by another device's fast
// clock — and keep both. Dropped here, the tap is gone for good. The guard is
// kept as the local statement of the same "older write loses" the row-level
// merge applies, so the drain can't produce an item the next sync would
// immediately overrule; narrowing it to the day's own entry
// (`completions[key].at`) is the honest follow-up, and a behaviour change
// rather than the shape change this file is being carried along by. The cost
// is a tick lost to cross-device clock skew in a same-minute window; the
// widget row then honestly reverts on the next snapshot write.
//
// Returns { items, applied, changed } — `items` unchanged (same reference)
// when applied is 0; `changed` holds the post-toggle items, so the caller
// can settle side effects the store would (reminders) without re-diffing.
export function applyWidgetOps(items, ops, deviceId = null) {
  let next = items || [];
  let applied = 0;
  const changed = [];

  const byId = new Map();
  for (const op of Array.isArray(ops) ? ops : []) {
    if (!isSaneOp(op)) continue;
    const prev = byId.get(op.id);
    if (!prev || op.ts >= prev.ts) byId.set(op.id, op);
  }

  for (const op of byId.values()) {
    const item = next.find(i => i && i.id === op.id);
    if (!item || item.deleted) continue;

    // The day the tick was aimed at: the snapshot's own date, carried in the
    // op — a tick on a stale snapshot means THAT day's plan. Old ops without
    // the field fall back to today.
    const key = typeof op.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(op.date)
      ? op.date
      : dateKey();

    const stamp = new Date(op.ts).toISOString();
    const seen = item.updatedAt || item.createdAt || '';
    if (!(stamp > seen)) continue;          // a newer change outranks the tap
    if (isDone(item, key) === op.done) continue;  // replayed op — already true

    // The completion is stamped with the TAP's time too, not just the row —
    // so a widget untick at 10:05 beats a synced tick at 10:00 on its own
    // merits, whichever order the two reach a device.
    const flipped = { ...touch(toggleDone(item, key, stamp), deviceId), updatedAt: stamp };
    next = next.map(i => (i && i.id === op.id ? flipped : i));
    changed.push(flipped);
    applied++;
  }

  return { items: next, applied, changed };
}

// The optimistic snapshot patch: flip exactly one row's `done` and nudge the
// header count, clamped to [0, total] because `total` counts the whole plan
// while rows are capped. This is the JS statement of the rule the native tap
// receiver implements (CadenceWidgetTapReceiver.recordToggle) — the app
// itself only ever REBUILDS snapshots from reconciled truth, so this exists
// as the testable, reviewable spelling of the native behaviour. Honest limit:
// nothing mechanical ties the two implementations together — when editing
// either side, keep the other in step by hand.
export function applyOpToSnapshot(snapshot, op) {
  if (!snapshot || !Array.isArray(snapshot.tasks) || !op) return snapshot;
  let delta = 0;
  const tasks = snapshot.tasks.map(t => {
    if (!t || t.id !== op.id || !!t.done === !!op.done) return t;
    delta = op.done ? 1 : -1;
    return { ...t, done: !!op.done };
  });
  if (!delta) return snapshot;
  const total = snapshot.total || 0;
  const done = Math.max(0, Math.min(total, (snapshot.done || 0) + delta));
  return { ...snapshot, tasks, done };
}
