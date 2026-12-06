// modules/reminders/AlarmEditor.jsx — add or edit one alarm reminder.
//
// Presentational: it holds the draft (time, label, how it repeats) and hands a
// finished alarm back on save. Repeat is a set of weekdays (tap chips; "Every
// day" fills all seven); Once is a single date, after which the alarm disables
// itself. The wallpaper picker will live here later.
import { useState } from 'react';
import { DOW, WEEK_ORDER, alarmProblem, dateKey, newAlarm } from './model.js';

const PROBLEMS = {
  time: 'Pick a time.',
  when: 'Pick at least one weekday, or a date.',
  past: 'That date and time have already passed.'
};

export function AlarmEditor({ initial, onSave, onCancel, onDelete }) {
  const base = initial || newAlarm();
  const [label, setLabel] = useState(base.label || '');
  const [time, setTime] = useState(base.time || '09:00');
  const [mode, setMode] = useState(base.days && base.days.length ? 'repeat' : (base.date ? 'once' : 'repeat'));
  const [days, setDays] = useState(base.days && base.days.length ? [...base.days] : [1, 2, 3, 4, 5]);
  const [date, setDate] = useState(base.date || dateKey(new Date(Date.now() + 86400000)));

  const draft = {
    ...base,
    label: label.trim() || 'Reminder',
    time,
    days: mode === 'repeat' ? days : [],
    date: mode === 'once' ? date : null
  };
  const problem = alarmProblem(draft);

  function toggleDay(d) {
    setDays(prev => prev.includes(d) ? prev.filter(x => x !== d) : [...prev, d]);
  }
  const allOn = days.length === 7;

  return (
    <div className="module">
      <div className="eyebrow cal-edit-h" tabIndex={-1}>{initial ? 'Edit alarm' : 'New alarm'}</div>

      <div className="card">
        <label className="field">
          <span>Time</span>
          <input type="time" value={time} onChange={e => setTime(e.target.value)} />
        </label>
        <label className="field">
          <span>Label</span>
          <input value={label} onChange={e => setLabel(e.target.value)} placeholder="e.g. Measure customers" />
        </label>
      </div>

      <div className="seg-row">
        <button className={'seg' + (mode === 'repeat' ? ' on' : '')} onClick={() => setMode('repeat')}>Repeat</button>
        <button className={'seg' + (mode === 'once' ? ' on' : '')} onClick={() => setMode('once')}>Once</button>
      </div>

      {mode === 'repeat' ? (
        <div className="card">
          <div className="chips day-chips">
            {WEEK_ORDER.map(d => (
              <button key={d} className={'chip' + (days.includes(d) ? ' on' : '')} onClick={() => toggleDay(d)}>
                {DOW[d]}
              </button>
            ))}
          </div>
          <button className="btn ghost wide" onClick={() => setDays(allOn ? [] : [0, 1, 2, 3, 4, 5, 6])}>
            {allOn ? 'Clear all' : 'Every day'}
          </button>
        </div>
      ) : (
        <div className="card">
          <label className="field">
            <span>Date</span>
            <input type="date" value={date} min={dateKey()} onChange={e => setDate(e.target.value)} />
          </label>
          <p className="hint">Fires once, then turns itself off.</p>
        </div>
      )}

      {problem && <p className="hint warn">{PROBLEMS[problem] || 'That doesn’t work.'}</p>}

      <div className="row-btns">
        <button className="btn primary" disabled={!!problem} onClick={() => onSave(draft)}>Save</button>
        <button className="btn ghost" onClick={onCancel}>Cancel</button>
      </div>
      {onDelete && (
        <button className="btn ghost danger wide" style={{ marginTop: 10 }} onClick={onDelete}>Delete alarm</button>
      )}
    </div>
  );
}
