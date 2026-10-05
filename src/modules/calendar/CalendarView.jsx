// modules/calendar/CalendarView.jsx — the calendar's views and the agenda
// under them: Month and Week, and — when the Calendar hands one in — a third
// tab, Events, where the task events it hosts are listed and edited.
// Presentational: it is handed the planner's live items (and the Events tab
// ready-made) and never touches storage, which is what lets the whole surface
// be rendered and checked without a device.
//
// Month is the shape of the weeks: one dot per still-open entry in its area's
// colour, so where the work sits reads before a single word does. Week is the
// same seven days spelled out. Under both sits the selected day's agenda — the
// question a calendar is actually opened to answer.
import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../../components/Icons.jsx';
import {
  accentFor, addDays, areaOf, dateKey, dayLabel, fromKey, isDone, subLabel
} from '../planner/model.js';
import { dayAgenda, monthCells, monthLoad, weekCells, weekRange } from './month.js';
import { runsIndex } from '../taskEvents/history.js';
import { RunEntry } from '../taskEvents/RunEntry.jsx';
import { titleFor } from '../taskEvents/labels.js';

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const VIEWS = [
  { id: 'month', label: 'Month' },
  { id: 'week', label: 'Week' }
];

const monthName = d => d.toLocaleDateString([], { month: 'long', year: 'numeric' });
const shortDate = key => fromKey(key).toLocaleDateString([], { day: 'numeric', month: 'short' });

