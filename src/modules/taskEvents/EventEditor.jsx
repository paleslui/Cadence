// modules/taskEvents/EventEditor.jsx — create or edit one task event.
//
// Presentational: it holds the form as a draft (model.js, draftOf) and hands
// back only what changed on save — storage, alarms and the next announcement
// are the store's business. That split is what lets every toggle position be
// rendered and checked without a device.
//
// The form reads as one sentence, top to bottom: what it is called, when it
// comes round (once, or every N months / weeks / days, on the first or last
// day, at a time, from a day), and how long it runs once started. Under it,
// the answer the whole form is for — what the event is waiting on, or when it
// will next be announced — read from the same place the list reads it from
// (upcomingOf), so the two can never disagree.
import { useRef, useState } from 'react';
import { ActionSheet } from '../../components/ActionSheet.jsx';
import {
  deviceZone, draftChanges, draftOf, draftProblem, reconcile, scheduleOfDraft, startsOnOf, upcomingOf
} from './model.js';
import { whenLabel } from './labels.js';

const EVERY = [
  { id: 'month', one: 'Month', many: 'Months' },
  { id: 'week', one: 'Week', many: 'Weeks' },
  { id: 'day', one: 'Day', many: 'Days' }
];
// Short enough to share a row at phone width; "of the month" is what the
// Months toggle right above already says.
const ANCHOR_WORDS = {
  month: { start: 'First day', end: 'Last day' },
  week: { start: 'Monday', end: 'Sunday' }
};
const PROBLEMS = {
  title: 'Give it a name.',
  'once-at': 'Pick a time that’s still ahead.',
  n: '“Every” takes a whole number from 1 to 99.',
  time: 'Pick a time of day.',
  'starts-on': 'That start date isn’t a date.',
  duration: 'A duration from a minute up to ten years.'
};

// 'Europe/Zurich' → 'Zurich', 'America/New_York' → 'New York'.
const zoneName = tz => (tz || '').split('/').pop().replace(/_/g, ' ');

function Seg({ value, options, onChange, label }) {
  return (
    <div className="tev-segs" role="group" aria-label={label}>
      {options.map(o => (
        <button key={o.id} type="button"
          className={'seg' + (value === o.id ? ' on' : '')}
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}>{o.label}</button>
      ))}
    </div>
  );
}

// The answer line: what the event is waiting on, in words. Its times are
// this device's; `zone` names them when the schedule's own fields above are
// in another zone, so one card never shows two clocks unlabelled.
function upcomingText(up, now, zone = null) {
  const at = x => <><strong>{whenLabel(x, now)}</strong>{zone ? ` ${zone} time` : ''}</>;
  if (up.kind === 'running') {
    const owed = up.next && new Date(up.next) <= now;
    return <>Running since {at(up.since)}{up.run.extended ? ' (extended)' : ''}
      {up.next ? (owed ? ' · the next one is owed when it ends' : <> · then {at(up.next)}</>) : null}</>;
  }
  if (up.kind === 'waiting') return <>Came round {at(up.since)} — ready to start</>;
  if (up.kind === 'next') return <>Next: {at(up.at)}</>;
  return 'Nothing ahead on this schedule.';
}

