// modules/taskEvents/store.js — persistence and side effects for task events.
//
// The model is pure; this is where it meets storage and the OS alarm queue.
// Every write goes through ONE path, `transact`:
//
//   1. read both collections — and fold back in what this device last wrote
//   2. reconcile — write down what the clock already decided (auto-ends at
//      their planned end, the next announcement of whatever just finished)
//   3. apply the change asked for, if any
//   4. reconcile again, so a change that ends a run also announces the next
//   5. persist what moved, then bring this device's alarms in line
//
// Steps 1–5 run one call at a time. Reconcile is also called from the
// skeleton on a timer and on every return to the foreground, so without the
// queue a background reconcile could read the runs, a tap on Start could
// write, and the reconcile would then write back its older copy over the
// start.
//
// The queue can't hold sync, though: syncNow reads these keys, merges in the
// other device and writes them back, and a Start that lands between its read
// and its write would be overwritten by the copy it read. That is what step 1
// is for. Everything here merges as a join (facts only ever accumulate), so
// folding what this device just wrote back into what storage now holds is
// always safe — and it puts a clobbered Start back on the very next pass,
// which runSync makes right after every sync.
import { makeId } from '../../services/scheduler.js';
import { fullScreenAlarm } from '../../services/alarmBridge.js';
import { deleteAlarmImage, saveAlarmImage } from '../../services/alarmImages.js';
import { deviceIdSync } from '../../services/device.js';
import { purgeTombstones } from '../../services/merge.js';
import {
  editRun, endRun, extendRun, mergeEvents, mergeRuns, newEvent, reconcile, skipRun, startRun, statusOf,
  toMs, tombstoneEvent, updateEvent
} from './model.js';
import { checkBook, desiredAlarms, planAlarms, signature } from './alarms.js';

export const ITEMS = 'taskEvents.items';       // definitions — synced
export const RUNS = 'taskEvents.runs';         // runs — synced
export const ALARMS = 'taskEvents.alarms';     // this device's notification book — never synced
export const ALARMS_FS = 'taskEvents.fsAlarms'; // this device's full-screen-alarm book — never synced

// The "ending soon" channel the end nudge rides on (created natively in
// MainActivity with its own sound + vibration).
const END_CHANNEL = 'cadence_ending';

// The module whose name an alarm carries in `extra.module`. Task events live
// inside the Calendar, so their alarms are the calendar's on the home spine.
const HOST = 'calendar';

let queue = Promise.resolve();
function serial(fn) {
  const p = queue.then(fn, fn);
  queue = p.then(() => {}, () => {});
  return p;
}

export async function loadTaskEvents(ctx) {
  const [events, runs] = await Promise.all([
    ctx.storage.get(ITEMS, []),
    ctx.storage.get(RUNS, [])
  ]);
  return {
    events: Array.isArray(events) ? events : [],
    runs: Array.isArray(runs) ? runs : []
  };
}

const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Content, regardless of key or list order — what "nothing changed" means
// for a merge result.
const canon = x => Array.isArray(x)
  ? '[' + x.map(canon).sort().join(',') + ']'
  : x && typeof x === 'object'
    ? '{' + Object.keys(x).sort().map(k => JSON.stringify(k) + ':' + canon(x[k])).join(',') + '}'
    : JSON.stringify(x === undefined ? null : x);

// What this session just wrote, per storage (a test runs several devices in
// one process): only the records a write actually CHANGED, and only for a
// minute. That is the window it guards — sync's read-merge-write takes
// milliseconds — and keeping it short matters both ways: an idle tick has
// nothing to fold (the run history only grows), and a backup restored a while
// after the last edit isn't overwritten by what the session remembers.
export const RECENT = { ms: 60000 };
const recent = new WeakMap();

function changedRecords(before, after) {
  const was = new Map((before || []).filter(Boolean).map(r => [r.id, canon(r)]));
  return (after || []).filter(r => r && was.get(r.id) !== canon(r));
}

function remember(storage, key, before, after) {
  if (before === after) return;
  const changed = changedRecords(before, after);
  if (!changed.length) return;
  const mem = recent.get(storage) || { until: 0, events: new Map(), runs: new Map() };
  for (const r of changed) mem[key].set(r.id, r);
  mem.until = Date.now() + RECENT.ms;
  recent.set(storage, mem);
}

