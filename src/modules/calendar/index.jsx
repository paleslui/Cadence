// modules/calendar/index.jsx — the Calendar.
//
// The *when* of the planner's records, given its own front door. A task with a
// date is a calendar entry — same record, different view — so this module
// reads planner.items, and the one way it writes them is the planner's own:
// tapping a task opens the planner's ItemEditor here and saves through the
// planner's own store hook (usePlanner — its stamps, its reminder alarms),
// never through code of the calendar's. Deciding what a day holds is still the
// planner's job, and every "plan this day" hands over there rather than
// growing a second way to do it.
//
// It is also the home of TASK EVENTS — recurring missions that are announced,
// started and ended (../taskEvents/). Those are records of their own, with
// storage, sync and alarms of their own, and the calendar is where they live
// because a mission is a thing that happens at a time: its runs are history,
// and history belongs on a calendar. The logic stays in ../taskEvents/; this
// module hands its hooks to the skeleton — the dashboard's "Start …?" prompts,
// a line on the tile, and the reconcile that writes down what the clock decided while
// the app was asleep — and it hosts their list and editor as its third tab.
//
// And it has records of its own: CALENDAR ENTRIES (./entries.js) — events
// and notes written straight onto a day, belonging to no planner list, with a
// synced collection (`calendarEntries.items`) and reminder alarms of their own
// (./entryStore.js). Everything a day shows can be changed from here, on any
// day, past ones too (CalendarView).
//
// This file is the shell: load the planner's items, the task events and the
// entries, bind the task-event store to the Events tab, keep a clock for the
// states that move with time, keep the module's hooks, and hand the rest to
// CalendarView. The views and the day's agenda live there; the pure arithmetic
// behind them lives in month.js (planner items), ./entries.js and
// ../taskEvents/model.js.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarView } from './CalendarView.jsx';
import { usePlanner } from '../planner/store.js';
import { TaskEventsPanel } from '../taskEvents/TaskEventsPanel.jsx';
import {
  deleteTaskEvent, editTaskRun, endTaskRun, extendTaskRun, loadTaskEvents, saveTaskEvent, skipTaskRun, startTaskRun
} from '../taskEvents/store.js';
import { dateKey, dayLabel, isDone, liveItems } from '../planner/model.js';
import { migrate as migrateAlarms } from '../reminders/model.js';
import { dayAgenda, nextUp, todayTimeline } from './month.js';
import { nowLine, taskEventAlerts, taskEventReconcile, taskEventSummary } from '../taskEvents/hooks.js';
import { reconcile } from '../taskEvents/model.js';
import { addDaysKey, entriesForDay, entriesInRange, isTimed, liveEntries, startAt } from './entries.js';
import { deleteEntry, loadEntries, reconcileEntryAlarms, saveEntry } from './entryStore.js';

const ACCENT = '#B5657A';        // rose — the one hue in the palette no module wore
const ITEMS = 'planner.items';   // the hooks read it; only the planner's own store writes it
const ALARMS = 'reminders.items'; // the alarms (reminders module) — read only, to show them here

const load = async ctx => liveItems((await ctx.storage.get(ITEMS, [])) || []);
const loadAlarms = async ctx => migrateAlarms((await ctx.storage.get(ALARMS, [])) || []).filter(a => a.enabled);

const NO_EVENTS = { events: [], runs: [] };