export function EventEditor({
  event = null, runs = [], now = new Date(), running = false, busy = false, onSave, onCancel, onDelete
}) {
  const [base] = useState(() => (event ? draftOf(event, now) : null));
  const [d, setD] = useState(() => draftOf(event, now));
  const [startTouched, setStartTouched] = useState(false);
  const [tried, setTried] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const set = patch => setD(prev => ({ ...prev, ...patch }));
  const atRef = useRef(null);

  const recurring = d.kind === 'recurring';
  const here = deviceZone();
  const zoneElsewhere = recurring && !!d.tz && !!here && d.tz !== here;
  // The start date, by startsOnOf's rule — and what is shown is what is saved.
  const shownStart = startsOnOf(base, d, startTouched, now);
  const scheduleOk = recurring && !!shownStart;
  const final = recurring ? { ...d, startsOn: shownStart } : d;

  const problem = draftProblem(final, now, base);
  const changes = draftChanges(base, final);
  const changed = Object.keys(changes).length > 0;

  // The answer line: the event as it would be after saving, against its runs.
  // A changed schedule starts afresh from now (that is what saving does), and
  // its old announcement is replaced — so it is read without that one.
  let answer = null;
  if (!(recurring ? !scheduleOk : problem === 'once-at')) {
    const scheduleChanged = !base || 'schedule' in changes;
    const shell = {
      ...(event || { id: '__new__', createdAt: now.toISOString() }),
      schedule: scheduleOfDraft(final),
      ...(scheduleChanged ? { fieldAt: { ...((event && event.fieldAt) || {}), schedule: now.toISOString() } } : {})
    };
    const mine = r => r && r.eventId === shell.id;
    const seen = (runs || []).filter(r => mine(r) && (!scheduleChanged || r.startedAt || r.endedAt));
    // Read through reconcile's preview whatever we were handed: an occurrence
    // that has already come round is waiting, not "next".
    answer = upcomingText(upcomingOf(shell, reconcile([shell], seen, now).runs, now), now, zoneElsewhere ? zoneName(here) : null);
  }

  function save() {
    if (busy) return;
    setTried(true);
    // Checked again on a clock read now, not the screen's (which can be 20 s
    // old): a one-off set for this very minute must not slip into the past
    // between the check and the save.
    if (draftProblem(final, new Date(), base)) return;
    if (!event || changed) onSave(changes); else onCancel();
  }

  return (
    <div className="tev-editor">
      <div className="card tev-form">
        <label className="field">
          <span>Title</span>
          <input value={d.title} onChange={e => set({ title: e.target.value })}
            placeholder="e.g. Monthly bookkeeping" autoFocus={!event}
            aria-invalid={tried && problem === 'title' ? true : undefined}
            aria-describedby={tried && problem === 'title' ? 'tev-answer' : undefined} />
        </label>

        <div className="field">
          <span>Comes round</span>
          <Seg label="Comes round" value={d.kind} onChange={kind => set({ kind })}
            options={[{ id: 'once', label: 'Once' }, { id: 'recurring', label: 'Recurring' }]} />
        </div>

        {recurring ? (
          <>
            <div className="field">
              <span>Every</span>
              <div className="tev-every">
                <input type="number" inputMode="numeric" min="1" max="99" step="1"
                  className="tev-n" value={d.n} aria-label="Every"
                  onChange={e => set({ n: e.target.value })} />
                <Seg label="Every" value={d.every} onChange={every => set({ every })}
                  options={EVERY.map(u => ({ id: u.id, label: Number(d.n) === 1 ? u.one : u.many }))} />
              </div>
            </div>

            {d.every !== 'day' && (
              <div className="field">
                <span>On</span>
                <Seg label="On" value={d.anchor} onChange={anchor => set({ anchor })}
                  options={[
                    { id: 'start', label: ANCHOR_WORDS[d.every].start },
                    { id: 'end', label: ANCHOR_WORDS[d.every].end }
                  ]} />
              </div>
            )}

            {/* A schedule keeps the zone it was set up in (so every device names
                the same instant); say so when this device is somewhere else,
                and offer to move it here. */}
            {zoneElsewhere && (
              <p className="hint tev-zone">
                At and Starting are {zoneName(d.tz)} time, where it was set up.{' '}
                {/* the hint goes once it is answered — focus moves on to the
                    time it was about, rather than falling off the page */}
                <button type="button" className="btn tiny" onClick={() => { set({ tz: here }); atRef.current?.focus(); }}>
                  Use {zoneName(here)}
                </button>
              </p>
            )}

            <div className="grid2">
              <label className="field">
                <span>At</span>
                <input type="time" ref={atRef} value={d.time} onChange={e => set({ time: e.target.value })} />
              </label>
              <label className="field">
                <span>Starting</span>
                <input type="date" value={shownStart}
                  onChange={e => { setStartTouched(!!e.target.value); set({ startsOn: e.target.value }); }} />
              </label>
            </div>
          </>
        ) : (
          <label className="field">
            <span>On</span>
            <input type="datetime-local" value={d.at} onChange={e => set({ at: e.target.value })} />
          </label>
        )}

        <div className="field">
          <span>Runs for</span>
          <div className="tev-every">
            <input type="number" inputMode="decimal" min="0" step="any" className="tev-n"
              value={d.value} aria-label="Runs for" onChange={e => set({ value: e.target.value })} />
            <Seg label="Runs for, in" value={d.unit} onChange={unit => set({ unit })}
              options={[{ id: 'hours', label: 'Hours' }, { id: 'days', label: 'Days' }]} />
          </div>
        </div>

        <p id="tev-answer" className={'tev-next' + (problem && tried ? ' warn' : '')} aria-live="polite">
          {problem && tried ? PROBLEMS[problem] : answer || PROBLEMS[problem] || 'Fill it in to see when it comes round.'}
        </p>
      </div>

      <div className="row-btns tev-actions">
        <button className="btn primary" disabled={busy} onClick={save}>{event ? 'Save' : 'Create'}</button>
        <button className="btn ghost" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>

      {event && onDelete && (
        <div className="tev-danger">
          <button className="btn tiny danger" disabled={running || busy} onClick={() => setConfirm(true)}>Delete event</button>
          {running && <p className="hint">Can’t delete while it’s running.</p>}
        </div>
      )}

      {confirm && event && (
        <ActionSheet
          title={`Delete “${event.title || 'this event'}”?`}
          subtitle="Its next announcement goes too"
          onClose={() => setConfirm(false)}
          actions={[{
            id: 'delete', label: 'Delete', danger: true,
            hint: 'Past runs are kept',
            run: async () => onDelete()
          }]}
        />
      )}
    </div>
  );
}
