// modules/taskEvents/hooks.js — what task events contribute to the skeleton:
// the dashboard's one-decision prompts, a line on the tile, and the reconcile
// the skeleton runs whenever the app wakes. Task events live inside the
// Calendar module, which hands these to the skeleton as its own — the
// skeleton never learns that task events exist.
//
// The read hooks (alerts, summary) never write. They read through a PREVIEW
// of reconcile — the state the clock has already decided, computed but not
// stored — so a run whose planned end passed a minute ago doesn't show as
// running just because nothing has written it down yet. A preview can name a
// run storage doesn't hold yet (the follow-up of something that just ended);
// its id is derived from what it announces, so the write that Start makes
// creates that very record before starting it.
import { dateKey } from '../planner/model.js';
import { dueAnnouncements, reconcile, statusOf, toMs } from './model.js';
import { loadTaskEvents, reconcileTaskEvents, startTaskRun } from './store.js';
import { titleFor, whenLabel } from './labels.js';

// Only runs of a definition that is still there: an announcement whose
// definition is gone altogether (a restore, a purge) can't be started — it has
// no duration — and the reconcile doesn't remove what it can't account for
// (an empty read must never wipe every announcement), so it is simply not shown.
async function preview(ctx, now) {
  const { events, runs } = await loadTaskEvents(ctx);
  const live = new Set(events.filter(e => e && !e.deleted).map(e => e.id));
  const view = reconcile(events, runs, now).runs;
  return { events, runs: view.filter(r => live.has(r.eventId) || r.startedAt) };
}

// One prompt per announcement that is due — "Start Bookkeeping?" — whose
// button starts it, right there. It stays until it is answered: there is no
// expiry, and one that has waited since an earlier day says since when.
export async function taskEventAlerts(ctx) {
  const now = new Date();
  const { events, runs } = await preview(ctx, now);
  return dueAnnouncements(runs, now).map(run => {
    const title = titleFor(events, run);
    const late = dateKey(new Date(toMs(run.announcedAt))) !== dateKey(now);
    return {
      id: 'task-event:' + run.id,
      label: `Start ${title}?` + (late ? ` Waiting since ${whenLabel(run.announcedAt, now)}.` : ''),
      action: 'Start',
      run: async (c) => {
        const res = await startTaskRun(c, run.id);
        if (res.ok) {
          return { message: `${title} started — planned end ${whenLabel(res.result.plannedEnd, new Date())}.` };
        }
        if (res.code === 'not-announced') return { message: `${title} was already started.` };
        return { message: `Couldn’t start ${title}.` };
      }
    };
  });
}

// What is running and what waits for Start, in one line — or null when
// nothing does. The Calendar tile shows it, and so does the banner the
// Calendar opens with, which takes you to the Events tab where it is answered.
// `runs`: the reconciled view.
export function nowLine(events, runs, now = new Date()) {
  const live = new Set((events || []).filter(e => e && !e.deleted).map(e => e.id));
  const running = (runs || []).filter(r => !r.deleted && statusOf(r, now) === 'running');
  const due = dueAnnouncements(runs, now).filter(r => live.has(r.eventId));
  const parts = [];
  if (running.length === 1) {
    parts.push(`${titleFor(events, running[0])} running since ${whenLabel(running[0].startedAt, now)}`
      + (running[0].extended ? ' (extended)' : ''));
  } else if (running.length > 1) parts.push(`${running.length} events running`);
  if (due.length === 1 && !running.length) parts.push(`${titleFor(events, due[0])} ready to start`);
  else if (due.length) parts.push(`${due.length} to start`);
  return parts.length ? parts.join(' · ') : null;
}

// One line for the Calendar tile, and only when there is something to say.
export async function taskEventSummary(ctx) {
  const now = new Date();
  const { events, runs } = await preview(ctx, now);
  const line = nowLine(events, runs, now);
  return line ? [line] : [];
}

// The skeleton calls this when the app starts, comes back to the foreground,
// after every background sync and on its clock tick (20 s; a sync started by
// hand in Settings is caught by the next tick): write down what the clock
// decided.
export function taskEventReconcile(ctx) {
  return reconcileTaskEvents(ctx);
}
