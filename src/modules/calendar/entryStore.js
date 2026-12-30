// modules/calendar/entryStore.js — persistence and side effects for the
// calendar's own entries.
//
// The model (entries.js) is pure; this is where it meets storage and the OS
// alarm queue. Every write goes through ONE path, `transactEntries`:
//
//   1. read the entries — and fold back in what this device wrote a moment ago
//   2. apply the change asked for, if any (refused changes throw, and write nothing)
//   3. persist what moved, then bring this device's reminder alarms in line
//
// Calls run one at a time. The alarm pass also runs from the skeleton's
// reconcile (start, every return, the clock tick), and two passes interleaving
// could each queue the same reminder — one of them then untracked, firing
// twice.
//
// The queue can't hold sync, though: syncNow reads `calendarEntries.items`,
// merges in the other device and writes it back, and a save landing between
// that read and that write would be overwritten by the copy it read. Step 1
// is for that: the merge is a join (per-unit stamps, tombstones final), so
// folding this device's own recent writes back into whatever storage holds is
// always safe, and it puts a clobbered save back on the very next pass — the
// reconcile runSync makes right after every sync. The same guard as
// taskEvents/store.js, for the same reason.
import { makeId } from '../../services/scheduler.js';
import { fullScreenAlarm } from '../../services/alarmBridge.js';
import { deleteAlarmImage, saveAlarmImage } from '../../services/alarmImages.js';
import { deviceIdSync } from '../../services/device.js';
import { purgeTombstones } from '../../services/merge.js';
import { editEntry, mergeEntries, newEntry, toMs, tombstone } from './entries.js';
import {
  END_CHANNEL, checkEntryBook, desiredEntryFullscreen, desiredEntryNotifications,
  planEntryAlarms, signature
} from './entryAlarms.js';

export const ENTRIES = 'calendarEntries.items';       // synced (services/sync.js)
export const ENTRY_ALARMS = 'calendarEntries.alarms';   // this device's notification book — never synced
export const ENTRY_FS = 'calendarEntries.fsAlarms';     // this device's full-screen-alarm book — never synced

// The module an alarm names in `extra.module` — the home spine attributes it.
const HOST = 'calendar';

let queue = Promise.resolve();
function serial(fn) {
  const p = queue.then(fn, fn);
  queue = p.then(() => {}, () => {});
  return p;
}

export async function loadEntries(ctx) {
  const list = await ctx.storage.get(ENTRIES, []);
  return Array.isArray(list) ? list : [];
}

const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const canon = x => Array.isArray(x)
  ? '[' + x.map(canon).sort().join(',') + ']'
  : x && typeof x === 'object'
    ? '{' + Object.keys(x).sort().map(k => JSON.stringify(k) + ':' + canon(x[k])).join(',') + '}'
    : JSON.stringify(x === undefined ? null : x);

// What this session just wrote, per storage (a test runs two devices in one
// process): only the records a write CHANGED, and only for a minute — the
// window sync's read-merge-write could clobber in. Short on purpose: a backup
// restored a while after the last edit must not be overwritten by memory.
export const RECENT = { ms: 60000 };
const recent = new WeakMap();

function remember(storage, before, after) {
  if (before === after) return;
  const was = new Map((before || []).filter(Boolean).map(r => [r.id, canon(r)]));
  const changed = (after || []).filter(r => r && was.get(r.id) !== canon(r));
  if (!changed.length) return;
  const mem = recent.get(storage) || { until: 0, rows: new Map() };
  for (const r of changed) mem.rows.set(r.id, r);
  mem.until = Date.now() + RECENT.ms;
  recent.set(storage, mem);
}

function recentWrites(storage) {
  const mem = recent.get(storage);
  if (!mem) return null;
  if (Date.now() > mem.until) { recent.delete(storage); return null; }
  return [...mem.rows.values()];
}

function fold(loaded, mine) {
  // a tombstone sync would purge stays purged — putting it back would only
  // have the next sync purge it again
  const keep = purgeTombstones(mine || []);
  if (!keep.length) return loaded;
  const merged = mergeEntries(loaded, keep);
  return canon(merged) === canon(loaded) ? loaded : merged;
}

