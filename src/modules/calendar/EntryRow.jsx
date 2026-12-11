// modules/calendar/EntryRow.jsx — one of the calendar's own entries as a row.
//
// Told apart from the two other things a day holds by shape as well as
// colour, the way the month tells them apart (a square, a dot, a ring):
//
//   · a planner task: its area's colour on the edge, a priority pill;
//   · a task-event run: the Calendar's rose edge, a state word in mono
//     (READY, RUNNING, ENDED);
//   · a calendar entry — this: the rose edge too, but the clock column holds
//     its span (start over end, or "all day", or for a note the month's
//     square), and the word on the right is what it IS, in rose: EVENT or NOTE.
//
// A tap opens it in the calendar's own editor, on any day — past ones too.
import { accentFor, areaOf, subLabel } from '../planner/model.js';
import { isTimed, reminderLabel } from './entries.js';

const DOT = '\u00a0· ';
const NBSP = '\u00a0';

const firstLine = text => String(text || '').split('\n').map(s => s.trim()).find(Boolean) || '';

export function EntryRow({ entry, onOpen = null }) {
  const note = entry.kind === 'note';
  const timed = isTimed(entry);
  const end = timed && entry.endTime && entry.endTime !== entry.time ? entry.endTime : null;
  // A block carries an area: its hue takes the rose edge, and the area reads in
  // the sub-line. A hand-made entry has none and stays rose.
  const area = entry.area ? areaOf(entry.area) : null;
  const areaLabel = area ? (subLabel(entry.area, entry.sub) ? `${area.label} · ${subLabel(entry.area, entry.sub)}` : area.label) : null;
  const accent = entry.area ? accentFor(entry) : null;
  const sub = [
    areaLabel,
    entry.location || null,
    firstLine(entry.note) || null,
    // one unbreakable phrase: a narrow row must not leave "2" above "h before"
    timed && Number.isInteger(entry.reminderMinutes) ? `reminder ${reminderLabel(entry.reminderMinutes).toLowerCase()}`.replace(/ /g, NBSP) : null
  ].filter(Boolean).join(DOT);
  const cls = 'cal-item' + (note ? ' is-note' : timed ? ' is-timed' : ' is-allday');
  const body = (
    <>
      <span className={'cal-when' + (timed ? '' : note ? ' is-mark' : ' is-day')}>
        {timed ? <>{entry.time}{end && <span className="cal-when-end">{end}</span>}</>
          : note ? <span className="cal-mark" aria-hidden="true" />
            : 'all day'}
      </span>
      <span className="cal-what">
        <span className="cal-entry-title">{entry.title}</span>
        {sub && <span className="cal-entry-sub">{sub}</span>}
      </span>
      <span className="cal-item-kind">{note ? 'Note' : 'Event'}</span>
    </>
  );
  return (
    <li>
      {onOpen
        ? <button className={cls} data-entry={entry.id} style={accent ? { '--accent': accent } : undefined} onClick={onOpen}>{body}</button>
        : <div className={cls} data-entry={entry.id} style={accent ? { '--accent': accent } : undefined}>{body}</div>}
    </li>
  );
}
