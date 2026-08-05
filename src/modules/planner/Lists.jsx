// modules/planner/Lists.jsx — the master checklist: PARA areas (with optional
// sub-lists) on top, ABCDE priorities inside.
import { useMemo, useState } from 'react';
import { AREAS, PRIORITIES, accentFor, areaOf, byPriority, dateKey, isDone, isFixed, subAccent, subLabel, subsOf } from './model.js';

export function Lists({ planner, onEdit, onAdd }) {
  const { items, toggle, settings, patchSettings } = planner;
  // Which area/sub you're browsing lives in persisted settings, not local state,
  // so coming back from the editor (or restarting the app) keeps your place.
  const area = settings.listArea || 'business';
  const sub = settings.listSub || null;
  const [showDone, setShowDone] = useState(false);
  const key = dateKey();

  const subs = subsOf(area);
  const tasks = useMemo(() => items.filter(i => !isFixed(i)), [items]);

  const inArea = useMemo(
    () => tasks.filter(i => i.area === area && (!sub || i.sub === sub)).sort(byPriority),
    [tasks, area, sub]
  );

  const groups = PRIORITIES.map(p => ({
    ...p,
    rows: inArea.filter(i => i.priority === p.id && (showDone || !isDone(i, key)))
  }));

  const accent = areaOf(area).accent;
  const openCount = inArea.filter(i => !isDone(i, key)).length;

  function pickArea(id) { patchSettings({ listArea: id, listSub: null }); }
  function pickSub(id) { patchSettings({ listSub: sub === id ? null : id }); }

  return (
    <div className="lists" style={{ '--accent': accent }}>
      <div className="area-tabs">
        {AREAS.map(a => (
          <button
            key={a.id}
            className={'area-tab' + (area === a.id ? ' on' : '')}
            style={{ '--chip': a.accent }}
            onClick={() => pickArea(a.id)}
          >
            {a.label}
            <span className="count">{tasks.filter(i => i.area === a.id && !isDone(i, key)).length}</span>
          </button>
        ))}
      </div>

      {subs.length > 0 && (
        <div className="chips sub-chips">
          <button className={'chip' + (sub === null ? ' on' : '')} style={{ '--chip': accent }}
            onClick={() => patchSettings({ listSub: null })}>All</button>
          {subs.map(s => {
            const n = tasks.filter(i => i.area === area && i.sub === s.id && !isDone(i, key)).length;
            return (
              <button
                key={s.id}
                className={'chip' + (sub === s.id ? ' on' : '')}
                style={{ '--chip': s.accent || accent }}
                onClick={() => pickSub(s.id)}
              >{s.label} <span className="chip-count">{n}</span></button>
            );
          })}
        </div>
      )}

      <div className="lists-head">
        <span className="hint">{openCount} open</span>
        <label className="mini-check">
          <input type="checkbox" checked={showDone} onChange={e => setShowDone(e.target.checked)} />
          <span>show done</span>
        </label>
      </div>

      {groups.every(g => g.rows.length === 0) && (
        <div className="empty-state">
          Nothing in {areaOf(area).label}{sub ? ` · ${subLabel(area, sub)}` : ''} yet.<br />
          <span className="hint">Add your first task below.</span>
        </div>
      )}

      {groups.map(g => g.rows.length > 0 && (
        <section key={g.id} className="prio-group">
          <div className="prio-head">
            <span className="prio-letter">{g.id}</span>
            <span className="prio-label">{g.label}</span>
            <span className="prio-hint">{g.hint}</span>
          </div>
          <ul className="list">
            {g.rows.map(it => {
              const done = isDone(it, key);
              const sl = subLabel(it.area, it.sub);
              return (
                <li key={it.id} className={'task' + (done ? ' done' : '')} style={{ '--accent': accentFor(it) }}>
                  <button className="tick" onClick={() => toggle(it.id, key)} aria-label="Toggle done">
                    {done ? '✓' : ''}
                  </button>
                  <button className="task-body" onClick={() => onEdit(it)}>
                    <span className="task-title">{it.title}</span>
                    <span className="task-sub">
                      {sl && <span className="pill sub">{sl}</span>}
                      {it.date ? <>{it.date}{it.start ? ` · ${it.start}` : ''}</> : 'unscheduled'}
                      {it.repeat !== 'none' && <> · {it.repeat}</>}
                      {it.notes && <span className="note-dot" title="Has notes">✎</span>}
                      {it.remind && it.reminderId && <> · reminder set</>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      <button className="btn primary wide" onClick={() => onAdd({ area, sub: sub || null })}>
        + Add task to {areaOf(area).label}{sub ? ` · ${subLabel(area, sub)}` : ''}
      </button>
    </div>
  );
}
