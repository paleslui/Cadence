// modules/taskEvents/RunEditor.jsx — correct a finished run's start and end.
//
// History is normally read-only: a run that was started is the record of
// something that happened. But a forgotten or mistimed stop is a WRONG record,
// and this is the one place it is put right — for a run that has ENDED, on any
// past day, reached by tapping it in the calendar. It writes through the
// model's override (editTaskRun → editRun): a last-write-wins correction that
// survives sync, with the phase facts left untouched beneath it. Running and
// waiting runs aren't edited here — they are started, extended and ended from
// the Events tab, where a live time still has meaning.
//
// Presentational: handed the run, its title, the clock and a writer, it holds
// the two typed times and shows why the save would be refused (editProblem, the
// same check the store runs), and never touches storage itself — so it renders
// and can be checked with nothing but data and a function.
import { useState } from 'react';
import { editProblem } from './model.js';
import { localInputOf } from './labels.js';

const PROBLEMS = {
  'not-editable': 'This run can’t be edited.',
  'not-ended': 'It hasn’t ended yet — end it from the event first.',
  'bad-start': 'Pick a start date and time.',
  'bad-time': 'Pick an end date and time.',
  'before-start': 'The end is at or before the start.',
  'in-future': 'That hasn’t happened yet.',
  'no-run': 'That run is gone — deleted on the other device?'
};

// A datetime-local field's value → an ISO instant, or null if it isn't one.
// The value is a local wall time; new Date() reads it on the device's own
// clock, the same one the run's times were written on.
const isoOf = v => {
  const ms = v ? new Date(v).getTime() : NaN;
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
};

export function RunEditor({ run, title, now = new Date(), busy = false, refusal = null, onSave, onCancel }) {
  const [startInput, setStartInput] = useState(() => localInputOf(run.startedAt));
  const [endInput, setEndInput] = useState(() => localInputOf(run.endedAt || run.plannedEnd || now));
  const startedAt = isoOf(startInput);
  const endedAt = isoOf(endInput);
  const problem = editProblem(run, { startedAt, endedAt }, now);
  const max = localInputOf(now);
  const msg = refusal ? (PROBLEMS[refusal] || 'That didn’t work.')
    : problem ? (PROBLEMS[problem] || 'That time doesn’t work.') : '';

  return (
    <section className="cal-edit tev-run-edit">
      <div className="eyebrow cal-edit-h" tabIndex={-1}>Edit run</div>
      <p className="tev-run-edit-title">{title}</p>

      <label className="field">
        <span>Started</span>
        <input type="datetime-local" value={startInput} max={max}
          onChange={e => setStartInput(e.target.value)} />
      </label>
      <label className="field">
        <span>Ended</span>
        <input type="datetime-local" value={endInput} max={max}
          min={startInput || undefined}
          onChange={e => setEndInput(e.target.value)} />
      </label>

      <p className="hint">
        Put in the real start and end — a forgotten stop otherwise stretches the
        event. This corrects just this run, on both devices.
      </p>
      <p className="hint warn" aria-live="polite">{msg}</p>

      <div className="row-btns">
        <button className="btn primary" disabled={busy || !!problem}
          onClick={() => onSave({ startedAt, endedAt })}>Save</button>
        <button className="btn ghost" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </section>
  );
}
