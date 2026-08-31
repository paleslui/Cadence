// modules/notes/NoteBoard.jsx — the board: search, bands, cards.
//
// Presentational. It is handed the live notes and the ones the query left, and
// owns nothing — which is what lets the whole surface be rendered and checked
// without a device.
//
// Two columns of masonry because a note is as tall as it is: a grid would
// either crop thoughts or pad them. Pinned notes get their own band above the
// rest, so "keep this where I can see it" means something visually and not only
// in the sort order — except while searching, where which ones you pinned is
// not the question you just asked.
import { colorHex, listProgress, preview } from './model.js';

function Card({ note, onOpen }) {
  const tint = colorHex(note.color);
  const lines = preview(note);
  const { done, total } = listProgress(note);
  return (
    <button
      className={'note-card' + (tint ? ' tinted' : '')}
      style={tint ? { '--accent': tint } : undefined}
      onClick={onOpen}
    >
      {note.pinned && <span className="note-pin" aria-label="Pinned">★</span>}
      {note.title && <span className="note-card-title">{note.title}</span>}

      {note.kind === 'list' ? (
        <>
          <span className="note-card-list">
            {lines.map(i => (
              <span key={i.id} className={i.done ? 'done' : undefined}>
                {i.done ? '☑' : '☐'} {i.text}
              </span>
            ))}
            {total > lines.length && <span className="note-more">+{total - lines.length} more</span>}
          </span>
          {total > 0 && (
            <span className="note-meter">
              <span className="note-meter-bar">
                <span style={{ width: Math.round((done / total) * 100) + '%' }} />
              </span>
              <span className="note-progress">{done}/{total}</span>
            </span>
          )}
        </>
      ) : (
        <span className="note-card-body">
          {lines.map((l, i) => <span key={i}>{l || ' '}</span>)}
        </span>
      )}
    </button>
  );
}

function Band({ label, count, notes, onOpen }) {
  return (
    <section className="note-section">
      {label && (
        <div className="eyebrow">
          {label}<span className="eyebrow-count">{count}</span>
        </div>
      )}
      <div className="note-board">
        {notes.map(n => <Card key={n.id} note={n} onOpen={() => onOpen(n.id)} />)}
      </div>
    </section>
  );
}

export function NoteBoard({ live, notes, query, onQuery, onOpen, onCreate }) {
  const searching = query.trim().length > 0;
  const pinned = notes.filter(n => n.pinned);
  const rest = notes.filter(n => !n.pinned);

  return (
    <>
      {live.length > 0 && (
        <div className="note-search">
          <input
            className="search"
            value={query}
            onChange={e => onQuery(e.target.value)}
            placeholder="Search notes…"
            autoCapitalize="off"
            aria-label="Search notes"
          />
          {searching && (
            <button className="iconbtn note-clear" onClick={() => onQuery('')}
              aria-label="Clear search" title="Clear search">×</button>
          )}
        </div>
      )}

      {live.length === 0 ? (
        <div className="empty-state">
          Nothing written down yet.<br />
          <span className="hint">
            A note keeps a thought, a checklist keeps a job. Start either below.
          </span>
        </div>
      ) : notes.length === 0 ? (
        <div className="empty-state">
          Nothing matches that.<br />
          <span className="hint">Search reads titles, text and checklist lines.</span>
        </div>
      ) : searching ? (
        <Band label="Found" count={`${notes.length} of ${live.length}`} notes={notes} onOpen={onOpen} />
      ) : (
        <>
          {pinned.length > 0 && (
            <Band label="Pinned" count={pinned.length} notes={pinned} onOpen={onOpen} />
          )}
          {rest.length > 0 && (
            // No eyebrow when there is nothing to tell it apart from.
            <Band label={pinned.length > 0 ? 'Everything else' : null}
              count={rest.length} notes={rest} onOpen={onOpen} />
          )}
        </>
      )}

      <div className="row-btns note-add">
        <button className="btn primary wide" onClick={() => onCreate('text')}>+ Note</button>
        <button className="btn ghost wide" onClick={() => onCreate('list')}>+ Checklist</button>
      </div>
    </>
  );
}
