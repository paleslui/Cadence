// modules/calendar/CalendarView.jsx — the calendar's views and the agenda
// under them: Month and Week, and — when the Calendar hands one in — a third
// tab, Events, where the task events it hosts are listed and edited.
// Presentational: it is handed the planner's live items, the calendar's own
// entries, the runs (and the Events tab ready-made), plus the functions that
// write — and never touches storage itself, which is what lets the whole
// surface be rendered and checked without a device.
//
// Everything on a day can be changed from here, on any day, past ones too:
// the selected day's "Add" opens the calendar's own editor for a new entry
// (EntryEditor); an entry opens it on that entry; a planner task opens the
// planner's own form inside the calendar (PlannerItemEdit, saving through
// the planner's own store); a task-event run opens its event in the Events
// tab, the task events' own editor. Each editor says in its header what kind
// of record it is.
//
// Month is the shape of the weeks: one dot per still-open task in its area's
// colour, a square per calendar entry, a ring per task-event run — so where
// the work sits reads before a single word does. Week is the same seven days
// spelled out. Under both sits the selected day's agenda — the question a
// calendar is actually opened to answer — as one timeline of all three.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../../components/Icons.jsx';
import {
  accentFor, addDays, areaOf, dateKey, dayLabel, fromKey, isDone, subLabel
} from '../planner/model.js';
import { cellMarks, dayAgenda, dayOrder, monthCells, monthLoad, weekCells, weekRange } from './month.js';
import { entriesByDay } from './entries.js';
import { EntryRow } from './EntryRow.jsx';
import { PlanGrid } from './PlanGrid.jsx';
import { EntryEditor } from './EntryEditor.jsx';
import { PlannerItemEdit } from './PlannerItemEdit.jsx';
import { runsIndex } from '../taskEvents/history.js';
import { RunEntry } from '../taskEvents/RunEntry.jsx';
import { RunEditor } from '../taskEvents/RunEditor.jsx';
import { titleFor } from '../taskEvents/labels.js';
import { occursOnKey, repeatLabel } from '../reminders/model.js';

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const VIEWS = [
  { id: 'month', label: 'Month' },
  { id: 'week', label: 'Week' }
];

const monthName = d => d.toLocaleDateString([], { month: 'long', year: 'numeric' });
const shortDate = key => fromKey(key).toLocaleDateString([], { day: 'numeric', month: 'short' });

// One planner task in a day. Ticking it and choosing what a day holds stay
// planner acts; a tap opens the task itself — in the planner's own form, inside
// the calendar — or, where the calendar is given no way to save it, the day's
// plan in the planner.
function Entry({ item, planKey, onOpen }) {
  const done = isDone(item, planKey);
  const area = areaOf(item.area);
  const sub = subLabel(item.area, item.sub);
  const repeats = item.repeat && item.repeat !== 'none';
  return (
    <li>
      <button
        className={'cal-entry' + (done ? ' done' : '')}
        style={{ '--accent': accentFor(item) }}
        data-item={item.id}
        onClick={onOpen}
      >
        <span className={'cal-when' + (item.start ? '' : ' untimed')}>{item.start || '·'}</span>
        <span className="cal-what">
          <span className="cal-entry-title">{item.title}</span>
          <span className="cal-entry-sub">
            {sub ? `${area.label} · ${sub}` : area.label}
            {repeats && ' · repeats'}
            {item.planned === planKey && ' · on the plan'}
          </span>
        </span>
        <span className="pill">{item.priority}</span>
      </button>
    </li>
  );
}