// Bring this device's OS alarms in line with the entries. Permission is only
// ever ASKED for from a tap (`ask`): a pass on a timer must not throw a system
// dialog at anyone. Without it nothing is queued and nothing recorded, so the
// next pass simply tries again.
async function syncAlarms(ctx, entries, now, ask) {
  // "Has it fired yet?" is a question for the real clock, not for the moment
  // the pass was asked to run as: a pass held up while an alarm went off must
  // not take a delivered notification for a lost one and send it again.
  const real = Math.max(toMs(now), Date.now());
  await syncNotifications(ctx, entries, real, ask);
  await syncFullscreen(ctx, entries, real);
}

// The quiet-notification half: the start reminder for entries that are NOT
// full-screen, plus every end nudge (always a notification, on its own channel).
async function syncNotifications(ctx, entries, real, ask) {
  const stored = (await ctx.storage.get(ENTRY_ALARMS, {})) || {};
  const desired = desiredEntryNotifications(entries, real);
  // idle — nothing queued, nothing wanted: no OS round trip on every tick
  if (!desired.length && !Object.keys(stored).length) return;
  let pending = null;
  try { pending = await ctx.scheduler.pending(); } catch { pending = null; }
  const checked = checkEntryBook(stored, pending, real + 1000);
  const plan = planEntryAlarms(checked.book, desired, real);
  for (const c of [...checked.cancel, ...plan.cancel]) {
    if (c.id == null) continue;
    try { await ctx.scheduler.cancel(c.id); } catch { /* already gone */ }
  }
  const book = { ...plan.keep };
  if (plan.schedule.length) {
    let granted = false;
    try {
      granted = (await ctx.scheduler.permission()) === 'granted'
        || (ask && await ctx.scheduler.requestPermission());
    } catch { granted = false; }
    if (granted) {
      for (const a of plan.schedule) {
        const id = makeId('calendarEntries');
        try {
          await ctx.scheduler.schedule({
            id,
            title: a.title,
            body: a.body,
            at: new Date(toMs(a.at)),
            largeBody: a.largeBody,
            summaryText: a.summaryText,
            // the end nudge rides its own channel (custom sound/vibration)
            ...(a.kind === 'end' ? { channelId: END_CHANNEL } : {}),
            extra: { module: HOST, calendarEntry: a.entryId, kind: a.kind || 'start' }
          });
          book[a.key] = { id, entryId: a.entryId, at: a.at, sig: signature(a) };
        } catch (e) {
          // an alarm that can't be set must not cost the entry itself
          console.error('Cadence: could not schedule a calendar reminder', e);
        }
      }
    }
  }
  if (!sameJson(book, stored)) await ctx.storage.set(ENTRY_ALARMS, book);
}

// The full-screen half: the start takeover for entries whose reminder is set to
// take over the screen. Through the native engine (alarmBridge), carrying the
// entry's own wallpaper and the device's sound/vibrate choice. Book of its own,
// never synced; no OS pending-query to check against — the native alarms aren't
// visible to LocalNotifications — so planEntryAlarms is driven by the book alone.
async function syncFullscreen(ctx, entries, real) {
  const stored = (await ctx.storage.get(ENTRY_FS, {})) || {};
  const desired = desiredEntryFullscreen(entries, real);
  if (!desired.length && !Object.keys(stored).length) return;
  const plan = planEntryAlarms(stored, desired, real);
  for (const c of plan.cancel) {
    if (c.id == null) continue;
    try { await fullScreenAlarm.cancel(c.id); } catch { /* already gone */ }
  }
  const book = { ...plan.keep };
  if (plan.schedule.length) {
    const fs = (await ctx.storage.get('fsalarm.settings', {})) || {};
    for (const a of plan.schedule) {
      const id = makeId('calendarEntries');
      try {
        await fullScreenAlarm.schedule({
          id,
          at: new Date(toMs(a.at)),
          title: a.title,
          body: a.body,
          sound: fs.sound !== false,
          vibrate: fs.vibrate !== false,
          image: a.image || '',
          module: HOST,
          routeId: a.entryId,
          cls: a.cls
        });
        book[a.key] = { id, entryId: a.entryId, at: a.at, sig: signature(a) };
      } catch (e) {
        console.error('Cadence: could not schedule a calendar full-screen alarm', e);
      }
    }
  }
  if (!sameJson(book, stored)) await ctx.storage.set(ENTRY_FS, book);
}

