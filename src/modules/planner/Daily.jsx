// modules/planner/Daily.jsx — the fixed dailies list. These sit outside the
// ABCDE lists and outside Ivy/1-3-5 entirely: they simply appear on every day's
// plan, in their own block, and are ticked off per day.
//
// It shows YOUR dailies only. Other modules used to inject their own "daily"
// rows here (Lexicon's word of the day); they no longer do — the daily list is
// yours to decide, and those contributions live on their own module screen and
// their dashboard glance.
import { useState } from 'react';
import { fixedItems, isDone, newFixed, todayKey } from './model.js';

export function Daily({ ctx, planner, onEdit }) {
  const { items, add, update, remove, toggle } = planner;
  const [title, setTitle] = useState('');
  const [start, setStart] = useState('');
  // The checklist's today — rolls over at the day-start setting, not midnight.
  const key = todayKey(planner.settings);
  const fixed = fixedItems(items);

  async function create() {
    const t = title.trim();
    if (!t) return;
    await add(newFixed({ title: t, start: start || null, order: fixed.length }));
    setTitle(''); setStart('');
  }

  // Move one daily up or down. It swaps the two in the shown order and then
  // writes sequential orders to the WHOLE list. Swapping only the pair's own
  // `order` values is silent when they share one — older dailies all carried
  // order 0, so every swap was 0↔0 and the arrows looked dead. Renumbering
  // from the positions can't tie, so a tap always moves the row. Only the rows
  // whose number actually changed are written.
  async function move(item, dir) {
    const idx = fixed.findIndex(f => f.id === item.id);
    const j = idx + dir;
    if (j < 0 || j >= fixed.length) return;
    const next = [...fixed];
    [next[idx], next[j]] = [next[j], next[idx]];
    for (let k = 0; k < next.length; k++) {
      if ((next[k].order ?? -1) !== k) await update(next[k].id, { order: k });
    }
  }

  return (
    <div className="daily">
      <p className="module-lede">
        Fixed daily tasks. They show up on every day’s plan in their own block,
        above whatever you pick with Ivy Lee or 1-3-5 — and they never take up a slot.
      </p>

      <div className="card">
        <div className="grid-add">
          <input
            value={title}
            onChange={e => setTitle(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && create()}
            placeholder="e.g. Morning workout"
          />
          <input
            type="time" value={start} onChange={e => setStart(e.target.value)}
            title="Optional time"
          />
        </div>
        <button className="btn primary wide" onClick={create}>+ Add daily task</button>
      </div>

      <h3 className="section-h">Your dailies {fixed.length > 0 && <span className="hint">({fixed.length})</span>}</h3>
      {fixed.length === 0 && (
        <div className="empty-state">
          None yet.<br />
          <span className="hint">Add the things you want to do every single day.</span>
        </div>
      )}

      <ul className="list">
        {fixed.map((it, i) => {
          const done = isDone(it, key);
          return (
            <li key={it.id} className={'task' + (done ? ' done' : '')} style={{ '--accent': '#C4785C' }}>
              <button className="tick" onClick={() => toggle(it.id, key)} aria-label="Toggle done">
                {done ? '✓' : ''}
              </button>
              <button className="task-body" onClick={() => onEdit(it)}>
                <span className="task-title">{it.title}</span>
                <span className="task-sub">
                  every day{it.start ? ` · ${it.start}` : ''}
                  {it.remind && (it.reminderIds?.length ? ' · reminder on' : ' · reminder pending')}
                  {!it.start && ' · tap to set a time'}
                </span>
              </button>
              <span className="task-right">
                <button className="btn tiny" disabled={i === 0} onClick={() => move(it, -1)} title="Move up">↑</button>
                <button className="btn tiny" disabled={i === fixed.length - 1} onClick={() => move(it, 1)} title="Move down">↓</button>
                <button className="btn tiny danger" onClick={() => remove(it.id)} title="Delete">×</button>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