function Screen({ ctx, params, onParamsUsed }) {
  // The planner's items through the planner's own store: what the calendar
  // shows of them, and — handed to its editor unchanged — how it changes them.
  const planner = usePlanner(ctx);
  const [te, setTe] = useState(null);           // { events, runs } — task events
  const [entries, setEntries] = useState(null); // the calendar's own entries, tombstones included
  const [alarms, setAlarms] = useState([]);     // enabled alarms (reminders), shown on their days
  const [day, setDay] = useState(null);
  const [tab, setTab] = useState(null);
  // Task events are states in time — waiting, running, past their plan — so
  // the tab reads them against a clock that moves.
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let alive = true;
    Promise.all([
      loadTaskEvents(ctx).catch(() => NO_EVENTS),
      loadEntries(ctx).catch(() => []),
      loadAlarms(ctx).catch(() => [])
    ])
      .then(([events, own, al]) => { if (alive) { setTe(events); setEntries(own); setAlarms(al); } })
      .catch(() => { if (alive) { setTe(NO_EVENTS); setEntries([]); } });
    return () => { alive = false; };
  }, [ctx]);

  // Every 20 s, and on each new minute — an end time typed as "this minute"
  // must not be refused as still to come by a clock that is lagging behind it.
  // The check runs every second; the screen only re-renders when one is due.
  useEffect(() => {
    const t = setInterval(() => setNow(prev => {
      const d = new Date();
      return d - prev >= 20000 || d.getMinutes() !== prev.getMinutes() ? d : prev;
    }), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (params && (params.day || params.tab)) {
      if (params.day) setDay(params.day);
      if (params.tab) setTab(params.tab);
      onParamsUsed?.();
    }
  }, [params, onParamsUsed]);

  // Every task-event write goes through the store, then the tab re-reads and
  // the rest of the app hears about it (the dashboard's prompts, a sync).
  const reload = useCallback(async () => {
    setTe(await loadTaskEvents(ctx).catch(() => NO_EVENTS));
    setNow(new Date());
    ctx.refresh();
  }, [ctx]);
  const actions = useMemo(() => {
    const run = fn => async (...args) => { const res = await fn(ctx, ...args); await reload(); return res; };
    return {
      save: run(saveTaskEvent),
      remove: run(deleteTaskEvent),
      start: run(startTaskRun),
      end: run((c, id, when) => endTaskRun(c, id, { when })),
      extend: run(extendTaskRun),
      skip: run(skipTaskRun)
    };
  }, [ctx, reload]);

  // A run tapped in the calendar opens its event in the Events tab (or just
  // the tab, for a run whose event is gone) — a fresh request each time, an
  // object, so tapping the same run twice asks twice.
  const [focus, setFocus] = useState(null);
  const openEvent = useCallback(id => {
    setFocus({ id });
    setTab({ id: 'events' });
  }, []);
  const view = useMemo(() => (te ? reconcile(te.events, te.runs, now).runs : []), [te, now]);
  const own = useMemo(() => liveEntries(entries || []), [entries]);

  // The calendar's own entries: every write through their store, then a
  // re-read, and the rest of the app hears of it (the tile, the spine, a sync).
  const entryActions = useMemo(() => {
    const run = fn => async (...args) => {
      const res = await fn(ctx, ...args);
      setEntries(await loadEntries(ctx).catch(() => []));
      ctx.refresh();
      return res;
    };
    return { save: run(saveEntry), remove: run(deleteEntry) };
  }, [ctx]);
  // Editing a finished task-event run (correcting its times) — the one write
  // that rewrites run history, reached by tapping an ended run in the calendar.
  const runActions = useMemo(() => {
    const run = fn => async (...args) => { const res = await fn(ctx, ...args); await reload(); return res; };
    return { edit: run((c, id, patch) => editTaskRun(c, id, patch)) };
  }, [ctx, reload]);
  // A planner task's: the planner store's own functions, as they are.
  const itemActions = useMemo(() => ({ update: planner.update, remove: planner.remove }), [planner.update, planner.remove]);

  if (!planner.ready || !te || !entries) return <p className="empty">Loading…</p>;

  return (
    <div className="module calendar" style={{ '--accent': ACCENT }}>
      <CalendarView
        items={planner.items}
        day={day}
        tab={tab}
        onPlanDay={key => ctx.navigate('planner', { day: key })}
        eventsTab={<TaskEventsPanel focus={focus} events={te.events} runs={te.runs} now={now} actions={actions} />}
        eventsNow={nowLine(te.events, view, now)}
        runs={view}
        events={te.events}
        now={now}
        onOpenEvent={openEvent}
        entries={own}
        entryActions={entryActions}
        itemActions={itemActions}
        runActions={runActions}
        alarms={alarms}
        onOpenAlarm={id => ctx.navigate('reminders', { editId: id })}
      />
    </div>
  );
}

