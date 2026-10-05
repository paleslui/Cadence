// modules/taskEvents/TaskEventsPanel.jsx — the Calendar's Events tab.
//
// The list of task events, and the editor in its place while one is open.
// It owns only UI state (which event is open, whether a save is under way, a
// line of feedback); every write goes through `actions`, which the Calendar
// binds to the store — so the whole tab renders, and can be checked, with
// nothing but data and a few functions handed in.
//
// What it draws is the RECONCILED state — the clock's decisions previewed,
// not just what storage holds — so a run whose plan ran out a minute ago
// already reads as ended here, before anything has written it down.
import { useState } from 'react';
import { reconcile, statusOf } from './model.js';
import { EventList } from './EventList.jsx';
import { EventEditor } from './EventEditor.jsx';

// What a refusal from the store means, in a sentence.
const REFUSALS = {
  'no-event': 'That event is gone — deleted on the other device?',
  running: 'It’s running now — end it first.',
  'once-at': 'That time has just passed — pick one still ahead.'
};

export function TaskEventsPanel({ events, runs, now = new Date(), initialEditing = null, actions }) {
  const [editing, setEditing] = useState(initialEditing);   // null | 'new' | event id
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  const live = (events || []).filter(e => e && !e.deleted);
  const view = reconcile(events || [], runs || [], now).runs;
  const event = editing && editing !== 'new' ? live.find(e => e.id === editing) || null : null;

  // One action at a time: a second tap on Save while the first is still
  // writing would otherwise create a second event.
  async function act(fn, done) {
    if (busy) return;
    setBusy(true);
    setNote('');
    try {
      const res = await fn();
      if (res && res.ok === false) setNote(REFUSALS[res.code] || 'That didn’t work.');
      else if (done) done(res);
    } catch {
      setNote('That didn’t work.');
    }
    setBusy(false);
  }

  // The event being edited went away under the editor (deleted on the other
  // device, and synced in): say so, and never turn the form into a new one.
  if (editing && editing !== 'new' && !event) {
    return (
      <section className="tev-panel">
        <div className="empty-state">
          This event was deleted, on this device or the other.<br />
          <span className="hint">Its past runs stay in the calendar.</span>
        </div>
        <button className="btn ghost wide" onClick={() => { setEditing(null); setNote(''); }}>Back to task events</button>
      </section>
    );
  }

  if (editing) {
    const running = !!event && view.some(r => !r.deleted && r.eventId === event.id && statusOf(r, now) === 'running');
    return (
      <section className="tev-panel">
        <div className="eyebrow">{event ? 'Edit task event' : 'New task event'}</div>
        <EventEditor
          key={editing}
          event={event}
          runs={view}
          now={now}
          running={running}
          busy={busy}
          onCancel={() => { setEditing(null); setNote(''); }}
          onSave={patch => act(() => actions.save(event ? event.id : null, patch), () => setEditing(null))}
          onDelete={event ? () => act(() => actions.remove(event.id), () => setEditing(null)) : null}
        />
        {note && <p className="hint warn">{note}</p>}
      </section>
    );
  }

  return (
    <section className="tev-panel">
      <EventList events={live} runs={view} now={now} onEdit={setEditing} onCreate={() => setEditing('new')} />
      {note && <p className="hint warn">{note}</p>}
    </section>
  );
}