function recentWrites(storage) {
  const mem = recent.get(storage);
  if (!mem) return null;
  if (Date.now() > mem.until) { recent.delete(storage); return null; }
  return { events: [...mem.events.values()], runs: [...mem.runs.values()] };
}

function fold(loaded, mine, merge) {
  // A tombstone sync would purge is left purged: putting it back would only
  // have the next sync purge it again, and so on forever.
  const keep = purgeTombstones(mine || []);
  if (!keep.length) return loaded;
  const merged = merge(loaded, keep);
  return canon(merged) === canon(loaded) ? loaded : merged;
}

// Bring this device's OS alarms in line with the runs. Permission is only
// ever ASKED for from a tap (`ask`): a reconcile on a timer must not throw a
// system dialog at you. Without it nothing is scheduled and nothing recorded,
// so the next pass simply tries again.
async function syncAlarms(ctx, events, runs, now, ask) {
  // "Has it fired yet?" is a question for the real clock, not for the moment
  // this pass was asked to run as: a pass held up while the alarm went off
  // must not take a delivered notification for a lost one and send it again.
  const real = Math.max(toMs(now), Date.now());
  const desired = desiredAlarms(events, runs, now);
  // The announcement takes over the screen only when its event asks to; the
  // end nudge is always a plain notification (on its own channel).
  const fsDesired = desired.filter(a => a.kind === 'announce' && a.fullscreen);
  const notifDesired = desired.filter(a => !(a.kind === 'announce' && a.fullscreen));
  await syncNotifications(ctx, notifDesired, real, ask);
  await syncFullscreen(ctx, fsDesired, real);
}

async function syncNotifications(ctx, desired, real, ask) {
  const stored = (await ctx.storage.get(ALARMS, {})) || {};
  if (!desired.length && !Object.keys(stored).length) return;
  // The book against what the OS actually holds (see checkBook): a restore,
  // a reinstall or switching exact alarms off can empty the queue under it.
  let pending = null;
  try { pending = await ctx.scheduler.pending(); } catch { pending = null; }
  const checked = checkBook(stored, pending, real + 1000);
  const plan = planAlarms(checked.book, desired, real);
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
        const id = makeId('taskEvents');
        try {
          await ctx.scheduler.schedule({
            id,
            title: a.title,
            body: a.body,
            at: new Date(toMs(a.at)),
            largeBody: a.largeBody,
            summaryText: a.summaryText,
            ...(a.kind === 'end' ? { channelId: END_CHANNEL } : {}),
            extra: { module: HOST, taskEvent: a.kind, runId: a.runId }
          });
          book[a.key] = { id, kind: a.kind, at: a.at, sig: signature(a) };
        } catch (e) {
          // An alarm that can't be set must not cost the run itself.
          console.error('Cadence: could not schedule a task event alarm', e);
        }
      }
    }
  }
  if (!sameJson(book, stored)) await ctx.storage.set(ALARMS, book);
}

// Full-screen announcements, through the native engine. A book of its own; no
// OS pending-query to check against (native alarms aren't visible to
// LocalNotifications), so planAlarms is driven by the book alone.
async function syncFullscreen(ctx, desired, real) {
  const stored = (await ctx.storage.get(ALARMS_FS, {})) || {};
  if (!desired.length && !Object.keys(stored).length) return;
  const plan = planAlarms(stored, desired, real);
  for (const c of plan.cancel) {
    if (c.id == null) continue;
    try { await fullScreenAlarm.cancel(c.id); } catch { /* already gone */ }
  }
  const book = { ...plan.keep };
  if (plan.schedule.length) {
    const fs = (await ctx.storage.get('fsalarm.settings', {})) || {};
    for (const a of plan.schedule) {
      const id = makeId('taskEvents');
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
          routeId: a.runId,
          cls: a.cls
        });
        book[a.key] = { id, kind: a.kind, at: a.at, sig: signature(a) };
      } catch (e) {
        console.error('Cadence: could not schedule a task event full-screen alarm', e);
      }
    }
  }
  if (!sameJson(book, stored)) await ctx.storage.set(ALARMS_FS, book);
}