// --- module hooks -----------------------------------------------------------

async function summary(ctx) {
  const items = await load(ctx);
  let own = [];
  try { own = liveEntries(await loadEntries(ctx)); } catch { /* the planner lines stand on their own */ }
  const key = dateKey();
  const { entries } = dayAgenda(items, key);
  const open = entries.filter(i => !isDone(i, key));
  // the day's tasks and the calendar's own entries are both "today"; open is
  // the tasks' word — an event is not something you tick off
  const total = entries.length + entriesForDay(own, key).length;
  const lines = [total
    ? `${total} today` + (open.length < entries.length ? ` · ${open.length} open` : '')
    : 'Nothing today'];
  const soonTask = nextUp(items, new Date(), items.length).find(i => i.date !== key);
  const soonEntry = entriesInRange(own, addDaysKey(key, 1), '9999-12-31')[0];
  // the nearer of the next dated task and the next entry after today
  const soon = [
    soonTask && { date: soonTask.date, start: soonTask.start || null },
    soonEntry && { date: soonEntry.date, start: isTimed(soonEntry) ? soonEntry.time : null }
  ].filter(Boolean).sort((a, b) => a.date.localeCompare(b.date) || (a.start || '99').localeCompare(b.start || '99'))[0];
  // The fallback line has to answer for the whole grid, not just for the
  // one-offs nextUp looks at. A repeat fills future cells without ever being
  // "the next dated thing" — so saying "nothing dated ahead" while a weekdays
  // standup marks twenty-two days would have the tile contradicting the screen
  // one tap below it. itemsOnDate is the only thing that can fill a cell, and
  // it skips fixed dailies, so repeats are the whole of what's missed.
  const repeats = items.some(i => i.repeat && i.repeat !== 'none');
  if (soon && soon.date !== key) {
    lines.push(`next ${dayLabel(soon.date)}${soon.start ? ` · ${soon.start}` : ''}`);
  } else if (!total && !repeats) {
    lines.push('nothing dated ahead');
  }
  // What the task events are doing, when they are doing anything: one line.
  let events = [];
  try { events = await taskEventSummary(ctx); } catch { /* the planner lines stand on their own */ }
  return [...lines, ...events].slice(0, 3);
}

// Feeds the dashboard day-spine with today's timed entries. This hook used to
// sit in the planner; it moved here whole when the calendar was pulled out —
// the records are the same planner.items, but "when" is the calendar's half of
// them now, and the spine shows exactly the rows it always did. It is
// deliberately NOT in both places: one appointment listed twice on the clock is
// worse than one listed under the wrong name.
//
// The calendar's own timed events join them — an appointment is what the
// spine is for. Notes and all-day events have no moment, so they don't. A
// reminder set on one shows on the spine as well, as the OS trigger it is, at
// its own earlier time and saying so ("Dentist at 14:00").
async function timeline(ctx) {
  const rows = todayTimeline(await load(ctx));
  let own = [];
  try { own = liveEntries(await loadEntries(ctx)); } catch { /* the tasks stand on their own */ }
  for (const e of entriesForDay(own, dateKey())) {
    if (isTimed(e)) rows.push({ id: e.id, at: new Date(startAt(e)), label: e.title });
  }
  return rows;
}

// Write down what the clock has decided (task events), and keep this device's
// reminder alarms for the calendar's own entries topped up and in line with
// what sync brought in. Each half on its own: one failing must not stop the
// other. Only a write a view shows or sync carries counts as a change — the
// alarm book is neither.
async function reconcileAll(ctx) {
  let moved = false;
  try { if (await taskEventReconcile(ctx)) moved = true; } catch { /* the entries' pass still runs */ }
  try { if (await reconcileEntryAlarms(ctx)) moved = true; } catch { /* nor does this stop task events */ }
  return moved;
}

export default {
  id: 'calendar',
  title: 'Calendar',
  tagline: 'Every dated task, month by month',
  accent: ACCENT,
  glyph: 'calendar',
  summary,
  timeline,
  alerts: taskEventAlerts,
  reconcile: reconcileAll,
  Screen
};
