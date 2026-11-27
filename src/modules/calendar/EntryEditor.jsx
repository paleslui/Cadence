// modules/calendar/EntryEditor.jsx — create or edit one of the calendar's own
// entries, on any day: today, next year, or one long past.
//
// Presentational: it holds the form as a draft (entries.js, draftOfEntry) and
// hands back only what changed on save — storage and reminders are the
// store's business. That split is what lets every state of the form be
// rendered and checked without a device.
//
// The form reads top to bottom as the thing itself: what it is (an event or a
// note), what it is called, which day — changing the day moves it — and, for
// an event, when on that day, where, and whether to be reminded. Under it one
// line answers what saving would make of it, in words, or what stands in the
// way. The header says what KIND of record this is, so a calendar entry is
// never mistaken for a planner task (the calendar edits those too, in the
// planner's own form — PlannerItemEdit).
import { useState } from 'react';
import { ActionSheet } from '../../components/ActionSheet.jsx';
import { dayLabel } from '../planner/model.js';
import {
  REMINDERS, dayKeyOf, draftOfEntry, entryDraftChanges, entryDraftProblem, entryPatchOf, isPastDay, isTimed,
  reminderAt, reminderLabel, timeLabel
} from './entries.js';

const PROBLEMS = {
  title: 'Give it a name.',
  date: 'Pick a day.',
  'time-needed': 'Pick a start time — or make it all day.',
  time: 'That start isn’t a time.',
  'end-time': 'That end isn’t a time.',
  'end-before-start': 'It can’t end before it starts.',
  'end-without-time': 'An end needs a start.',
  'note-time': 'A note has no time of day.',
  'all-day-time': 'All day has no time of day.',
  reminder: 'A reminder from the start up to four weeks before.',
  'no-entry': 'That entry is gone — deleted on the other device?',
  kind: 'Pick Event or Note.'
};

const pad = n => String(n).padStart(2, '0');
const clock = ms => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

function Seg({ value, options, onChange, label }) {
  return (
    <div className="tev-segs cal-segs" role="group" aria-label={label}>
      {options.map(o => (
        <button key={o.id} type="button"
          className={'seg' + (value === o.id ? ' on' : '')}
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}>{o.label}</button>
      ))}
    </div>
  );
}

// What saving would make of the draft, in one line: the day, the time, the
// reminder — and the two things worth knowing before saving: that the day
// has passed (it saves all the same), and that a reminder's moment has gone
// (so no alarm will be set for it).
function answerOf(d, now) {
  const patch = entryPatchOf(d);
  const day = dayLabel(patch.date);
  const parts = [day.charAt(0).toUpperCase() + day.slice(1)];
  parts.push(patch.kind === 'note' ? 'a note, no time' : isTimed(patch) ? timeLabel(patch) : 'all day');
  let tail = null;
  const at = reminderAt({ ...patch, deleted: false });
  if (at != null) {
    const on = dayKeyOf(new Date(at));
    if (at <= now.getTime()) tail = 'its reminder’s time has passed, so no alarm will go off';
    else parts.push(`reminder ${on === patch.date ? '' : dayLabel(on) + ' '}${clock(at)}`);
  }
  if (isPastDay(patch.date, now)) tail = 'a day that has passed; it changes all the same' + (tail ? `, and ${tail}` : '');
  return parts.join(' · ') + (tail ? ` — ${tail}.` : '');
}

