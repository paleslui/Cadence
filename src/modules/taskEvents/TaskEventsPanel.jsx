// modules/taskEvents/TaskEventsPanel.jsx — the Calendar's Events tab.
//
// Two things, top to bottom: NOW — every run that is going or waiting for an
// answer, each with the buttons that move it on (RunCard) — and the list of
// task events, which opens the editor in its place. An event open in the
// editor shows its own open run above the form: that is where an upcoming one
// can be started early, or skipped.
//
// It owns only UI state (which event is open, whether an action is under way,
// a line of feedback); every write goes through `actions`, which the Calendar
// binds to the store — so the whole tab renders, and can be checked, with
// nothing but data and a few functions handed in.
//
// What it draws is the RECONCILED state — the clock's decisions previewed,
// not just what storage holds — so a run whose plan ran out a minute ago
// already reads as ended here, before anything has written it down.
import { useEffect, useRef, useState } from 'react';
import { reconcile, statusOf, toMs } from './model.js';
import { EventList } from './EventList.jsx';
import { EventEditor } from './EventEditor.jsx';
import { RunCard } from './RunCard.jsx';
import { titleFor, whenLabel } from './labels.js';

// What a refusal from the store means, in a sentence.
const REFUSALS = {
  'no-event': 'That event is gone — deleted on the other device?',
  'no-run': 'That run is gone — answered on the other device?',
  'not-announced': 'It was already started or answered.',
  'not-running': 'It had already ended.',
  running: 'It’s running now — end it first.',
  'once-at': 'That time has just passed — pick one still ahead.',
  'before-start': 'That’s before it started.',
  'in-future': 'That hasn’t happened yet.',
  'bad-time': 'Pick a date and time.',
  'bad-duration': 'Its duration doesn’t work — edit the event.'
};

