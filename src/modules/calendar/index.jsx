// modules/calendar/index.jsx — the Calendar.
//
// The *when* of the planner's records, given its own front door. A task with a
// date is a calendar entry — same record, different view — so this module
// reads planner.items and never writes them. Deciding what a day holds is still
// the planner's job, and every "plan this day" hands over there rather than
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
// This file is the shell: load the planner's items and the task events, bind
// the task-event store to the Events tab, keep a clock for the states that
// move with time, keep the module's hooks, and hand the rest to CalendarView.
// The views and the day's agenda live there; the pure arithmetic behind them
// lives in month.js (planner items) and ../taskEvents/model.js.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarView } from './CalendarView.jsx';
import { TaskEventsPanel } from '../taskEvents/TaskEventsPanel.jsx';
import {
  deleteTaskEvent, endTaskRun, extendTaskRun, loadTaskEvents, saveTaskEvent, skipTaskRun, startTaskRun
} from '../taskEvents/store.js';
import { dateKey, dayLabel, isDone, liveItems } from '../planner/model.js';
import { dayAgenda, nextUp, todayTimeline } from './month.js';
import { nowLine, taskEventAlerts, taskEventReconcile, taskEventSummary } from '../taskEvents/hooks.js';
import { reconcile } from '../taskEvents/model.js';

const ACCENT = '#B5657A';        // rose — the one hue in the palette no module wore
const ITEMS = 'planner.items';   // read, never written: the planner owns this key

const load = async ctx => liveItems((await ctx.storage.get(ITEMS, [])) || []);

const NO_EVENTS = { events: [], runs: [] };

function Screen({ ctx, params, onParamsUsed }) {
  const [items, setItems] = useState(null);
  const [te, setTe] = useState(null);           // { events, runs } — task events
  const [day, setDay] = useState(null);
  const [tab, setTab] = useState(null);
  // Task events are states in time — waiting, running, past their plan — so
  // the tab reads them against a clock that moves.
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let alive = true;
    Promise.all([load(ctx), loadTaskEvents(ctx).catch(() => NO_EVENTS)])
      .then(([list, events]) => { if (alive) { setItems(list); setTe(events); } })
      .catch(() => { if (alive) { setItems([]); setTe(NO_EVENTS); } });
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

  if (!items || !te) return <p className="empty">Loading…</p>;

  return (
    <div className="module calendar" style={{ '--accent': ACCENT }}>
      <CalendarView
        items={items}
        day={day}
        tab={tab}
        onPlanDay={key => ctx.navigate('planner', { day: key })}
        eventsTab={<TaskEventsPanel focus={focus} events={te.events} runs={te.runs} now={now} actions={actions} />}
        eventsNow={nowLine(te.events, view, now)}
        runs={view}
        events={te.events}
        now={now}
        onOpenEvent={openEvent}
      />
    </div>
  );
}

// --- module hooks -----------------------------------------------------------

async function summary(ctx) {
  const items = await load(ctx);
  const key = dateKey();
  const { entries } = dayAgenda(items, key);
  const open = entries.filter(i => !isDone(i, key));
  const lines = [entries.length
    ? `${entries.length} today` + (open.length < entries.length ? ` · ${open.length} open` : '')
    : 'Nothing today'];
  const soon = nextUp(items, new Date(), 1)[0];
  // The fallback line has to answer for the whole grid, not just for the
  // one-offs nextUp looks at. A repeat fills future cells without ever being
  // "the next dated thing" — so saying "nothing dated ahead" while a weekdays
  // standup marks twenty-two days would have the tile contradicting the screen
  // one tap below it. itemsOnDate is the only thing that can fill a cell, and
  // it skips fixed dailies, so repeats are the whole of what's missed.
  const repeats = items.some(i => i.repeat && i.repeat !== 'none');
  if (soon && soon.date !== key) {
    lines.push(`next ${dayLabel(soon.date)}${soon.start ? ` · ${soon.start}` : ''}`);
  } else if (!entries.length && !repeats) {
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
async function timeline(ctx) {
  return todayTimeline(await load(ctx));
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
  reconcile: taskEventReconcile,
  Screen
};