// `eventsTab`, when given, is a third tab beside Month and Week — the task
// events, which the Calendar hosts (see index.jsx). `tab` asks for one of the
// tabs from outside, the way `day` asks for a day.
// `eventsNow` — a line saying what task events are running or waiting, when
// any are — shows on Month and Week with one button to the Events tab, where
// they are answered: the way from the dashboard to End and Extend.
//
// `runs` (reconciled, from the task events the Calendar hosts) are the other
// half of what a day holds: shown beside the dated tasks, never mixed up with
// them — a ring in the month where a task has a dot, their own row in the
// week and the agenda, each saying what happened and, if it ended, how.
// `tab` may be an id or { id } — a fresh object asks again for a tab that is
// already open, which is how a run row reopens the Events tab on its event.
//
// `entries` are the calendar's own (live) entries — events and notes, its
// first records of its own (./entries.js): a square in the month, their own
// row in the week and the agenda, in the day's one timeline with the tasks and
// the runs.
//
// The writers, each optional (without one, that part is display-only):
//   entryActions  { save(id | null, changes), remove(id) } → { ok, code?, result? }
//                 the calendar's own entries (entryStore.js)
//   itemActions   { update(id, form), remove(id) } — the planner's own store's
//                 functions, handed through unchanged
//   runActions    { edit(runId, { startedAt, endedAt }) } → { ok, code?, result? }
//                 correcting a finished task-event run's times (store.js)
// `initialEditing` opens on an editor: { type: 'entry', id | null, date, kind }
// or { type: 'task', id, day }, or { type: 'run', id } — how the editors are
// rendered without a tap.
export function CalendarView({
  items, day = null, todayKey = dateKey(), initialView = 'month', onPlanDay, eventsTab = null, tab = null,
  eventsNow = null, runs = [], events = [], now = new Date(), onOpenEvent = null, entries = [],
  entryActions = null, itemActions = null, runActions = null, alarms = [], onOpenAlarm = null,
  initialEditing = null
}) {
  const views = [
    ...VIEWS,
    ...(entryActions ? [{ id: 'plan', label: 'Plan' }] : []),
    ...(eventsTab ? [{ id: 'events', label: 'Events' }] : [])
  ];
  const tabId = t => (t && typeof t === 'object' ? t.id : t);
  const known = id => views.some(v => v.id === id);
  const [view, setView] = useState(() => (known(tabId(tab)) ? tabId(tab) : initialView));
  // A tab asked for from outside after mount (a run tapped on the dashboard,
  // say) is applied while rendering, not in an effect: it is the prop changing
  // that matters, and only to a tab that exists.
  const [askedTab, setAskedTab] = useState(tab);
  if (tab !== askedTab) {
    setAskedTab(tab);
    if (known(tabId(tab))) setView(tabId(tab));
  }
  const [selected, setSelected] = useState(() => day || todayKey);
  // Any date inside the month on show; the grid only reads its year and month.
  const [cursor, setCursor] = useState(() => fromKey(day || todayKey));

  // Opened on a particular day from elsewhere. An effect because it is an
  // external event arriving after mount, not state derived from a prop — the
  // day you were looking at must survive every other re-render.
  useEffect(() => {
    if (!day) return;
    setSelected(day);
    setCursor(fromKey(day));
  }, [day]);

  // The editor open in place of the views, if any; the views keep their state
  // underneath (the day, the month, the tab), so closing it lands where it
  // was opened from.
  const [editing, setEditing] = useState(() => initialEditing);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState(null);
  // Where keyboard (and TalkBack) focus goes when what held it goes away: the
  // editor's heading when it opens, the row (or the Add button) when it
  // closes. Applied after the render in which focus was actually lost, and
  // only then — focus somewhere else is somebody's own.
  const landing = useRef(null);
  const landOn = (sel, fallback = null) => { landing.current = { sel, fallback, until: Date.now() + 3000 }; };
  useEffect(() => {
    const l = landing.current;
    if (!l || typeof document === 'undefined') return;
    if (Date.now() > l.until) { landing.current = null; return; }
    const active = document.activeElement;
    if (active && active !== document.body) return;
    const el = document.querySelector(l.sel) || (l.fallback && document.querySelector(l.fallback));
    if (el) { el.focus(); landing.current = null; }
  });


  const cells = useMemo(
    () => monthCells(items, cursor.getFullYear(), cursor.getMonth(), todayKey),
    [items, cursor, todayKey]
  );
  const load = useMemo(() => monthLoad(cells), [cells]);
  const week = useMemo(() => weekCells(items, selected, todayKey), [items, selected, todayKey]);
  const agenda = useMemo(() => dayAgenda(items, selected), [items, selected]);
  // The task-event runs per day: the month's rings, the week's rows, the
  // selected day's agenda.
  // One index of the runs over every day on show — the grid, the week, the
  // selected day — built once per tick rather than scanned per cell.
  const span = useMemo(() => {
    const keys = [cells[0].key, cells[cells.length - 1].key, week[0].key, week[6].key, selected].sort();
    return [keys[0], keys[keys.length - 1]];
  }, [cells, week, selected]);
  const runsOn = useMemo(() => {
    const index = runsIndex(runs, span[0], span[1], now);
    return key => index.get(key) || [];
  }, [runs, now, span]);
  // the calendar's own entries, by day, over the same days
  const entriesOn = useMemo(() => {
    const index = entriesByDay(entries, span[0], span[1]);
    return key => index.get(key) || [];
  }, [entries, span]);
  const live = useMemo(() => new Set((events || []).filter(e => e && !e.deleted).map(e => e.id)), [events]);
  // A finished run opens the run editor — correcting its start and end, the one
  // place run history is rewritten (editTaskRun), reachable on any past day.
  // An announcement or a run still going opens its event in the Events tab,
  // where those are started, extended and ended. A run whose event is gone and
  // that still needs an end opens the tab's Now; once ended it is editable
  // history like any other.
  const runRow = (entry, key) => {
    const gone = !live.has(entry.run.eventId);
    const ended = entry.kind === 'ended' && !!entry.run.startedAt;
    const open = runActions && ended
      ? () => openEditor({ type: 'run', id: entry.run.id })
      : !onOpenEvent ? null
        : !gone ? () => onOpenEvent(entry.run.eventId)
          : !entry.run.endedAt && entry.kind === 'running' ? () => onOpenEvent(null)
            : null;
    return (
      <RunEntry key={entry.run.id + (entry.carried ? ':carried' : '')} entry={entry} title={titleFor(events, entry.run)}
        day={fromKey(key)} now={now} onOpen={open} gone={gone} />
    );
  };
  const agendaRuns = runsOn(selected);
  const agendaDated = agenda.entries.length + entriesOn(selected).length;
  // the runs this month saw happen, for the line under its name (one spanning
  // several days counts once; ones ahead, waiting or skipped never ran)
  const monthRuns = useMemo(() => new Set(cells.filter(c => !c.outside)
    .flatMap(c => runsOn(c.key).filter(e => e.kind === 'running' || e.kind === 'ended').map(e => e.run.id))).size,
  [cells, runsOn]);
  // Device-local full-screen alarms (reminders module) that land on a day: a
  // gold row in the week and the agenda, a gold dot in the month. A tap opens
  // the alarm in its module.
  const alarmsOn = key => (alarms || [])
    .filter(a => occursOnKey(a, key))
    .sort((x, y) => (x.time || '').localeCompare(y.time || ''));
  const alarmRow = a => (
    <li key={'al' + a.id}>
      <button className="cal-run is-alarm" onClick={onOpenAlarm ? () => onOpenAlarm(a.id) : undefined}>
        <span className="cal-when">{a.time}</span>
        <span className="cal-what">
          <span className="cal-entry-title">{a.label || 'Alarm'}</span>
          <span className="cal-entry-sub">alarm{' '}· {repeatLabel(a)}</span>
        </span>
        <span className="cal-run-kind is-alarm">Alarm</span>
      </button>
    </li>
  );

  // A day is one timeline (month.js, dayOrder): the calendar's entries without
  // a clock first, a run carried in from the day before, then entries, tasks
  // and runs by the clock, untimed tasks last — then the day's alarms.
  const dayList = (key, tasks) => [
    ...dayOrder({ entries: entriesOn(key), tasks, runs: runsOn(key) }).map(x => (
      x.type === 'entry'
        ? <EntryRow key={'e' + x.value.id} entry={x.value}
            onOpen={entryActions ? () => openEditor({ type: 'entry', id: x.value.id }) : null} />
        : x.type === 'task'
          ? <Entry key={x.value.id} item={x.value} planKey={key}
              onOpen={itemActions ? () => openEditor({ type: 'task', id: x.value.id, day: key }) : () => onPlanDay(key)} />
          : runRow(x.value, key)
    )),
    ...alarmsOn(key).map(alarmRow)
  ];
  const agendaAlarms = alarmsOn(selected);
  // the month's own entries, for the line under its name
  const monthEntries = useMemo(() => cells.filter(c => !c.outside).reduce((n, c) => n + entriesOn(c.key).length, 0),
    [cells, entriesOn]);
  const monthDays = useMemo(() => cells.filter(c => !c.outside && (c.total || entriesOn(c.key).length)).length,
    [cells, entriesOn]);
  const dated = load.entries + monthEntries;

  const range = weekRange(selected);
  const thisWeek = range.startKey === weekRange(todayKey).startKey;
  const todayDate = fromKey(todayKey);
  const thisMonth = cursor.getFullYear() === todayDate.getFullYear()
    && cursor.getMonth() === todayDate.getMonth();
  const away = view === 'month' ? !thisMonth : !thisWeek;

  function shiftMonth(n) {
    setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + n, 1));
  }
  function shiftWeek(n) {
    const next = dateKey(addDays(fromKey(range.startKey), n * 7));
    setSelected(next);
    setCursor(fromKey(next));
  }
  function backToToday() {
    setSelected(todayKey);
    setCursor(todayDate);
  }
  // Choosing a day in a trailing cell follows it into its own month, or the
  // grid would be answering with a date it isn't showing.
  function choose(key) {
    setSelected(key);
    const d = fromKey(key);
    if (d.getMonth() !== cursor.getMonth() || d.getFullYear() !== cursor.getFullYear()) setCursor(d);
  }

  const dayName = key => (key === todayKey ? 'today' : dayLabel(key));

  // --- editing -----------------------------------------------------------------------
  function openEditor(what) {
    setRefusal(null);
    setEditing(what);
    // a new entry's title takes focus itself (and raises the keyboard, which
    // is the point); an existing record's editor lands on its heading
    if (what.id) landOn('.cal-edit-h');
  }
  function closeEditor(back = null) {
    setEditing(null);
    setRefusal(null);
    landOn(back || '.cal-add-btn', '.cal-add-btn');
  }
  // One write at a time: a second tap on Save while the first is still
  // writing would otherwise make a second entry.
  async function write(fn, after) {
    if (busy) return;
    setBusy(true);
    setRefusal(null);
    try {
      const res = await fn();
      if (res && res.ok === false) setRefusal(res.code || 'refused');
      else after(res);
    } catch {
      setRefusal('refused');
    }
    setBusy(false);
  }
  const editor = () => {
    if (editing.type === 'run') {
      const r = (runs || []).find(x => x.id === editing.id) || null;
      if (!r) return gone('This run is gone — deleted on this device or the other.');
      return (
        <RunEditor
          key={r.id}
          run={r}
          title={titleFor(events, r)}
          now={now}
          busy={busy}
          refusal={refusal}
          onCancel={() => closeEditor()}
          onSave={({ startedAt, endedAt }) => write(
            () => runActions.edit(r.id, { startedAt, endedAt }),
            () => closeEditor()
          )}
        />
      );
    }
    if (editing.type === 'entry') {
      const entry = editing.id ? entries.find(e => e.id === editing.id) || null : null;
      if (editing.id && !entry) return gone('This entry was deleted, on this device or the other.');
      const back = entry ? `[data-entry="${entry.id}"]` : null;
      return (
        <EntryEditor
          key={editing.id || 'new'}
          entry={entry}
          date={editing.date || selected}
          kind={editing.kind || 'event'}
          now={now}
          busy={busy}
          refusal={refusal}
          onCancel={() => closeEditor(back)}
          onSave={(changes, image) => write(() => entryActions.save(entry ? entry.id : null, changes, image), res => {
            // a moved entry takes the calendar with it, so it is seen where it went
            const saved = res && res.result;
            if (saved && saved.date && saved.date !== selected) choose(saved.date);
            closeEditor(saved ? `[data-entry="${saved.id}"]` : back);
          })}
          onDelete={entry ? () => write(() => entryActions.remove(entry.id), () => closeEditor()) : null}
        />
      );
    }
    const item = items.find(i => i.id === editing.id);
    if (!item) return gone('This task was deleted, on this device or the other.');
    const back = `[data-item="${item.id}"]`;
    return (
      <PlannerItemEdit
        key={item.id}
        item={item}
        day={editing.day || selected}
        onCancel={() => closeEditor(back)}
        // the planner's own store does the writing — its touch stamps, its
        // reminder alarms; the calendar only hands the form over, as the
        // planner's screen does
        onSave={form => write(async () => { await itemActions.update(item.id, form); }, () => {
          if (form.date && form.date !== selected && form.date !== item.date) choose(form.date);
          closeEditor(back);
        })}
        onDelete={() => write(async () => { await itemActions.remove(item.id); }, () => closeEditor())}
        onOpenPlanner={onPlanDay}
        refused={!!refusal}
      />
    );
  };
  const gone = text => (
    <section className="cal-edit">
      <div className="empty-state">{text}<br /><span className="hint">Nothing was changed.</span></div>
      <button className="btn ghost wide" onClick={() => closeEditor()}>Back to the calendar</button>
    </section>
  );

  return (
    <>
      {/* While an editor is open it is the whole screen — the tabs go, so what
          you are editing, and how you get back, can't be mistaken. */}
      {!editing && (
        <div className="tabs">
          {views.map(v => (
            <button key={v.id} className={'tab' + (view === v.id ? ' on' : '')} data-view={v.id}
              aria-pressed={view === v.id} onClick={() => setView(v.id)}>{v.label}</button>
          ))}
        </div>
      )}

      {/* Kept mounted while another tab is on show, so a half-filled editor
          survives a look at the month. */}
      {eventsTab && <div className="cal-events" hidden={view !== 'events' || !!editing}>{eventsTab}</div>}

      {editing && editor()}

      {!editing && view === 'plan' && (
        <PlanGrid
          entries={entries}
          todayKey={todayKey}
          busy={busy}
          onOpen={id => openEditor({ type: 'entry', id })}
          onCreate={patch => write(() => entryActions.save(null, patch), () => {})}
          onMove={(id, patch) => write(() => entryActions.save(id, patch), () => {})}
        />
      )}

      {!editing && view !== 'events' && view !== 'plan' && (
      <>
      {eventsTab && eventsNow && (
        // the Calendar's own prompt — its rose, not the brass of "looking
        // at somewhere other than today", which may stand right under it
        <div className="alert-strip cal-now">
          <span>{eventsNow}</span>
          {/* the strip goes with the view it sits in: focus moves on to the
              tab that now shows, instead of falling off the page */}
          <button className="btn tiny" onClick={e => {
            const tab = e.currentTarget.closest('.cal-now')?.parentElement?.querySelector('.tab[data-view="events"]');
            setView('events');
            tab?.focus();
          }}>Open</button>
        </div>
      )}

      <div className="cal-head">
        <button className="iconbtn"
          onClick={() => (view === 'month' ? shiftMonth(-1) : shiftWeek(-1))}
          aria-label={view === 'month' ? 'Previous month' : 'Previous week'}>‹</button>
        <div className="cal-title">
          <div className="cal-month">
            {view === 'month'
              ? monthName(cursor)
              : thisWeek ? 'This week' : `${shortDate(range.startKey)} – ${shortDate(range.endKey)}`}
          </div>
          <div className="cal-sub">
            {view === 'week'
              ? `${shortDate(range.startKey)} – ${shortDate(range.endKey)}`
              : (dated === 0
                ? (monthRuns ? '' : 'nothing dated')
                : `${dated} on ${monthDays} day${monthDays === 1 ? '' : 's'}`
                  // open / done is the tasks' to say: an event is not "done"
                  + (load.entries ? (load.open ? ` · ${load.open} open` : ' · all done') : ''))
                + (monthRuns ? `${dated ? ' · ' : ''}${monthRuns} run${monthRuns === 1 ? '' : 's'}` : '')}
          </div>
        </div>
        <button className="iconbtn"
          onClick={() => (view === 'month' ? shiftMonth(1) : shiftWeek(1))}
          aria-label={view === 'month' ? 'Next month' : 'Next week'}>›</button>
      </div>

      {away && (
        <div className="plan-banner cal-jump">
          <span>
            Looking at <strong>{view === 'month' ? monthName(cursor) : shortDate(range.startKey)}</strong>
          </span>
          <button className="btn tiny" onClick={backToToday}>back to today</button>
        </div>
      )}

      {view === 'month' ? (
        <div className="cal-grid">
          {WEEKDAYS.map(w => <div key={w} className="cal-wd">{w}</div>)}
          {cells.map(c => {
            const ran = runsOn(c.key).length;
            const al = alarmsOn(c.key).length;
            const own = entriesOn(c.key);
            const total = c.total + own.length;
            // a square per entry, a dot per open task, a ring per run — four
            // marks in all, every kind the day holds getting at least one;
            // whatever doesn't fit is counted in "+n" (month.js, cellMarks)
            const marks = cellMarks({ dots: c.dots, dotTotal: c.open, squares: own.length, rings: ran });
            return (
              <button
                key={c.key}
                className={
                  'cal-day' + (c.outside ? ' out' : '') + (total || ran || al ? ' has' : '') +
                  (c.planned ? ' planned' : '') + (c.key === selected ? ' sel' : '') +
                  (c.today ? ' today' : '')
                }
                onClick={() => choose(c.key)}
                aria-label={`${c.key}: ${total} ${total === 1 ? 'entry' : 'entries'}`
                  + (ran ? `, ${ran} task event ${ran === 1 ? 'run' : 'runs'}` : '')}
                aria-pressed={c.key === selected}
              >
                <span className="cal-num">{c.day}</span>
                <span className="cal-dots">
                  {own.slice(0, marks.squares).map(e => (
                    <span key={'e' + e.id} className="cal-mark" />
                  ))}
                  {marks.dots.map((hex, i) => (
                    <span key={i} className="cal-dot" style={{ background: hex }} />
                  ))}
                  {runsOn(c.key).slice(0, marks.rings).map(e => (
                    <span key={'r' + e.run.id} className={'cal-ring is-' + e.kind} />
                  ))}
                  {al > 0 && <span className="cal-dot cal-alarm-dot" />}
                  {marks.more > 0 && <span className="cal-more">+{marks.more}</span>}
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <ul className="cal-week">
          {week.map(d => {
            const total = d.entries.length + entriesOn(d.key).length;
            const ran = runsOn(d.key).length;
            const al = alarmsOn(d.key).length;
            return (
              <li key={d.key}
                className={'cal-wrow' + (d.key === selected ? ' sel' : '') + (d.today ? ' today' : '')}>
                <button className="cal-wday" onClick={() => choose(d.key)}
                  aria-label={`${d.key}: ${total} ${total === 1 ? 'entry' : 'entries'}`
                    + (ran ? `, ${ran} task event ${ran === 1 ? 'run' : 'runs'}` : '')}>
                  <span>{d.date.toLocaleDateString([], { weekday: 'short' })}</span>
                  <b>{d.day}</b>
                </button>
                {total === 0 && ran === 0 && al === 0 ? (
                  <span className="cal-wnone">—</span>
                ) : (
                  <ul className="cal-wlist">{dayList(d.key, d.entries)}</ul>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <section className="cal-agenda">
        <div className="eyebrow">
          {selected === todayKey ? 'Today' : dayLabel(selected)}
          <span className="eyebrow-count">
            {agendaDated + agendaRuns.length + agendaAlarms.length === 0
              ? 'clear'
              // entries, runs and alarms counted apart, as the month's header and
              // its cells count them: a run is not an entry (a task and the
              // calendar's own entry both are — a dated task IS one)
              : [
                agendaDated && `${agendaDated} ${agendaDated === 1 ? 'entry' : 'entries'}`,
                agendaRuns.length && `${agendaRuns.length} run${agendaRuns.length === 1 ? '' : 's'}`,
                agendaAlarms.length && `${agendaAlarms.length} alarm${agendaAlarms.length === 1 ? '' : 's'}`
              ].filter(Boolean).join(' · ')}
          </span>
        </div>

        {agendaDated + agendaRuns.length + agendaAlarms.length === 0 ? (
          <div className="empty-state">
            Nothing lands on this day.<br />
            <span className="hint">
              {entryActions ? 'Add an event or a note to it, or plan the day — a task with a date turns up here too.'
                : 'A task with a date turns up here — plan the day to fill it.'}
            </span>
          </div>
        ) : (
          // one timeline: what has no clock first, then by the clock — the
          // calendar's entries, the planner's tasks and the runs side by side,
          // each in its own shape
          <ul className="list cal-entries">{dayList(selected, agenda.entries)}</ul>
        )}

        {/* the two ways a day is filled from here: something that happens on
            it (the calendar's own entry, on any day — a past one too), or the
            work picked for it (the planner's plan) */}
        <div className="cal-day-btns">
          {entryActions && (
            <button className="btn ghost cal-add-btn" onClick={() => openEditor({ type: 'entry', id: null, date: selected })}>
              <Icon name="plus" size={15} />
              <span>Add to {dayName(selected)}</span>
            </button>
          )}
          <button className="btn ghost cal-plan-btn" onClick={() => onPlanDay(selected)}>
            <Icon name="check" size={15} />
            <span>Plan {dayName(selected)}</span>
          </button>
        </div>

        {agenda.fixed.length > 0 && (
          <p className="hint cal-legend">
            Plus {agenda.fixed.length} fixed {agenda.fixed.length === 1 ? 'daily' : 'dailies'},
            which land on every day and live in the planner’s Daily tab.
          </p>
        )}
      </section>
      </>
      )}
    </>
  );
}