export function EntryEditor({
  entry = null, date = null, kind = 'event', now = new Date(), busy = false, refusal = null,
  onSave, onCancel, onDelete = null
}) {
  const [base] = useState(() => (entry ? draftOfEntry(entry) : null));
  const [d, setD] = useState(() => draftOfEntry(entry, { date, kind, now }));
  const [tried, setTried] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const set = patch => setD(prev => ({ ...prev, ...patch }));

  const problem = entryDraftProblem(d);
  const changes = entryDraftChanges(base, d);
  const changed = Object.keys(changes).length > 0;
  const isEvent = d.kind === 'event';
  const timed = isEvent && !d.allDay;
  const shown = tried && problem ? problem : null;
  const invalid = field => (shown && field.includes(shown) ? true : undefined);
  // a reminder stored with a value the list doesn't offer is offered too
  const reminders = [...REMINDERS];
  if (d.reminder !== '' && !reminders.includes(Number(d.reminder))) reminders.push(Number(d.reminder));

  function save() {
    if (busy) return;
    setTried(true);
    if (problem) return;
    if (!entry || changed) onSave(changes); else onCancel();
  }

  const title = entry ? 'Calendar entry' : 'New calendar entry';
  return (
    <section className="cal-edit is-entry">
      <div className="cal-edit-h" tabIndex={-1}>
        <span className="cal-edit-kind"><span className="cal-mark" aria-hidden="true" />{title}</span>
        <span className="cal-edit-where">{d.date ? dayLabel(d.date) : ''}</span>
      </div>
      <p className="hint cal-edit-what">Lives in the calendar only — it is on no planner list.</p>

      <div className="card tev-form cal-form">
        <div className="field">
          <span>Kind</span>
          <Seg label="Kind" value={d.kind} onChange={k => set({ kind: k })}
            options={[{ id: 'event', label: 'Event' }, { id: 'note', label: 'Note' }]} />
        </div>

        <label className="field">
          <span>Title</span>
          <input value={d.title} onChange={e => set({ title: e.target.value })}
            placeholder={isEvent ? 'e.g. Dentist' : 'e.g. Bins out'} autoFocus={!entry}
            aria-invalid={invalid(['title'])} aria-describedby={shown === 'title' ? 'cal-answer' : undefined} />
        </label>

        <label className="field">
          <span>Day</span>
          <input type="date" value={d.date} onChange={e => set({ date: e.target.value })}
            aria-invalid={invalid(['date'])} />
        </label>

        {isEvent && (
          <>
            <div className="field">
              <span>When</span>
              <Seg label="When" value={d.allDay ? 'allday' : 'timed'} onChange={v => set({ allDay: v === 'allday' })}
                options={[{ id: 'timed', label: 'At a time' }, { id: 'allday', label: 'All day' }]} />
            </div>

            {timed && (
              <div className="grid2">
                <label className="field">
                  <span>Starts</span>
                  <input type="time" value={d.time} onChange={e => set({ time: e.target.value })}
                    aria-invalid={invalid(['time-needed', 'time', 'end-before-start'])} />
                </label>
                <label className="field">
                  <span>Ends · optional</span>
                  <input type="time" value={d.endTime} onChange={e => set({ endTime: e.target.value })}
                    aria-invalid={invalid(['end-time', 'end-before-start'])} />
                </label>
              </div>
            )}

            <label className="field">
              <span>Where · optional</span>
              <input value={d.location} onChange={e => set({ location: e.target.value })} placeholder="A place, an address, a link" />
            </label>
          </>
        )}

        <label className="field">
          <span>Note · optional</span>
          <textarea className="notes cal-note" rows={3} value={d.note} onChange={e => set({ note: e.target.value })}
            placeholder={isEvent ? 'Anything to bring or remember' : 'What it is about'} />
        </label>

        {timed && (
          <label className="field">
            <span>Reminder</span>
            <select value={d.reminder} onChange={e => set({ reminder: e.target.value })} aria-invalid={invalid(['reminder'])}>
              {reminders.map(m => (
                <option key={String(m)} value={m == null ? '' : String(m)}>{reminderLabel(m)}</option>
              ))}
            </select>
          </label>
        )}

        <p id="cal-answer" className={'tev-next cal-next' + (shown || refusal ? ' warn' : '')} aria-live="polite">
          {refusal ? (PROBLEMS[refusal] || 'That didn’t work.')
            : shown ? PROBLEMS[shown]
              : problem === 'title' ? 'Give it a name to save it.'
                : problem ? PROBLEMS[problem] || ''
                  : answerOf(d, now)}
        </p>
      </div>

      <div className="row-btns tev-actions cal-actions">
        <button className="btn primary" disabled={busy} onClick={save}>{entry ? 'Save' : 'Add'}</button>
        <button className="btn ghost" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>

      {entry && onDelete && (
        <div className="tev-danger cal-danger">
          <button className="btn tiny danger" disabled={busy} onClick={() => setConfirm(true)}>Delete entry</button>
        </div>
      )}

      {confirm && entry && (
        <ActionSheet
          title={`Delete “${entry.title || 'this entry'}”?`}
          subtitle={dayLabel(entry.date)}
          onClose={() => setConfirm(false)}
          actions={[{
            id: 'delete', label: 'Delete', danger: true,
            hint: 'Removes it everywhere, on both devices — its reminder too',
            run: async () => onDelete()
          }]}
        />
      )}
    </section>
  );
}
