// modules/taskEvents/alarms.js — which OS alarms task events want, as data.
//
// Pure. Given the definitions and the runs: which notifications SHOULD exist;
// given what this device has already scheduled: what to cancel, what to add,
// and what to simply forget. store.js does the scheduling — the policy lives
// here so it can be tested without a device, the split the planner's
// plannedAlarms() makes for the same reason.
//
// At most two alarms per run:
//   announce — at announcedAt, while the run waits for Start.
//   end      — at plannedEnd, while the run is running on its plan.
//
// The bookkeeping (`taskEvents.alarms`) is DEVICE-LOCAL and never synced: an
// alarm is this device's business, and the other device schedules its own from
// the same synced runs. That is also what moves an alarm when the other device
// acts — start a run on the laptop, and after the next sync the phone's
// announcement is withdrawn and its end alarm set.
import { durationLabel, isLiveRun, scheduleLabel, statusOf, toMs } from './model.js';

const pad = n => String(n).padStart(2, '0');

/** Local 'HH:MM' of an instant — what a notification prints. */
export function clockOf(at) {
  const d = new Date(toMs(at));
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const titleOf = (event, run) => (event && event.title) || (run && run.title) || 'Task event';

// What a notification says. `body` is the collapsed line — and, on the home
// screen's spine, the label of the node — so it carries the title itself;
// `largeBody` is what pulling the notification open reveals (scheduler.js
// forwards it to Android's BigTextStyle), `summaryText` the line under it.
export function announceAlarm(event, run) {
  const title = titleOf(event, run);
  const planned = event ? durationLabel(event.defaultDuration) : null;
  return {
    key: `${run.id}#announce`,
    kind: 'announce',
    runId: run.id,
    at: run.announcedAt,
    title,
    body: `${title} can be started now`,
    largeBody: [
      `${title} can be started now.`,
      planned ? `It runs for ${planned} from the moment you tap Start.` : null,
      'It waits on the home screen until you start it — or skip it under Calendar → Events.'
    ].filter(Boolean).join('\n'),
    summaryText: event ? scheduleLabel(event.schedule) : 'Task event',
    // When the event is set to take over the screen, the announcement is a
    // full-screen alarm (with its wallpaper) rather than a notification.
    fullscreen: !!(event && event.fullscreen),
    image: (event && event.image) || null,
    cls: (event && event.cls) || '1'
  };
}

export function endAlarm(event, run) {
  const title = titleOf(event, run);
  return {
    key: `${run.id}#end`,
    kind: 'end',
    runId: run.id,
    at: run.plannedEnd,
    title,
    body: `${title} — planned end`,
    largeBody: `${title} reached its planned end at ${clockOf(run.plannedEnd)} `
      + `(started ${clockOf(run.startedAt)}) and is recorded as finished then.`,
    summaryText: event ? scheduleLabel(event.schedule) : 'Task event'
  };
}

/** Every alarm that should exist right now — scheduled OR already delivered. */
export function desiredAlarms(events, runs, now = new Date()) {
  const byId = new Map((events || []).filter(Boolean).map(e => [e.id, e]));
  const out = [];
  for (const r of runs || []) {
    if (!isLiveRun(r)) continue;
    const ev = byId.get(r.eventId) || null;
    const status = statusOf(r, now);
    if (status === 'announced') {
      if (ev && !ev.deleted) out.push(announceAlarm(ev, r));
    } else if (status === 'running' && r.plannedEnd) {
      out.push(endAlarm(ev, r));
    }
  }
  return out;
}

/** Everything that, if it changed, means the queued notification is stale. */
export function signature(a) {
  return [a.at, a.title, a.body, a.largeBody, a.summaryText, a.image, a.cls].join('\u0001');
}

/**
 * Reconcile this device's alarm book with what should exist.
 *
 *   stored  { [key]: { id, kind, at, sig } } — what this device scheduled
 *   desired desiredAlarms(...)
 *
 * Returns { cancel: [{ key, id }], schedule: [alarm], keep: { [key]: entry } }.
 * `keep` is the book after cancelling, before the new ones are added.
 *
 * Cancelling is not free: on Android it also takes a DELIVERED notification
 * out of the tray. So an alarm that has already fired is treated by what its
 * message still says:
 *   · a fired announcement whose run still waits is kept as it is (a rename
 *     doesn't pull it back); once the run is started, skipped or deleted it is
 *     cancelled — the notification is answered, and clearing it is the point;
 *   · a fired end alarm is forgotten WITHOUT cancelling: its run auto-ended at
 *     exactly that time, so "planned end reached" stays true, and it stays in
 *     the tray until you dismiss it.
 * A pending alarm whose text or time changed is cancelled and set again; one
 * that's no longer wanted (an early end, an extension, a delete) is cancelled.
 * Nothing is ever scheduled for a time that has already passed.
 */
export function planAlarms(stored, desired, now = new Date()) {
  const n = toMs(now);
  const want = new Map((desired || []).map(a => [a.key, a]));
  const cancel = [];
  const keep = {};
  for (const [key, have] of Object.entries(stored || {})) {
    if (!have || typeof have !== 'object') continue;
    const fired = toMs(have.at) <= n;
    const w = want.get(key);
    if (w) {
      if (fired || have.sig === signature(w)) keep[key] = have;
      else cancel.push({ key, id: have.id });
    } else if (!(fired && have.kind === 'end')) {
      cancel.push({ key, id: have.id });
    }
  }
  const schedule = (desired || []).filter(a => !keep[a.key] && toMs(a.at) > n);
  return { cancel, schedule, keep };
}

/**
 * Check the book against the OS queue (`pending`: scheduler.pending(), or
 * null where it can't be read — then the book is trusted as it is).
 *
 * The book lives in storage, so it outlives the alarms it records: a backup
 * restored onto a reinstalled phone brings the entries back but not the
 * alarms, and switching exact alarms off deletes every scheduled one. An
 * entry for an alarm still to come that the OS no longer holds is dropped,
 * so planAlarms sets it again; one already due is left alone (delivered,
 * not pending — and maybe still in the tray). The reverse — a queued
 * task-event alarm the book doesn't know, say from a restored older book —
 * would fire for a run that has moved on, so it is cancelled.
 *
 * Returns { book, cancel: [{ key, id }] }.
 */
export function checkBook(stored, pending, now = new Date()) {
  if (!Array.isArray(pending)) return { book: stored || {}, cancel: [] };
  const n = toMs(now);
  const queued = new Set(pending.map(p => p && p.id));
  const known = new Set();
  const book = {};
  const cancel = [];
  for (const [key, have] of Object.entries(stored || {})) {
    if (!have || typeof have !== 'object') continue;
    known.add(have.id);
    if (toMs(have.at) <= n || queued.has(have.id)) book[key] = have;
    else cancel.push({ key, id: have.id });   // gone from the OS: cancel is a no-op, and it's set again
  }
  for (const p of pending) {
    if (p && p.extra && p.extra.taskEvent && !known.has(p.id)) cancel.push({ key: null, id: p.id });
  }
  return { book, cancel };
}