/**
 * The one write path. `change` receives { entries, now } and returns
 * { entries?, result? }, or throws to refuse. Resolves to
 * { ok, changed, result? } or { ok: false, changed, code } — `code` is the
 * refusal's message (an entryProblem code, 'no-entry', …).
 */
export function transactEntries(ctx, change = null, { now = new Date(), ask = false } = {}) {
  return serial(async () => {
    const at = new Date(toMs(now));
    const loaded = await loadEntries(ctx);
    const mine = recentWrites(ctx.storage);
    const entries = mine ? fold(loaded, mine) : loaded;
    let next = entries;
    let result = null;
    let code = null;
    if (change) {
      try {
        const res = change({ entries, now: at }) || {};
        next = res.entries || entries;
        result = res.result ?? null;
      } catch (e) {
        code = (e && e.message) || 'refused';
      }
    }
    if (next !== loaded) await ctx.storage.set(ENTRIES, next);
    remember(ctx.storage, loaded, next);
    await syncAlarms(ctx, next, at, ask);
    const changed = next !== loaded;
    return code ? { ok: false, changed, code } : { ok: true, changed, result };
  });
}

const replace = (list, i, item) => list.map((x, j) => (j === i ? item : x));
const findLive = (entries, id) => entries.findIndex(e => e && e.id === id && !e.deleted);

/**
 * Create an entry (`id` null) or edit one, from the editor's patch — any
 * field, on any day, past ones included. An unchanged edit writes nothing.
 */
export async function saveEntry(ctx, id, patch, image = null, now = new Date()) {
  // The full-screen alarm's wallpaper is a device-local FILE; only its name
  // rides in the (synced) entry. Resolve it before the write so the name lands
  // in the same patch and the alarm pass picks up the right picture. `image`:
  // { changed, data (new JPEG data URL), name (the existing filename), removed }.
  const p = { ...patch };
  const entryId = id || ('cal_' + Math.random().toString(36).slice(2, 10));
  if (image && image.changed) {
    if (image.removed) {
      if (image.name) await deleteAlarmImage(image.name);
      p.image = null;
    } else if (image.data) {
      const name = await saveAlarmImage(entryId, image.data);
      if (image.name && image.name !== name) await deleteAlarmImage(image.name);
      p.image = name || null;
    }
  }
  if (!id) p.id = entryId;   // make the new entry adopt the id the wallpaper was keyed to
  return transactEntries(ctx, ({ entries, now: at }) => {
    if (!id) {
      const e = newEntry(p, at, deviceIdSync());
      return { entries: [...entries, e], result: e };
    }
    const i = findLive(entries, id);
    if (i < 0) throw new Error('no-entry');
    const e = editEntry(entries[i], p, at, deviceIdSync());
    return e === entries[i] ? { result: e } : { entries: replace(entries, i, e), result: e };
  }, { now, ask: true });
}

/** Delete an entry (a tombstone); its reminders — and its wallpaper file — go with it. */
export async function deleteEntry(ctx, id, now = new Date()) {
  let imageName = null;
  try {
    const e = (await loadEntries(ctx)).find(x => x && x.id === id && !x.deleted);
    imageName = e && e.image ? e.image : null;
  } catch { /* no matter — the tombstone is what counts */ }
  const res = await transactEntries(ctx, ({ entries, now: at }) => {
    const i = findLive(entries, id);
    if (i < 0) throw new Error('no-entry');
    return { entries: replace(entries, i, tombstone(entries[i], at, deviceIdSync())), result: true };
  }, { now });
  if (res.ok && imageName) { try { await deleteAlarmImage(imageName); } catch { /* already gone */ } }
  return res;
}

/**
 * The reconcile pass: top the reminder window up and repair the book against
 * the OS queue — never prompting. Resolves true only when it wrote an ENTRY
 * (a recent write folded back in after a sync clobbered it); the alarm book is
 * this device's bookkeeping, which no view shows and nothing syncs.
 */
export async function reconcileEntryAlarms(ctx, now = new Date()) {
  return (await transactEntries(ctx, null, { now })).changed;
}
