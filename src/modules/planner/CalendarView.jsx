// modules/planner/CalendarView.jsx — month grid. Tapping a day opens that day's
// plan (the same Ivy Lee / 1-3-5 view Today uses), so you can plan ahead.
import { useMemo, useState } from 'react';
import { accentFor, dateKey, fixedItems, isDone, itemsOnDate, monthGrid, sameKey } from './model.js';

const WEEK = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

export function CalendarView({ planner, onOpenDay }) {
  const { items } = planner;
  const today = new Date();
  const [cursor, setCursor] = useState(new Date(today.getFullYear(), today.getMonth(), 1));

  const grid = useMemo(() => monthGrid(cursor.getFullYear(), cursor.getMonth()), [cursor]);
  const fixedCount = fixedItems(items).length;

  const monthLabel = cursor.toLocaleDateString([], { month: 'long', year: 'numeric' });
  const shift = n => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + n, 1));

  return (
    <div className="calendar">
      <div className="cal-head">
        <button className="iconbtn" onClick={() => shift(-1)} aria-label="Previous month">‹</button>
        <div className="cal-month">{monthLabel}</div>
        <button className="iconbtn" onClick={() => shift(1)} aria-label="Next month">›</button>
      </div>

      <div className="cal-grid">
        {WEEK.map(w => <div key={w} className="cal-wd">{w}</div>)}
        {grid.map(d => {
          const key = dateKey(d);
          const outside = d.getMonth() !== cursor.getMonth();
          const open = itemsOnDate(items, d).filter(i => !isDone(i, key));
          const areas = [...new Set(open.map(i => accentFor(i)))].slice(0, 3);
          const planned = items.filter(i => i.planned === key).length;
          return (
            <button
              key={key}
              className={
                'cal-day' + (outside ? ' out' : '') +
                (sameKey(d, today) ? ' today' : '') +
                (planned ? ' planned' : '')
              }
              onClick={() => onOpenDay(key)}
              title={planned ? `${planned} planned` : 'Plan this day'}
            >
              <span className="cal-num">{d.getDate()}</span>
              <span className="cal-dots">
                {areas.map(c => (
                  <span key={c} className="cal-dot" style={{ background: c }} />
                ))}
              </span>
              {planned > 0 && <span className="cal-plan">{planned}</span>}
            </button>
          );
        })}
      </div>

      <p className="hint cal-legend">
        Tap any day to plan it. Dots show open tasks by area; the number is how many
        you’ve already picked for that day.
        {fixedCount > 0 && ` Your ${fixedCount} fixed ${fixedCount === 1 ? 'daily' : 'dailies'} appear on every day.`}
      </p>
    </div>
  );
}
