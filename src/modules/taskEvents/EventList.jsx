// modules/taskEvents/EventList.jsx — every task event, and what it is doing.
//
// Presentational: handed the definitions and runs (already reconciled), it
// draws one row per definition and calls back. A row says what the event is
// (its title; its schedule and how long a run lasts) and what it is waiting
// on — upcomingOf, the same answer the editor gives: a run going, an
// announcement waiting for Start, or the next one with its time.
import { durationLabel, scheduleLabel, upcomingOf } from './model.js';
import { whenLabel } from './labels.js';

// The short word at the row's corner — only where the event asks for
// something or is happening; the time itself goes on its own line.
const chipOf = up => (up.kind === 'waiting' ? 'Ready'
  : up.kind === 'running' ? (up.run.extended ? 'Extended' : 'Running') : null);

// What comes after a run that is going. Its next occurrence may already have
// passed (a daily run extended past tomorrow's) — then it is owed the moment
// this one ends, and a bare clock time would read as still to come.
export function thenText(up, now) {
  if (!up.next) return '';
  return new Date(up.next) <= now ? 'next one owed when it ends' : `then ${whenLabel(up.next, now)}`;
}

function whenLine(up, now) {
  if (up.kind === 'running') {
    return `since ${whenLabel(up.since, now)}` + (up.run.extended ? ' · extended' : '') + (up.next ? ` · ${thenText(up, now)}` : '');
  }
  if (up.kind === 'waiting') return `ready since ${whenLabel(up.since, now)}`;
  if (up.kind === 'next') return `next · ${whenLabel(up.at, now)}`;
  return 'nothing ahead';
}

function Row({ event, runs, now, onEdit }) {
  const up = upcomingOf(event, runs, now);
  return (
    <li>
      <button className={'tev-row is-' + up.kind} data-event={event.id} onClick={() => onEdit(event.id)}>
        <span className="tev-row-top">
          <span className="tev-row-title">{event.title || 'Untitled event'}</span>
          {chipOf(up) && <span className={'tev-state is-' + up.kind}>{chipOf(up)}</span>}
        </span>
        <span className="tev-row-sub">
          {scheduleLabel(event.schedule)} · {durationLabel(event.defaultDuration)}
        </span>
        <span className={'tev-row-when is-' + up.kind}>{whenLine(up, now)}</span>
      </button>
    </li>
  );
}

export function EventList({ events, runs, now = new Date(), onEdit, onCreate }) {
  const list = [...(events || [])]
    .filter(e => e && !e.deleted)
    .sort((a, b) => (a.title || '').localeCompare(b.title || '') || (a.createdAt || '').localeCompare(b.createdAt || ''));
  return (
    <section className="tev-list">
      <div className="eyebrow tev-list-h" tabIndex={-1}>
        Task events<span className="eyebrow-count">{list.length || ''}</span>
      </div>
      {list.length === 0 ? (
        <div className="empty-state">
          No task events yet.<br />
          <span className="hint">
            A task event comes round on a schedule — every month, every week, once —
            and waits for you to start it. It keeps the real start and end.
          </span>
        </div>
      ) : (
        <ul className="list tev-rows">
          {list.map(e => <Row key={e.id} event={e} runs={runs} now={now} onEdit={onEdit} />)}
        </ul>
      )}
      <button className="btn ghost wide tev-new" onClick={onCreate}>+ New task event</button>
    </section>
  );
}