// One row of the agenda. Read-only by design: ticking a task and choosing what
// a day holds are planner acts, and the tap-through goes there.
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
export function CalendarView({
  items, day = null, todayKey = dateKey(), initialView = 'month', onPlanDay, eventsTab = null, tab = null,
  eventsNow = null, runs = [], events = [], now = new Date(), onOpenEvent = null
}) {
  const views = eventsTab ? [...VIEWS, { id: 'events', label: 'Events' }] : VIEWS;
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
  const runsOn = useMemo(() => {
    const keys = [cells[0].key, cells[cells.length - 1].key, week[0].key, week[6].key, selected].sort();
    const index = runsIndex(runs, keys[0], keys[keys.length - 1], now);
    return key => index.get(key) || [];
  }, [runs, now, cells, week, selected]);
  const live = useMemo(() => new Set((events || []).filter(e => e && !e.deleted).map(e => e.id)), [events]);
  // A row opens its event in the Events tab. One whose event is gone opens the
  // tab's Now while it still needs an end, and is plain history once it has one.
  const runRow = (entry, key) => {
    const gone = !live.has(entry.run.eventId);
    const open = !onOpenEvent ? null
      : !gone ? () => onOpenEvent(entry.run.eventId)
        : !entry.run.endedAt && entry.kind === 'running' ? () => onOpenEvent(null)
          : null;
    return (
      <RunEntry key={entry.run.id + (entry.carried ? ':carried' : '')} entry={entry} title={titleFor(events, entry.run)}
        day={fromKey(key)} now={now} onOpen={open} gone={gone} />
    );
  };
  const agendaRuns = runsOn(selected);
  // the runs this month saw happen, for the line under its name (one spanning
  // several days counts once; ones ahead, waiting or skipped never ran)
  const monthRuns = useMemo(() => new Set(cells.filter(c => !c.outside)
    .flatMap(c => runsOn(c.key).filter(e => e.kind === 'running' || e.kind === 'ended').map(e => e.run.id))).size,
  [cells, runsOn]);
  // A week day is one timeline: tasks and runs by the clock, a run carried in
  // from the day before first, untimed tasks last.
  const minutesOf = hhmm => { const [h, m] = (hhmm || '').split(':').map(Number); return h * 60 + m; };
  const dayList = (d, entries) => [
    ...entries.map(it => ({ at: it.start ? minutesOf(it.start) : 24 * 60, node: <Entry key={it.id} item={it} planKey={d.key} onOpen={() => onPlanDay(d.key)} /> })),
    ...runsOn(d.key).map(e => {
      const t = new Date(e.from);
      return { at: e.continues || e.carried ? -1 : t.getHours() * 60 + t.getMinutes(), node: runRow(e, d.key) };
    })
  ].sort((a, b) => a.at - b.at).map(x => x.node);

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

  return (
    <>
      <div className="tabs">
        {views.map(v => (
          <button key={v.id} className={'tab' + (view === v.id ? ' on' : '')} data-view={v.id}
            aria-pressed={view === v.id} onClick={() => setView(v.id)}>{v.label}</button>
        ))}
      </div>

      {/* Kept mounted while another tab is on show, so a half-filled editor
          survives a look at the month. */}
      {eventsTab && <div className="cal-events" hidden={view !== 'events'}>{eventsTab}</div>}

      {view !== 'events' && (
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
              : (load.entries === 0
                ? (monthRuns ? '' : 'nothing dated')
                : `${load.entries} on ${load.days} day${load.days === 1 ? '' : 's'}`
                  + (load.open ? ` · ${load.open} open` : ' · all done'))
                + (monthRuns ? `${load.entries ? ' · ' : ''}${monthRuns} run${monthRuns === 1 ? '' : 's'}` : '')}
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
            // a dot per task, a ring per run — and four marks in all is what a
            // cell holds: with runs on the day, at most three dots, so a ring
            // always shows; whatever doesn't fit is counted in "+n"
            const dots = ran ? c.dots.slice(0, 3) : c.dots;
            const rings = Math.min(ran, 4 - dots.length);
            const more = c.more + (c.dots.length - dots.length) + (ran - rings);
            return (
              <button
                key={c.key}
                className={
                  'cal-day' + (c.outside ? ' out' : '') + (c.total || ran ? ' has' : '') +
                  (c.planned ? ' planned' : '') + (c.key === selected ? ' sel' : '') +
                  (c.today ? ' today' : '')
                }
                onClick={() => choose(c.key)}
                aria-label={`${c.key}: ${c.total} ${c.total === 1 ? 'entry' : 'entries'}`
                  + (ran ? `, ${ran} task event ${ran === 1 ? 'run' : 'runs'}` : '')}
                aria-pressed={c.key === selected}
              >
                <span className="cal-num">{c.day}</span>
                <span className="cal-dots">
                  {dots.map((hex, i) => (
                    <span key={i} className="cal-dot" style={{ background: hex }} />
                  ))}
                  {runsOn(c.key).slice(0, rings).map(e => (
                    <span key={'r' + e.run.id} className={'cal-ring is-' + e.kind} />
                  ))}
                  {more > 0 && <span className="cal-more">+{more}</span>}
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <ul className="cal-week">
          {week.map(d => (
            <li key={d.key}
              className={'cal-wrow' + (d.key === selected ? ' sel' : '') + (d.today ? ' today' : '')}>
              <button className="cal-wday" onClick={() => choose(d.key)}
                aria-label={`${d.key}: ${d.entries.length} ${d.entries.length === 1 ? 'entry' : 'entries'}`
                  + (runsOn(d.key).length ? `, ${runsOn(d.key).length} task event ${runsOn(d.key).length === 1 ? 'run' : 'runs'}` : '')}>
                <span>{d.date.toLocaleDateString([], { weekday: 'short' })}</span>
                <b>{d.day}</b>
              </button>
              {d.entries.length === 0 && runsOn(d.key).length === 0 ? (
                <span className="cal-wnone">—</span>
              ) : (
                <ul className="cal-wlist">{dayList(d, d.entries)}</ul>
              )}
            </li>
          ))}
        </ul>
      )}

      <section className="cal-agenda">
        <div className="eyebrow">
          {selected === todayKey ? 'Today' : dayLabel(selected)}
          <span className="eyebrow-count">
            {agenda.entries.length + agendaRuns.length === 0
              ? 'clear'
              // entries and runs counted apart, as the month's header and its
              // cells count them: a run is not an entry
              : [
                agenda.entries.length && `${agenda.entries.length} ${agenda.entries.length === 1 ? 'entry' : 'entries'}`,
                agendaRuns.length && `${agendaRuns.length} run${agendaRuns.length === 1 ? '' : 's'}`
              ].filter(Boolean).join(' · ')}
          </span>
        </div>

        {agenda.entries.length === 0 && agendaRuns.length > 0 ? null : agenda.entries.length === 0 ? (
          <div className="empty-state">
            Nothing lands on this day.<br />
            <span className="hint">A task with a date turns up here — plan the day to fill it.</span>
          </div>
        ) : (
          <ul className="list cal-entries">
            {agenda.entries.map(it => (
              <Entry key={it.id} item={it} planKey={selected} onOpen={() => onPlanDay(selected)} />
            ))}
          </ul>
        )}

        {agendaRuns.length > 0 && (
          <>
            <div className="eyebrow cal-runs-h">Task events<span className="eyebrow-count">{agendaRuns.length}</span></div>
            <ul className="list cal-entries">
              {agendaRuns.map(entry => runRow(entry, selected))}
            </ul>
          </>
        )}

        <button className="btn ghost wide cal-plan-btn" onClick={() => onPlanDay(selected)}>
          <Icon name="check" size={15} />
          <span>Plan {dayName(selected)}</span>
        </button>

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
