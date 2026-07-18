// modules/planner/Daily.jsx — the fixed dailies list. These sit outside the
// ABCDE lists and outside Ivy/1-3-5 entirely: they simply appear on every day's
// plan, in their own block, and are ticked off per day.
import { useState } from 'react';
import { dateKey, fixedItems, isDone, newFixed } from './model.js';

export function Daily({ ctx, planner, checks = [] }) {
  const { items, add, update, remove, toggle } = planner;
  const [title, setTitle] = useState('');
  const [start, setStart] = useState('');
  const [editing, setEditing] = useState(null);
  const key = dateKey();
  const fixed = fixedItems(items);

  async function create() {
    const t = title.trim();
    if (!t) return;
    await add(newFixed({ title: t, start: start || null, order: fixed.length }));
    setTitle(''); setStart('');
  }

  async function move(item, dir) {
    const idx = fixed.findIndex(f => f.id === item.id);
    const swap = fixed[idx + dir];
    if (!swap) return;
    await update(item.id, { order: swap.order ?? idx + dir });
    await update(swap.id, { order: item.order ?? idx });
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
      {fixed.length === 0 && checks.length === 0 && (
        <p className="empty">None yet. Add the things you want to do every single day.</p>
      )}

      <ul className="list">
        {fixed.map((it, i) => {
          const done = isDone(it, key);
          const isEditing = editing === it.id;
          return (
            <li key={it.id} className={'task' + (done ? ' done' : '')} style={{ '--accent': '#C4785C' }}>
              <button className="tick" onClick={() => toggle(it.id, key)} aria-label="Toggle done">
                {done ? '✓' : ''}
              </button>
              {isEditing ? (
                <input
                  className="inline-edit" autoFocus defaultValue={it.title}
                  onBlur={e => { update(it.id, { title: e.target.value.trim() || it.title }); setEditing(null); }}
                  onKeyDown={e => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') setEditing(null); }}
                />
              ) : (
                <button className="task-body" onClick={() => setEditing(it.id)}>
                  <span className="task-title">{it.title}</span>
                  <span className="task-sub">every day{it.start ? ` · ${it.start}` : ''} · tap to rename</span>
                </button>
              )}
              <span className="task-right">
                <button className="btn tiny" disabled={i === 0} onClick={() => move(it, -1)} title="Move up">↑</button>
                <button className="btn tiny" disabled={i === fixed.length - 1} onClick={() => move(it, 1)} title="Move down">↓</button>
                <button className="btn tiny danger" onClick={() => remove(it.id)} title="Delete">×</button>
              </span>
            </li>
          );
        })}

        {checks.map(c => (
          <li key={c.moduleId + ':' + c.id}
              className={'task check' + (c.done ? ' done' : '')}
              style={{ '--accent': c.accent }}>
            <span className={'tick static' + (c.done ? ' on' : '')}>{c.done ? '✓' : ''}</span>
            <button className="task-body" onClick={() => ctx.navigate(c.moduleId)}>
              <span className="task-title">{c.label}</span>
              <span className="task-sub">from {c.moduleTitle} · tap to open</span>
            </button>
            <span className="chev">›</span>
          </li>
        ))}
      </ul>

      {checks.length > 0 && (
        <p className="hint">
          The last {checks.length === 1 ? 'entry comes' : 'entries come'} from another module,
          so {checks.length === 1 ? 'it lives' : 'they live'} there rather than here — tap to open.
          Renaming and reordering apply to your own dailies.
        </p>
      )}
    </div>
  );
}
