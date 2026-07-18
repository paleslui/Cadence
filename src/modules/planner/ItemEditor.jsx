// modules/planner/ItemEditor.jsx — one form for creating and editing.
// Fixed dailies use a trimmed version of it: they have no area, priority or
// date, since they simply happen every day.
import { useState } from 'react';
import { AREAS, PRIORITIES, canRemind, subsOf } from './model.js';

export function ItemEditor({ initial, onSave, onCancel, onDelete }) {
  const [f, setF] = useState({
    title: '', kind: 'task', area: 'private', sub: null, priority: 'B', notes: '',
    date: null, start: null, remind: false, repeat: 'none',
    ...initial
  });
  const set = (k, v) => setF(prev => ({ ...prev, [k]: v }));
  const subs = subsOf(f.area);
  const isFixed = f.kind === 'fixed';
  const remindable = canRemind(f);

  return (
    <div className="editor">
      <label className="field">
        <span>{isFixed ? 'Daily task' : 'Task'}</span>
        <input
          autoFocus value={f.title}
          onChange={e => set('title', e.target.value)}
          placeholder="What needs doing?"
        />
      </label>

      {!isFixed && (
        <>
          <div className="field">
            <span>Area</span>
            <div className="chips">
              {AREAS.map(a => (
                <button
                  key={a.id} type="button"
                  className={'chip' + (f.area === a.id ? ' on' : '')}
                  style={{ '--chip': a.accent }}
                  onClick={() => { set('area', a.id); set('sub', null); }}
                >{a.label}</button>
              ))}
            </div>
          </div>

          {subs.length > 0 && (
            <div className="field">
              <span>Sub-list</span>
              <div className="chips">
                {subs.map(s => (
                  <button
                    key={s.id} type="button"
                    className={'chip' + (f.sub === s.id ? ' on' : '')}
                    style={{ '--chip': s.accent || AREAS.find(a => a.id === f.area)?.accent }}
                    onClick={() => set('sub', f.sub === s.id ? null : s.id)}
                  >{s.label}</button>
                ))}
              </div>
            </div>
          )}

          <div className="field">
            <span>Priority (ABCDE)</span>
            <div className="chips">
              {PRIORITIES.map(p => (
                <button
                  key={p.id} type="button"
                  className={'chip prio' + (f.priority === p.id ? ' on' : '')}
                  onClick={() => set('priority', p.id)}
                  title={`${p.label} — ${p.hint}`}
                >{p.id}</button>
              ))}
            </div>
            <p className="hint">
              {PRIORITIES.find(p => p.id === f.priority)?.label} —{' '}
              {PRIORITIES.find(p => p.id === f.priority)?.hint}
            </p>
          </div>
        </>
      )}

      {isFixed ? (
        <label className="field">
          <span>Time</span>
          <input type="time" value={f.start || ''} onChange={e => set('start', e.target.value || null)} />
        </label>
      ) : (
        <div className="grid2">
          <label className="field">
            <span>Date</span>
            <input type="date" value={f.date || ''} onChange={e => set('date', e.target.value || null)} />
          </label>
          <label className="field">
            <span>Time</span>
            <input type="time" value={f.start || ''} onChange={e => set('start', e.target.value || null)} />
          </label>
        </div>
      )}

      {!isFixed && (
        <label className="field">
          <span>Repeat</span>
          <select value={f.repeat} onChange={e => set('repeat', e.target.value)}>
            <option value="none">Once</option>
            <option value="daily">Every day</option>
            <option value="weekdays">Weekdays</option>
            <option value="weekly">Weekly</option>
          </select>
        </label>
      )}

      <label className="check-row">
        <input
          type="checkbox" checked={!!f.remind && remindable}
          onChange={e => set('remind', e.target.checked)}
          disabled={!remindable}
        />
        <span>
          Remind me{' '}
          {!remindable && (
            <em className="hint-inline">
              {f.repeat && f.repeat !== 'none'
                ? '(needs a time)'
                : isFixed ? '(needs a time)' : '(needs a date and time)'}
            </em>
          )}
        </span>
      </label>
      {f.remind && remindable && (f.repeat !== 'none' || isFixed) && (
        <p className="hint">Alerts are scheduled a couple of weeks ahead and refill when you open the app.</p>
      )}

      <label className="field">
        <span>Notes</span>
        <textarea
          className="notes"
          value={f.notes}
          onChange={e => set('notes', e.target.value)}
          rows={4}
          placeholder={'Optional — press Enter for a new line.\n\nDetails, links, sub-steps…'}
        />
      </label>

      <div className="row-btns">
        <button className="btn primary" onClick={() => f.title.trim() && onSave(f)}>Save</button>
        <button className="btn ghost" onClick={onCancel}>Cancel</button>
        {onDelete && <button className="btn tiny danger" onClick={onDelete}>Delete</button>}
      </div>
    </div>
  );
}
