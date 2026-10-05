// modules/taskEvents/RunCard.jsx — one run, and the buttons that move it on.
//
// Presentational. Three states, three sets of controls:
//
//   announced  Start · Skip            ("ready since 09:00", or "comes round …"
//                                       for one still ahead, which starts early)
//   running    End · Extend            ("running since 09:12 · planned end 11:12")
//   extended   End…                    ("running since 09:12 · extended")
//
// Ending an extended run is the one place a time is typed: the run has no
// plan left to end at, and the moment you happen to press the button may be
// hours after you actually stopped. The field starts at now and can go back as
// far as the start, never before it and never ahead — so a forgotten stop
// doesn't quietly stretch the event.
import { useState } from 'react';
import { endProblem, statusOf, toMs } from './model.js';
import { localInputOf, whenLabel } from './labels.js';

const END_PROBLEMS = {
  'before-start': 'That’s before it started.',
  'in-future': 'That hasn’t happened yet.',
  'bad-time': 'Pick a date and time.',
  'not-running': 'It has already ended.',
  gap: 'That time didn’t happen — the clocks went forward over it.'
};

// `initialEnding` / `initialWhen` open the end-time form already filled in —
// for rendering that state without a tap.
export function RunCard({
  run, title, now = new Date(), busy = false, onStart, onSkip, onEnd, onExtend,
  initialEnding = false, initialWhen = null
}) {
  const status = statusOf(run, now);
  const [ending, setEnding] = useState(initialEnding);
  const [returned, setReturned] = useState(false);       // back from the form: focus goes to End…
  // null until the person edits it: the field shows NOW — the screen's clock,
  // as it moves — not the moment this card first appeared, which could be
  // hours ago (the card lives from announcement to end) and would end the run
  // that early with one tap.
  const [when, setWhen] = useState(initialWhen);
  const shown = when ?? localInputOf(now);
  const due = status === 'announced' && toMs(run.announcedAt) <= toMs(now);
  const titleId = 'tev-run-' + run.id.replace(/[^a-zA-Z0-9_-]/g, '_');

  if (status === 'announced') {
    return (
      <div className={'tev-run is-announced' + (due ? ' is-due' : '')} role="group" aria-labelledby={titleId}>
        <div className="tev-run-head">
          <span className="tev-run-title" id={titleId}>{title}</span>
          <span className="tev-run-when">{due ? `ready since ${whenLabel(run.announcedAt, now)}` : `comes round ${whenLabel(run.announcedAt, now)}`}</span>
        </div>
        <div className="row-btns">
          <button className="btn primary" disabled={busy} onClick={onStart}>{due ? 'Start' : 'Start early'}</button>
          <button className="btn ghost" disabled={busy} onClick={onSkip}>Skip</button>
        </div>
      </div>
    );
  }

  if (status !== 'running') return null;

  const extended = !!run.extended;
  // The field holds minutes; the start has seconds. Picking the start's own
  // minute means "when it started", not a moment before it.
  const start = toMs(run.startedAt);
  const atStart = ms => (ms < start && ms > start - 60000 ? start : ms);
  const typed = (() => {
    // Untouched, it is now — taken as an instant, not read back from the
    // field's text, which in the repeated autumn hour names two moments.
    if (when == null) return new Date(atStart(Math.floor(toMs(now) / 60000) * 60000)).toISOString();
    const first = new Date(when).getTime();
    // A wall time the spring gap skipped doesn't exist; read as it stands it
    // would slide an hour on and be refused as "still to come".
    if (Number.isNaN(first) || localInputOf(first) !== when) return null;
    // A wall time in the repeated hour is both passes: take the earliest that
    // fits the run — it can't have ended before it began, nor after now, and
    // of two that fit, the earlier stretches it least.
    const both = localInputOf(first + 3600000) === when ? [first, first + 3600000] : [first];
    const fits = both.map(atStart).find(ms => ms >= start && ms <= toMs(now));
    return new Date(fits ?? atStart(first)).toISOString();
  })();
  const skipped = when != null && typed == null && !Number.isNaN(new Date(when).getTime());
  const problem = extended && ending ? (skipped ? 'gap' : endProblem(run, typed, 'extended-manual', now)) : null;

  return (
    <div className={'tev-run is-running' + (extended ? ' is-extended' : '')} role="group" aria-labelledby={titleId}>
      <div className="tev-run-head">
        <span className="tev-run-title" id={titleId}>{title}</span>
        <span className="tev-run-when">
          running since {whenLabel(run.startedAt, now)}
          {extended ? ' · extended, no planned end' : ` · planned end ${whenLabel(run.plannedEnd, now)}`}
        </span>
      </div>

      {extended && ending ? (
        <div className="tev-endform">
          <label className="field">
            <span>Ended at</span>
            <input type="datetime-local" value={shown} autoFocus={!initialEnding}
              min={localInputOf(run.startedAt)} max={localInputOf(now)}
              onChange={e => setWhen(e.target.value)}
              aria-invalid={problem ? true : undefined}
              aria-describedby={titleId + '-why' + (problem ? ' ' + titleId + '-problem' : '')} />
          </label>
          <p className="hint" id={titleId + '-why'}>
            When did you actually stop? Put in the real time, so a forgotten
            stop doesn’t stretch the event.
          </p>
          <p className="hint warn" id={titleId + '-problem'} aria-live="polite">
            {problem ? END_PROBLEMS[problem] || 'That time doesn’t work.' : ''}
          </p>
          <div className="row-btns">
            <button className="btn primary" disabled={busy || !!problem} onClick={() => onEnd(typed)}>End then</button>
            <button className="btn ghost" disabled={busy} onClick={() => { setEnding(false); setWhen(null); setReturned(true); }}>Not yet</button>
          </div>
        </div>
      ) : (
        <div className="row-btns">
          <button className="btn primary" disabled={busy} autoFocus={returned}
            onClick={() => (extended ? setEnding(true) : onEnd(null))}>{extended ? 'End…' : 'End now'}</button>
          {!extended && <button className="btn ghost" disabled={busy} onClick={onExtend}>Extend</button>}
        </div>
      )}
    </div>
  );
}
