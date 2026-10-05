// modules/notes/NoteBoard.jsx — the board: a toolbar, bands, cards.
//
// Presentational. It is handed the live notes and the ones the query left, and
// owns nothing — which is what lets the whole surface be rendered and checked
// without a device.
//
// The toolbar comes first: search, and the two ways to start something —
// where the thumb already is, not under the last card of a long board. Then
// the bands: pinned notes get their own above the rest, so "keep this where I
// can see it" means something visually and not only in the sort order —
// except while searching, where which ones you pinned is not the question you
// just asked.
//
// Two columns of masonry because a note is as tall as it is: a grid would
// either crop thoughts or pad them. Each card is a quiet object: its title,
// a preview clamped to a few lines so one long note can't push the rest off
// the screen, a checklist drawn with the app's own tick boxes and a meter, and
// at its foot when it was last touched — the board's sort order, made legible.
import { Icon } from '../../components/Icons.jsx';
import { dateKey, dayLabel } from '../planner/model.js';
import { colorHex, listProgress, preview } from './model.js';

const pad = n => String(n).padStart(2, '0');

// "14:20" today, "yesterday", "Mon 12 Oct" further back, with the year once
// it isn't this one — the card's foot.
function edited(at, now) {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return '';
  const key = dateKey(d);
  if (key === dateKey(now)) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return d.getFullYear() === now.getFullYear()
    ? dayLabel(key)
    : d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
}

function Card({ note, now, onOpen }) {
  const tint = colorHex(note.color);
  const list = note.kind === 'list';
  const lines = preview(note, list ? 6 : 10);
  const { done, total } = listProgress(note);
  // what "+n more" counts is what the preview held back: open lines while any
  // are open (the preview shows those), every line once all are done
  const open = (note.items || []).filter(i => !i.done).length;
  const hidden = (open ? open : total) - lines.length;
  const body = list ? null : lines.join('\n');
  return (
    <button
      className={'note-card' + (tint ? ' tinted' : '') + (note.pinned ? ' is-pinned' : '') + (note.title ? '' : ' no-title')}
      style={tint ? { '--accent': tint } : undefined}
      onClick={onOpen}
    >
      {note.pinned && <span className="note-pin" role="img" aria-label="Pinned"><Icon name="pin-filled" size={15} /></span>}
      {note.title && <span className="note-card-title">{note.title}</span>}

      {list ? (
        <>
          <span className="note-card-list">
            {lines.map(i => (
              <span key={i.id} className={'note-card-li' + (i.done ? ' done' : '')}>
                <span className={'note-box' + (i.done ? ' on' : '')} aria-hidden="true" />
                {i.done && <span className="note-sr">done: </span>}
                <span className="note-card-li-text">{i.text || ' '}</span>
              </span>
            ))}
          </span>
          {hidden > 0 && <span className="note-more">+{hidden} more</span>}
          {total > 0 && (
            <span className="note-meter">
              <span className="note-meter-bar" aria-hidden="true">
                <span style={{ width: Math.round((done / total) * 100) + '%' }} />
              </span>
              <span className="note-progress"><span className="note-sr">done </span>{done}/{total}</span>
            </span>
          )}
        </>
      ) : body.trim() ? (
        <span className="note-card-body">{body}</span>
      ) : null}

      <span className="note-card-foot">{edited(note.updatedAt, now)}</span>
    </button>
  );
}

function Band({ label, count, notes, now, onOpen }) {
  return (
    <section className="note-section">
      {label && (
        <div className="eyebrow">
          {label}<span className="eyebrow-count">{count}</span>
        </div>
      )}
      <div className="note-board">
        {notes.map(n => <Card key={n.id} note={n} now={now} onOpen={() => onOpen(n.id)} />)}
      </div>
    </section>
  );
}

export function NoteBoard({ live, notes, query, onQuery, onOpen, onCreate, now = new Date() }) {
  const searching = query.trim().length > 0;
  const pinned = notes.filter(n => n.pinned);
  const rest = notes.filter(n => !n.pinned);

  if (live.length === 0) {
    return (
      <div className="note-empty">
        <div className="empty-state">
          Nothing written down yet.<br />
          <span className="hint">A note keeps a thought; a checklist keeps a job.</span>
        </div>
        <div className="row-btns note-add">
          <button className="btn primary wide note-new" onClick={() => onCreate('text')}>
            <Icon name="plus" size={14} /><span>Note</span>
          </button>
          <button className="btn ghost wide note-new" onClick={() => onCreate('list')}>
            <Icon name="list" size={14} /><span>Checklist</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="note-bar">
        <div className={'note-search' + (searching ? ' searching' : '')}>
          <span className="note-search-icon" aria-hidden="true"><Icon name="search" size={16} /></span>
          <input
            className="search"
            value={query}
            onChange={e => onQuery(e.target.value)}
            placeholder="Search"
            autoCapitalize="off"
            aria-label="Search notes"
          />
          {searching && (
            <button className="note-clear" onClick={() => onQuery('')} aria-label="Clear search">
              <Icon name="close" size={14} />
            </button>
          )}
        </div>
        <button className="btn primary note-new" onClick={() => onCreate('text')} aria-label="New note">
          <Icon name="plus" size={14} /><span>Note</span>
        </button>
        {/* its own glyph: on a narrow phone the words go and the two
            buttons are their icons alone */}
        <button className="btn ghost note-new" onClick={() => onCreate('list')} aria-label="New checklist">
          <Icon name="list" size={14} /><span>Checklist</span>
        </button>
      </div>
      {/* what a search found, said aloud as it changes */}
      <p className="note-sr" role="status">
        {searching ? (notes.length ? `${notes.length} of ${live.length} notes match` : 'No notes match') : ''}
      </p>

      {notes.length === 0 ? (
        <div className="empty-state">
          Nothing matches <span className="note-query">“{query.trim()}”</span>.<br />
          <span className="hint">Search reads titles, text and checklist lines.</span>
        </div>
      ) : searching ? (
        <Band label="Found" count={`${notes.length} of ${live.length}`} notes={notes} now={now} onOpen={onOpen} />
      ) : (
        <>
          {pinned.length > 0 && (
            <Band label="Pinned" count={pinned.length} notes={pinned} now={now} onOpen={onOpen} />
          )}
          {rest.length > 0 && (
            // No eyebrow when there is nothing to tell it apart from.
            <Band label={pinned.length > 0 ? 'Everything else' : null}
              count={rest.length} notes={rest} now={now} onOpen={onOpen} />
          )}
        </>
      )}
    </>
  );
}
