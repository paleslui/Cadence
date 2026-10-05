// modules/taskEvents/RunEntry.jsx — one task-event run as a calendar row.
//
// Display only: what happened (or is happening, or is due) and — for a run
// that ended — how. A tap opens the event in the Events tab, where runs are
// started and ended. A run whose event is gone opens the tab's Now while it
// still needs an end; once finished it is history with nowhere to go, says so,
// and is not a button.
//
// Told apart from the planner's dated tasks by shape as well as colour: the
// clock column holds the run's own start (its announcement while it hasn't
// started; '…' where it carries over from an earlier day), a mono word on the
// right says what state it is in (where a task has its priority), and the
// left edge is the Calendar's rose. A run waiting for Start is lit in brass as
// in the Events tab; one going in a green wash (Now gives it a green edge,
// which here the rose already holds).
//
// The parts of its line are joined with a no-break space before each dot, so
// a narrow week never starts a line with '·'.
import { END_WORDS } from './history.js';
import { toMs } from './model.js';

const KIND_WORDS = { ahead: 'Ahead', waiting: 'Ready', running: 'Running', ended: 'Ended', skipped: 'Skipped' };
const DOT = '\u00a0· ';

const pad = n => String(n).padStart(2, '0');
const clock = ms => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

// A time as this row reads it: a bare clock on the row's own day, and
// otherwise its date spelled out — never "yesterday", which would mean
// yesterday from today, not from the day the row is about.
function at(x, day) {
  const d = new Date(toMs(x));
  if (Number.isNaN(d.getTime())) return '';
  return sameDay(d, day)
    ? clock(d)
    : `${d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })} ${clock(d)}`;
}

// A run past its plan that nothing has written down yet still ended — by its
// plan, which is what reconcile will write.
const endReasonOf = run => run.endReason || (run.plannedEnd ? 'auto' : null);

// The run's line under its title — its span and, when it ended, how.
function spanLine(entry, day, now) {
  const { run, kind } = entry;
  if (kind === 'ahead') return `comes round ${at(run.announcedAt, day)}`;
  if (kind === 'waiting') return `came round ${at(run.announcedAt, day)}${DOT}ready to start`;
  if (kind === 'skipped') {
    return toMs(run.announcedAt) > toMs(now)
      ? `comes round ${at(run.announcedAt, day)}${DOT}skipped ahead of time`
      : `came round ${at(run.announcedAt, day)}${DOT}skipped`;
  }
  if (kind === 'running') {
    return `since ${at(run.startedAt, day)}${DOT}` + (run.extended ? 'extended, no planned end' : `planned end ${at(run.plannedEnd, day)}`);
  }
  const end = run.endedAt || run.plannedEnd;
  return `${at(run.startedAt, day)} → ${at(end, day)}${DOT}${END_WORDS[endReasonOf(run)] || 'ended'}`;
}

export function RunEntry({ entry, title, day, now = new Date(), onOpen = null, gone = false }) {
  const { run, kind } = entry;
  const reason = kind === 'ended' && endReasonOf(run) ? ' end-' + endReasonOf(run) : '';
  const cls = 'cal-run is-' + kind + reason + (gone ? ' is-gone' : '');
  const body = (
    <>
      <span className="cal-when">{entry.continues || entry.carried ? '…' : clock(entry.from)}</span>
      <span className="cal-what">
        <span className="cal-entry-title">{title}</span>
        <span className="cal-entry-sub">{spanLine(entry, day, now)}{gone ? `${DOT}event deleted` : ''}</span>
      </span>
      <span className={'cal-run-kind is-' + kind}>{KIND_WORDS[kind]}</span>
    </>
  );
  return (
    <li>
      {onOpen ? <button className={cls} onClick={onOpen}>{body}</button> : <div className={cls}>{body}</div>}
    </li>
  );
}
