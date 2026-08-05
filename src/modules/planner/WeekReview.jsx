// modules/planner/WeekReview.jsx — the week at a glance. Read-only: it renders
// weekSummary() and navigates; every number comes from the pure helper, and
// tapping a day opens that day's plan (the same view Today uses).
import { useMemo, useState } from 'react';
import { addDays, dateKey, fromKey } from './model.js';
import { weekStartKey, weekSummary } from './week.js';

const PIP_CAP = 8; // pips read at a glance up to here; past it the count talks

function DayRow({ day, todayKey, onOpen }) {
  const d = fromKey(day.key);
  const isToday = day.key === todayKey;
  const isFuture = day.key > todayKey;
  const cls = 'week-row' + (isToday ? ' today' : '') + (isFuture ? ' future' : '');
  return (
    <li>
      <button className={cls} onClick={() => onOpen(day.key)}
        title={isFuture ? 'Plan this day' : 'Open this day'}>
        <span className="week-dow">
          {d.toLocaleDateString([], { weekday: 'short' })}
          <b>{d.getDate()}</b>
        </span>
        <span className="week-pips">
          {Array.from({ length: Math.min(day.planned, PIP_CAP) }, (_, i) => (
            <span key={i} className={'pip' + (i < day.done ? ' on' : '')} />
          ))}
          {day.planned === 0 && <span className="week-none">—</span>}
        </span>
        <span className="week-nums">
          {day.planned > 0 && <span className="week-count">{day.done}/{day.planned}</span>}
          {!isFuture && day.fixedTotal > 0 && (
            <span className="week-fixed">daily {day.fixedDone}/{day.fixedTotal}</span>
          )}
        </span>
      </button>
    </li>
  );
}

export function WeekReview({ planner, onOpenDay }) {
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

  const pct = sum.totals.rate === null ? '—' : Math.round(sum.totals.rate * 100) + '%';

  return (
    <div className="week">
      <div className="cal-head">
        <button className="iconbtn" onClick={() => shift(-1)} aria-label="Previous week">‹</button>
        <div className="cal-month">
          {thisWeek ? 'This week' : `${fmt(sum.startKey)} – ${fmt(sum.endKey)}`}
        </div>
        <button className="iconbtn" onClick={() => shift(1)} aria-label="Next week">›</button>
      </div>

      <div className="stats card week-stats">
        <div className="stat"><span className="k">Planned</span><span className="v">{sum.totals.planned}</span></div>
        <div className="stat"><span className="k">Done</span><span className="v">{sum.totals.done}</span></div>
        <div className="stat"><span className="k">Week</span><span className="v">{pct}</span></div>
      </div>

      <ul className="week-list">
        {sum.days.map(day => (
          <DayRow key={day.key} day={day} todayKey={todayKey} onOpen={onOpenDay} />
        ))}
      </ul>

      {sum.totals.planned === 0 ? (
        <p className="hint week-note">
          Nothing was planned this week{thisWeek ? ' yet' : ''}. Days fill in as you
          pick tasks on Today or from the calendar.
        </p>
      ) : behind > 0 && thisWeek ? (
        <p className="hint week-note">
          {behind} pick{behind === 1 ? '' : 's'} from earlier this week {behind === 1 ? 'is' : 'are'} still
          open — Today offers to carry {behind === 1 ? 'it' : 'them'} over.
        </p>
      ) : (
        <p className="hint week-note">
          A pip per planned task, lit when done. Tap a day to open its plan.
        </p>
      )}
    </div>
  );
}