/**
 * The one write path (see the top of the file). `change` receives
 * { events, runs, now } — runs already reconciled — and returns
 * { events?, runs?, result? }, or throws to refuse. A refusal still persists
 * what the clock had decided: pressing End on a run that ran out a minute ago
 * fails, and the auto-end it ran into is written down all the same.
 *
 * Resolves to { ok, changed, result?, code? } — `code` is the refusal's
 * message (an endProblem code, 'not-announced', …).
 */
export function transact(ctx, change = null, { now = new Date(), ask = false } = {}) {
  return serial(async () => {
    const at = new Date(toMs(now));
    const loaded = await loadTaskEvents(ctx);
    const mine = recentWrites(ctx.storage);
    const events = mine ? fold(loaded.events, mine.events, mergeEvents) : loaded.events;
    const runs = mine ? fold(loaded.runs, mine.runs, mergeRuns) : loaded.runs;
    const settled = reconcile(events, runs, at);
    let nextEvents = events;
    let nextRuns = settled.runs;
    let result = null;
    let code = null;
    if (change) {
      try {
        const res = change({ events, runs: settled.runs, now: at }) || {};
        nextEvents = res.events || events;
        nextRuns = res.runs || settled.runs;
        result = res.result ?? null;
      } catch (e) {
        code = (e && e.message) || 'refused';
      }
    }
    const final = nextEvents !== events || nextRuns !== settled.runs
      ? reconcile(nextEvents, nextRuns, at).runs
      : nextRuns;
    if (nextEvents !== loaded.events) await ctx.storage.set(ITEMS, nextEvents);
    if (final !== loaded.runs) await ctx.storage.set(RUNS, final);
    remember(ctx.storage, 'events', loaded.events, nextEvents);
    remember(ctx.storage, 'runs', loaded.runs, final);
    await syncAlarms(ctx, nextEvents, final, at, ask);
    const changed = nextEvents !== loaded.events || final !== loaded.runs;
    return code ? { ok: false, changed, code } : { ok: true, changed, result };
  });
}

const replace = (list, i, item) => list.map((x, j) => (j === i ? item : x));

function findRun(runs, runId) {
  const i = runs.findIndex(r => r && r.id === runId && !r.deleted);
  if (i < 0) throw new Error('no-run');
  return i;
}

/** Write down what the clock decided; true if anything moved. */
export async function reconcileTaskEvents(ctx, now = new Date()) {
  return (await transact(ctx, null, { now })).changed;
}

/** Start an announced run (early is allowed): startedAt = now. */
export function startTaskRun(ctx, runId, now = new Date()) {
  return transact(ctx, ({ events, runs, now: at }) => {
    const i = findRun(runs, runId);
    const ev = events.find(e => e && e.id === runs[i].eventId);
    if (!ev || ev.deleted) throw new Error('no-event');
    const run = startRun(runs[i], at, ev.defaultDuration, deviceIdSync());
    return { runs: replace(runs, i, run), result: run };
  }, { now, ask: true });
}

/**
 * End a running run. On its plan that is "now" ('manual'); once extended it
 * is the time the person gives (`when`, 'extended-manual') — the reason is
 * the run's to decide, not the caller's.
 */
export function endTaskRun(ctx, runId, { when = null, now = new Date() } = {}) {
  return transact(ctx, ({ runs, now: at }) => {
    const i = findRun(runs, runId);
    const run = runs[i];
    const ended = run.extended
      ? endRun(run, when, 'extended-manual', at, deviceIdSync())
      : endRun(run, at, 'manual', at, deviceIdSync());
    return { runs: replace(runs, i, ended), result: ended };
  }, { now });
}

/**
 * Correct a finished run's start and end by hand — a forgotten or mistimed
 * stop, on any past day. Refusals surface as editProblem codes
 * ('not-ended', 'before-start', 'in-future', …); the pure rule lives in
 * editRun/editProblem, this only wires it to storage and the alarm book. No
 * permission is asked (`ask` stays false): correcting history schedules nothing.
 */
export function editTaskRun(ctx, runId, { startedAt = null, endedAt = null } = {}, now = new Date()) {
  return transact(ctx, ({ runs, now: at }) => {
    const i = findRun(runs, runId);
    const run = editRun(runs[i], { startedAt, endedAt }, at, deviceIdSync());
    return { runs: replace(runs, i, run), result: run };
  }, { now });
}