// `focus` ({ id, n }, a fresh object per request) asks from outside for an
// event to be opened — a run tapped in the calendar. It is applied while
// rendering, and never over an editor already open: a half-filled draft is
// not thrown away by a tap somewhere else.
export function TaskEventsPanel({ events, runs, now = new Date(), initialEditing = null, focus = null, actions }) {
  const [editing, setEditing] = useState(() => initialEditing ?? (focus && focus.id) ?? null);   // null | 'new' | event id
  const [askedFocus, setAskedFocus] = useState(focus);
  // Where keyboard (and TalkBack) focus goes when what held it goes away — a
  // card that remounts as its run moves on, the list swapped for the editor
  // and back. Set where that happens; applied after the render in which focus
  // was actually lost, and only then: focus somewhere else is somebody's own.
  const panelRef = useRef(null);
  const landing = useRef(null);                             // { sel, fallback, until }
  const landOn = (sel, fallback = null) => { landing.current = { sel, fallback, until: Date.now() + 3000 }; };
  useEffect(() => {
    const l = landing.current;
    if (!l) return;
    if (Date.now() > l.until) { landing.current = null; return; }
    const active = document.activeElement;
    if (active && active !== document.body) return;
    const root = panelRef.current;
    const el = root && (root.querySelector(l.sel) || (l.fallback && root.querySelector(l.fallback)));
    if (el) { el.focus(); landing.current = null; }
  });
  if (focus !== askedFocus) {
    setAskedFocus(focus);
    if (focus && focus.id && !editing) { setEditing(focus.id); landOn('.tev-edit-h'); }
  }
  const [busy, setBusy] = useState(false);
  // A line of feedback, shown next to what it is about: a run card's under
  // the cards, the editor's under its buttons.
  const [note, setNote] = useState(null);                   // { text, warn, at: 'card' | 'form' }

  const live = (events || []).filter(e => e && !e.deleted);
  const liveIds = new Set(live.map(e => e.id));
  const view = reconcile(events || [], runs || [], now).runs;
  const event = editing && editing !== 'new' ? live.find(e => e.id === editing) || null : null;

  // One action at a time: a second tap while the first is still writing
  // would otherwise create a second event, or end a run twice.
  // The buttons stay held a moment after a write lands: a card changes under
  // the finger — Start becomes End now in the same place — and the second tap
  // of an impatient double tap must not end the run it just started.
  async function act(fn, done, at = 'card', refusals = {}) {
    if (busy) return;
    setBusy(true);
    setNote(null);
    // a card's button goes (or its card remounts) as the run moves on: land
    // on the line that says what happened
    if (at === 'card') landOn('.tev-note-card');
    try {
      const res = await fn();
      if (res && res.ok === false) setNote({ text: refusals[res.code] || REFUSALS[res.code] || 'That didn’t work.', warn: true, at });
      else if (done) done(res);
    } catch {
      setNote({ text: 'That didn’t work.', warn: true, at });
    }
    setTimeout(() => setBusy(false), 600);
  }
  // A success line says what just happened — and then goes quiet, before it
  // can read as the state of a run that has since moved on. Its words go but
  // its room stays until the next thing somebody does: a list that jumped up
  // by itself would move a row out from under the finger. Warnings stay.
  const say = text => () => {
    const n = { text, warn: false, at: 'card' };
    setNote(n);
    setTimeout(() => setNote(cur => (cur === n ? { ...n, stale: true } : cur)), 6000);
  };
  const kindOf = run => ((events || []).find(e => e && e.id === run.eventId) || {}).schedule?.kind;

  // One run's card, wired to the store.
  const card = run => (
    <RunCard
      // a card per state: when Start turns into End now, keyboard focus must
      // not ride along onto the new button
      key={run.id + ':' + statusOf(run, now)}
      run={run}
      title={titleFor(events, run)}
      now={now}
      busy={busy}
      onStart={() => act(() => actions.start(run.id),
        res => say(`Started — planned end ${whenLabel(res.result.plannedEnd, new Date())}.`)())}
      onSkip={() => act(() => actions.skip(run.id),
        say(kindOf(run) === 'recurring' ? 'Skipped — the next one will be announced.' : 'Skipped.'))}
      onExtend={() => act(() => actions.extend(run.id), say('Extended — it runs until you end it.'))}
      onEnd={when => act(() => actions.end(run.id, when), say('Ended.'), 'card',
        // End now on a run the other device extended meanwhile: it needs a time
        when ? {} : { 'bad-time': 'It was extended on the other device — end it with the time you stopped.' })}
    />
  );
  // Always there, empty or not: a live region is only announced reliably when
  // its text changes, not when it appears with the text already in it.
  const noteAt = at => {
    const mine = note && note.at === at ? note : null;
    return (
      <p className={(mine && mine.warn ? 'hint warn' : 'statusline') + ' tev-note tev-note-' + at + (mine && mine.stale ? ' is-stale' : '')}
        role="status" tabIndex={-1}>{mine ? mine.text : ''}</p>
    );
  };
  const closeEditor = () => { setEditing(null); setNote(null); };

  // The event being edited went away under the editor (deleted on the other
  // device, and synced in): say so, and never turn the form into a new one.
  if (editing && editing !== 'new' && !event) {
    return (
      <section className="tev-panel" ref={panelRef}>
        <div className="empty-state">
          This event was deleted, on this device or the other.<br />
          <span className="hint">Its past runs stay in the calendar.</span>
        </div>
        <button className="btn ghost wide" onClick={() => { closeEditor(); landOn('.tev-list-h'); }}>Back to task events</button>
      </section>
    );
  }

  if (editing) {
    const own = event
      ? view.find(r => !r.deleted && r.eventId === event.id && !r.endedAt && statusOf(r, now) !== 'ended')
      : null;
    const running = !!own && statusOf(own, now) === 'running';
    const back = () => landOn(event ? `[data-event="${event.id}"]` : '.tev-new', '.tev-list-h');
    return (
      <section className="tev-panel" ref={panelRef}>
        {own && (
          <section className="tev-now">
            <div className="eyebrow">{running ? 'Going now' : toMs(own.announcedAt) <= toMs(now) ? 'Ready to start' : 'Coming up'}</div>
            {card(own)}
          </section>
        )}
        {noteAt('card')}
        <div className="eyebrow tev-edit-h" tabIndex={-1}>{event ? 'Edit task event' : 'New task event'}</div>
        <EventEditor
          key={editing}
          event={event}
          runs={view}
          now={now}
          running={running}
          busy={busy}
          onCancel={() => { closeEditor(); back(); }}
          onSave={patch => act(() => actions.save(event ? event.id : null, patch), () => { setEditing(null); back(); }, 'form')}
          onDelete={event ? () => act(() => actions.remove(event.id), () => { setEditing(null); landOn('.tev-list-h'); }, 'form') : null}
        />
        {noteAt('form')}
      </section>
    );
  }

  // Going first, then what has waited longest. An announcement still to come
  // isn't "now" — it is in the list, and in its event.
  const current = view
    // a running run always (even one whose event is gone — it still needs an
    // end); an announcement only for an event that still exists
    .filter(r => !r.deleted && !r.endedAt && (r.startedAt || liveIds.has(r.eventId)))
    .filter(r => {
      const s = statusOf(r, now);
      return s === 'running' || (s === 'announced' && toMs(r.announcedAt) <= toMs(now));
    })
    .sort((a, b) => (a.startedAt ? 0 : 1) - (b.startedAt ? 0 : 1)
      || toMs(a.startedAt || a.announcedAt) - toMs(b.startedAt || b.announcedAt));

  return (
    <section className="tev-panel" ref={panelRef}>
      {current.length > 0 && (
        <section className="tev-now">
          <div className="eyebrow">Now<span className="eyebrow-count">{current.length}</span></div>
          {current.map(card)}
        </section>
      )}
      {noteAt('card')}
      <EventList events={live} runs={view} now={now} onEdit={id => { setEditing(id); setNote(null); landOn('.tev-edit-h'); }}
        onCreate={() => { setEditing('new'); setNote(null); }} />
    </section>
  );
}
