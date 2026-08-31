// modules/planner/Progress.jsx — the week's progress. Read-only: every number
// comes from weekSummary(), the pure aggregation in week.js, which this view
// only renders and navigates. It replaced WeekReview.jsx when the planner's
// tabs were rebuilt; the data source and its honest limitation are unchanged —
// carrying a task over rewrites its day, so the week shows the data as stored,
// not a history the model never kept.
//
// The layout is new. The three figures the week actually amounts to lead, with
// the rate drawn as well as printed; underneath, one row per day where the pips
// ARE the day — a pip per planned task, lit when done — sized to be read at a
// glance rather than counted.
import { useMemo, useState } from 'react';
import { addDays, dateKey, fromKey } from './model.js';
import { weekStartKey, weekSummary } from './week.js';

// Pips read at a glance up to here; past it the count beside them does the talking.
const PIP_CAP = 8;

function DayRow({ day, todayKey, onOpen }) {
  const d = fromKey(day.key);
  const isToday = day.key === todayKey;
  const isFuture = day.key > todayKey;
  const showDaily = !isFuture && day.fixedTotal > 0;
  return (
    <li>
      <button
        className={'prog-day' + (isToday ? ' today' : '') + (isFuture ? ' future' : '')}
        onClick={() => onOpen(day.key)}
        title={isFuture ? 'Plan this day' : 'Open this day'}
      >
        <span className="prog-dow">
          <span className="prog-dow-name">{d.toLocaleDateString([], { weekday: 'short' })}</span>
          <b>{d.getDate()}</b>
        </span>

        <span className="prog-body">
          <span className="prog-pips">
            {day.planned === 0
              ? <span className="prog-none">—</span>
              : Array.from({ length: Math.min(day.planned, PIP_CAP) }, (_, i) => (
                <span key={i} className={'pip' + (i < day.done ? ' on' : '')} />
              ))}
          </span>
          {showDaily && (
            <span className="prog-daily">daily {day.fixedDone}/{day.fixedTotal}</span>
          )}
        </span>

        <span className="prog-count">
          {day.planned > 0 ? `${day.done}/${day.planned}` : ''}
        </span>
      </button>
    </li>
  );
}

export function Progress({ planner, onOpenDay }) {
  const { items } = planner;
  const todayKey = dateKey();
  const [anchor, setAnchor] = useState(todayKey);
  const sum = useMemo(() => weekSummary(items, anchor), [items, anchor]);
  const thisWeek = sum.startKey === weekStartKey(todayKey);

  const fmt = k => fromKey(k).toLocaleDateString([], { day: 'numeric', month: 'short' });
  const shift = n => setAnchor(dateKey(addDays(fromKey(sum.startKey), n * 7)));

  // Carry-over candidates: still-open picks on days already behind us.
  const behind = sum.days
    .filter(d => d.key < todayKey)
    .reduce((n, d) => n + d.open, 0);

  const rate = sum.totals.rate;
  const pct = rate === null ? '—' : Math.round(rate * 100) + '%';

  return (
    <div className="prog">
      <div className="cal-head">
        <button className="iconbtn" onClick={() => shift(-1)} aria-label="Previous week">‹</button>
        <div className="cal-title">
          <div className="cal-month">{thisWeek ? 'This week' : fmt(sum.startKey)}</div>
          <div className="cal-sub">{fmt(sum.startKey)} – {fmt(sum.endKey)}</div>
        </div>
        <button className="iconbtn" onClick={() => shift(1)} aria-label="Next week">›</button>
      </div>

      {!thisWeek && (
        <div className="plan-banner cal-jump">
          <span>Looking at <strong>{fmt(sum.startKey)}</strong></span>
          <button className="btn tiny" onClick={() => setAnchor(todayKey)}>back to this week</button>
        </div>
      )}

      <div className="card prog-hero">
        <div className="stats prog-stats">
          <div className="stat"><span className="k">Planned</span><span className="v">{sum.totals.planned}</span></div>
          <div className="stat">
            <span className="k">Done</span>
            <span className={'v' + (sum.totals.done > 0 ? ' good' : '')}>{sum.totals.done}</span>
          </div>
          <div className="stat"><span className="k">Week</span><span className="v">{pct}</span></div>
        </div>
        {/* The rate drawn as well as printed — a bar says "most of it" faster
            than a number does, and it is the same brass the capacity meter uses. */}
        <div className="progress prog-bar">
          <span style={{ width: rate === null ? '0%' : Math.round(rate * 100) + '%' }} />
        </div>
      </div>

      {/* The seven rows are unconditional. They are this tab's only interaction
          — tapping one opens that day's plan, which is exactly what an empty
          week is for — and a day with nothing on it is not a missing row, it is
          a row that says nothing happened. The message below carries the state. */}
      <ul className="prog-days">
        {sum.days.map(day => (
          <DayRow key={day.key} day={day} todayKey={todayKey} onOpen={onOpenDay} />
        ))}
      </ul>

      <p className="hint prog-note">
        {sum.totals.planned === 0
          ? `Nothing was planned this week${thisWeek ? ' yet' : ''} — tap a day to plan it.`
          : behind > 0 && thisWeek
            ? `${behind} pick${behind === 1 ? '' : 's'} from earlier this week ${behind === 1 ? 'is' : 'are'} still open — Today offers to carry ${behind === 1 ? 'it' : 'them'} over.`
            : 'A pip per planned task, lit when done. Tap a day to open its plan.'}
      </p>
    </div>
  );
}