/** Keep a run open past its plan; its auto-end alarm is withdrawn. */
export function extendTaskRun(ctx, runId, now = new Date()) {
  return transact(ctx, ({ runs, now: at }) => {
    const i = findRun(runs, runId);
    const run = extendRun(runs[i], at, deviceIdSync());
    return { runs: replace(runs, i, run), result: run };
  }, { now });
}

/** Dismiss an announcement without running it; the next one is announced. */
export function skipTaskRun(ctx, runId, now = new Date()) {
  return transact(ctx, ({ runs, now: at }) => {
    const i = findRun(runs, runId);
    const run = skipRun(runs[i], at, deviceIdSync());
    return { runs: replace(runs, i, run), result: run };
  }, { now });
}

/**
 * Create a definition (`id` null) or edit one, from the editor's patch
 * (title, schedule, defaultDuration). The first announcement — or, for an
 * edited schedule, the replacement of the waiting one — is the reconcile that
 * every transact ends with; this only writes the definition.
 */
export async function saveTaskEvent(ctx, id, patch, now = new Date()) {
  // The full-screen announcement's wallpaper is a device-local FILE; only its
  // name rides in the (synced) definition. Resolve the editor's payload
  // (imageData / imageRemoved) into a filename before the write. Done outside
  // the transaction because it is async; the transaction stays synchronous.
  const p = { ...patch };
  const eventId = id || ('tev_' + Math.random().toString(36).slice(2, 10));
  if (p.imageData || p.imageRemoved) {
    let prevImage = null;
    if (id) {
      const prev = (await loadTaskEvents(ctx)).events.find(e => e && e.id === id && !e.deleted);
      prevImage = prev && prev.image ? prev.image : null;
    }
    if (p.imageRemoved) {
      if (prevImage) await deleteAlarmImage(prevImage);
      p.image = null;
    } else {
      const name = await saveAlarmImage(eventId, p.imageData);
      if (prevImage && prevImage !== name) await deleteAlarmImage(prevImage);
      p.image = name || null;
    }
    delete p.imageData;
    delete p.imageRemoved;
  }
  if (!id) p.id = eventId;
  return transact(ctx, ({ events, now: at }) => {
    // A one-off being SET must lie ahead on this clock, not on the screen's:
    // one that passed in between would be saved and never announced.
    const s = p && p.schedule;
    if (s && s.kind === 'once' && !(toMs(s.at) > toMs(at))) throw new Error('once-at');
    if (!id) {
      const ev = newEvent({ ...p, updatedBy: deviceIdSync() }, at);
      return { events: [...events, ev], result: ev };
    }
    const i = events.findIndex(e => e && e.id === id && !e.deleted);
    if (i < 0) throw new Error('no-event');
    const ev = updateEvent(events[i], p, at, deviceIdSync());
    return ev === events[i] ? { result: ev } : { events: replace(events, i, ev), result: ev };
  }, { now, ask: true });
}

/**
 * Delete a definition. Refused while one of its runs is running — that run is
 * history in the making, and ending it is a decision with a time attached.
 * Its waiting announcement goes with it (reconcile tombstones it, alarms
 * follow); runs that already happened stay, as history.
 */
export async function deleteTaskEvent(ctx, id, now = new Date()) {
  let imageName = null;
  try {
    const ev = (await loadTaskEvents(ctx)).events.find(e => e && e.id === id && !e.deleted);
    imageName = ev && ev.image ? ev.image : null;
  } catch { /* the tombstone is what counts */ }
  const res = await transact(ctx, ({ events, runs, now: at }) => {
    const i = events.findIndex(e => e && e.id === id && !e.deleted);
    if (i < 0) throw new Error('no-event');
    if (runs.some(r => r && !r.deleted && r.eventId === id && statusOf(r, at) === 'running')) {
      throw new Error('running');
    }
    return { events: replace(events, i, tombstoneEvent(events[i], at, deviceIdSync())), result: true };
  }, { now });
  // Only when the delete actually went through (not refused for a running run).
  if (res.ok && res.changed && imageName) { try { await deleteAlarmImage(imageName); } catch { /* gone */ } }
  return res;
}
