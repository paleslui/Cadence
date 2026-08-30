// merge.js — generic conflict resolution, shared by every synced collection.
//
// Each rule here is order-independent and idempotent: merging A into B gives the
// same result as B into A, and merging twice changes nothing. That's what lets
// sync run at any moment, twice, or after a failure, and still converge.

// Last-write-wins on a whole record, by ISO timestamp.
export function lwwRecord(mine, theirs, stamp = 'updatedAt') {
  if (!mine) return theirs;
  if (!theirs) return mine;
  const a = mine[stamp] || mine.createdAt || '';
  const b = theirs[stamp] || theirs.createdAt || '';
  return b > a ? theirs : mine;
}

// Merge two id-keyed collections. `resolve` decides a single record's fate,
// letting a collection keep field-level rules (see the planner's completions,
// which merge per day inside an otherwise last-write-wins row).
export function mergeById(mine, theirs, resolve = lwwRecord) {
  const byId = new Map();
  for (const it of mine || []) if (it && it.id) byId.set(it.id, it);
  for (const it of theirs || []) {
    if (!it || !it.id) continue;
    const existing = byId.get(it.id);
    byId.set(it.id, existing ? resolve(existing, it) : it);
  }
  return [...byId.values()];
}

// Union of two plain maps: for data that accumulates, like "days on which you
// studied". Two devices adding different keys both survive.
//
// Its one limitation, which is not small: a union cannot express a REMOVAL.
// Deleting a key on one device is simply undone by the other still holding it.
// The planner's completions learned that the hard way — un-ticking a task was
// permanently impossible — and now carry a timestamp per day instead
// (planner/model.js, mergeCompletions). The two maps still unioned here,
// `vocab.learned` and habits' check-ins, are both un-tickable in the UI and so
// carry the same latent bug; it just bites far more rarely, one tick a day on
// the device in your hand. Anything new that a user can un-set wants the
// planner's treatment, not this.
export function unionMap(a, b) {
  return { ...(a || {}), ...(b || {}) };
}

// For records of counters that only go up (times seen, times correct). Taking
// the max per field never loses ground and doesn't depend on merge order.
// Concurrent increments on two devices do lose a little — acceptable for stats,
// and far better than one device's history being discarded wholesale.
export function mergeCounters(a, b) {
  const out = { ...(a || {}) };
  for (const [key, theirs] of Object.entries(b || {})) {
    const mine = out[key];
    if (!mine) { out[key] = theirs; continue; }
    const merged = { ...mine };
    for (const [field, value] of Object.entries(theirs)) {
      if (typeof value === 'number' && typeof mine[field] === 'number') {
        merged[field] = Math.max(mine[field], value);
      } else if (typeof value === 'string' && typeof mine[field] === 'string') {
        merged[field] = value > mine[field] ? value : mine[field];   // latest ISO date
      } else if (mine[field] === undefined) {
        merged[field] = value;
      }
    }
    out[key] = merged;
  }
  return out;
}

// Drop tombstones once both devices have certainly seen the delete. Too early
// and a delete gets resurrected; never, and dead rows accumulate forever.
export function purgeTombstones(items, days = 180) {
  const cutoff = new Date(Date.now() - days * 86400000).toISOString();
  return (items || []).filter(i => !(i.deleted && (i.deletedAt || '') < cutoff));
}
