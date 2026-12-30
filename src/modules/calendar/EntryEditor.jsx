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
import { useEffect, useRef, useState } from 'react';
import { ActionSheet } from '../../components/ActionSheet.jsx';
import { AlarmClassPicker } from '../../components/AlarmClassPicker.jsx';
import { readAlarmImage } from '../../services/alarmImages.js';
import { AREAS, dayLabel, subsOf } from '../planner/model.js';
import {
  REMINDERS, dayKeyOf, draftOfEntry, entryDraftChanges, entryDraftProblem, entryPatchOf, isPastDay, isTimed,
  reminderAt, reminderLabel, timeLabel
} from './entries.js';

// A picked gallery File → a downscaled JPEG data URL (keeps the saved file
// small). The same preparation the alarms module uses for its wallpapers.
function downscale(file, max = 1280, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, w, h);
      try { resolve(c.toDataURL('image/jpeg', quality)); } catch (e) { reject(e); }
    };
    img.onerror = reject;
    img.src = url;
  });
}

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

  // The full-screen alarm's wallpaper: a device-local file, loaded here for a
  // preview and handed back on save as a payload the store resolves to a name.
  const [imageUrl, setImageUrl] = useState(null);     // preview (data URL)
  const [imageData, setImageData] = useState(null);   // a freshly picked JPEG, if any
  const [imageName] = useState(entry && entry.image ? entry.image : null); // the existing file
  const [removed, setRemoved] = useState(false);
  const [imgBusy, setImgBusy] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => {
    let alive = true;
    if (imageName) readAlarmImage(imageName).then(u => { if (alive && u) setImageUrl(u); }).catch(() => {});
    return () => { alive = false; };
  }, [imageName]);

  const imageChanged = !!imageData || (removed && !!imageName);

  async function onFile(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setImgBusy(true);
    try {
      const url = await downscale(file);
      setImageData(url); setImageUrl(url); setRemoved(false);
    } catch { /* ignore an unreadable image */ }
    setImgBusy(false);
  }
  function removeImage() {
    setImageData(null); setImageUrl(null); setRemoved(true);
    set({ image: null });
  }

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
    const image = { changed: imageChanged, data: imageData, name: imageName, removed };
    if (!entry || changed || imageChanged) onSave(changes, image); else onCancel();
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

            <div className="field">
              <span>Area · optional</span>
              <div className="chips">
                <button type="button" className={'chip' + (!d.area ? ' on' : '')} onClick={() => set({ area: null, sub: null })}>None</button>
                {AREAS.map(a => (
                  <button key={a.id} type="button" className={'chip' + (d.area === a.id ? ' on' : '')}
                    style={{ '--chip': a.accent }} onClick={() => set({ area: a.id, sub: null })}>{a.label}</button>
                ))}
              </div>
              {d.area && subsOf(d.area).length > 0 && (
                <div className="chips" style={{ marginTop: 6 }}>
                  {subsOf(d.area).map(s => (
                    <button key={s.id} type="button" className={'chip' + (d.sub === s.id ? ' on' : '')}
                      style={{ '--chip': s.accent || AREAS.find(a => a.id === d.area)?.accent }}
                      onClick={() => set({ sub: d.sub === s.id ? null : s.id })}>{s.label}</button>
                  ))}
                </div>
              )}
            </div>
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

        {timed && (
          <>
            <label className="check-row">
              <input type="checkbox" checked={!!d.fullscreen} onChange={e => set({ fullscreen: e.target.checked })} />
              <span>
                Full-screen alarm{' '}
                <em className="hint-inline">takes over the screen — swipe to answer</em>
              </span>
            </label>
            {d.fullscreen && (
              <>
                <p className="hint" style={{ marginTop: -4 }}>
                  {d.reminder === '' || d.reminder == null
                    ? 'Fires at the start, instead of a quiet notification. On this phone only.'
                    : 'Fires at the reminder time, instead of a quiet notification. On this phone only.'}
                </p>
                <div className="card alarm-bg-card">
                  {imageUrl
                    ? <div className="alarm-bg-preview" style={{ backgroundImage: `url(${imageUrl})` }} />
                    : <div className="alarm-bg-preview empty">No image — the alarm uses the dark Cadence look.</div>}
                  <div className="row-btns">
                    <button type="button" className="btn ghost" disabled={imgBusy} onClick={() => fileRef.current?.click()}>
                      {imgBusy ? 'Loading…' : (imageUrl ? 'Change image' : 'Choose from gallery')}
                    </button>
                    {imageUrl && <button type="button" className="btn ghost danger" onClick={removeImage}>Remove</button>}
                  </div>
                  <p className="hint">A background for this alarm, frosted like glass. Stays on this phone.</p>
                  <input ref={fileRef} type="file" accept="image/*" onChange={onFile} style={{ display: 'none' }} />
                </div>
                <AlarmClassPicker value={d.cls} onChange={c => set({ cls: c })} heading={false} />
              </>
            )}
            {d.endTime && (
              <label className="check-row">
                <input type="checkbox" checked={!!d.endRemind} onChange={e => set({ endRemind: e.target.checked })} />
                <span>
                  Remind at end{' '}
                  <em className="hint-inline">a quiet notification when {d.endTime} arrives</em>
                </span>
              </label>
            )}
          </>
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
