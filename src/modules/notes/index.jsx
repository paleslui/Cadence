// modules/notes/index.jsx — Notes.
//
// Keep-style: a two-column board of cards, text or checklist, colour-tagged and
// pinnable. Notes are saved as you type rather than behind a save button, and
// deletes leave tombstones so sync can't resurrect them.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { deviceIdSync, warmDeviceId } from '../../services/device.js';
import { NoteEditor } from './NoteEditor.jsx';
import {
  colorHex, isEmpty, listProgress, liveNotes, newListItem, newNote,
  preview, searchNotes, sortNotes, tombstone, touch
} from './model.js';

const KEY = 'notes.items';

function Card({ note, onOpen }) {
  const tint = colorHex(note.color);
  const lines = preview(note);
  const { done, total } = listProgress(note);
  return (
    <button className="note-card" style={tint ? { '--accent': tint } : undefined} onClick={onOpen}>
      {note.pinned && <span className="note-pin">★</span>}
      {note.title && <span className="note-card-title">{note.title}</span>}
      {note.kind === 'list' ? (
        <span className="note-card-list">
          {lines.map(i => (
            <span key={i.id} className={i.done ? 'done' : ''}>{i.done ? '☑' : '☐'} {i.text}</span>
          ))}
          {total > lines.length && <span className="note-more">+{total - lines.length} more</span>}
          {total > 0 && <span className="note-progress">{done}/{total}</span>}
        </span>
      ) : (
        <span className="note-card-body">
          {lines.map((l, i) => <span key={i}>{l || '\u00a0'}</span>)}
        </span>
      )}
    </button>
  );
}

function Screen({ ctx }) {
  const [raw, setRaw] = useState([]);
  const [ready, setReady] = useState(false);
  const [query, setQuery] = useState('');
  const [editingId, setEditingId] = useState(null);

  useEffect(() => {
    (async () => {
      warmDeviceId();
      setRaw((await ctx.storage.get(KEY, [])) || []);
      setReady(true);
    })();
  }, [ctx]);

  const persist = useCallback(async (next) => {
    setRaw(next);
    await ctx.storage.set(KEY, next);
    ctx.refresh();
  }, [ctx]);

  const notes = useMemo(() => sortNotes(searchNotes(liveNotes(raw), query)), [raw, query]);
  const editing = raw.find(n => n.id === editingId) || null;

  async function create(kind) {
    const note = newNote(kind === 'list' ? { kind: 'list', items: [newListItem('')] } : {});
    await persist([...raw, note]);
    setEditingId(note.id);
  }

  async function update(next) {
    await persist(raw.map(n => (n.id === next.id ? touch(next, deviceIdSync()) : n)));
  }

  async function remove(id) {
    await persist(raw.map(n => (n.id === id ? tombstone(n, deviceIdSync()) : n)));
    setEditingId(null);
  }

  // An untouched note left behind is clutter, not data — drop it on close.
  async function close() {
    if (editing && isEmpty(editing)) {
      await persist(raw.filter(n => n.id !== editing.id));
    }
    setEditingId(null);
  }

  if (!ready) return <p className="empty">Loading…</p>;

  if (editing) {
    return (
      <div className="module">
        <NoteEditor
          note={editing}
          onChange={update}
          onClose={close}
          onDelete={() => remove(editing.id)}
        />
      </div>
    );
  }

  const live = liveNotes(raw);

  return (
    <div className="module">
      {live.length > 0 && (
        <input
          className="search"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Search notes…"
          autoCapitalize="off"
        />
      )}

      {live.length === 0 && (
        <p className="empty">No notes yet. Start one below.</p>
      )}
      {live.length > 0 && notes.length === 0 && (
        <p className="empty">Nothing matches that.</p>
      )}

      <div className="note-board">
        {notes.map(n => <Card key={n.id} note={n} onOpen={() => setEditingId(n.id)} />)}
      </div>

      <div className="row-btns note-add">
        <button className="btn primary wide" onClick={() => create('text')}>+ Note</button>
        <button className="btn ghost wide" onClick={() => create('list')}>+ Checklist</button>
      </div>
    </div>
  );
}

async function summary(ctx) {
  const all = liveNotes((await ctx.storage.get(KEY, [])) || []);
  if (!all.length) return ['No notes yet'];
  const pinned = all.filter(n => n.pinned).length;
  const lists = all.filter(n => n.kind === 'list');
  const openItems = lists.reduce((sum, n) => sum + (n.items || []).filter(i => !i.done).length, 0);
  return [
    `${all.length} note${all.length === 1 ? '' : 's'}`,
    pinned ? `${pinned} pinned` : (openItems ? `${openItems} open items` : 'nothing pinned')
  ];
}

export default {
  id: 'notes',
  title: 'Notes',
  tagline: 'Quick notes and checklists',
  accent: '#D9A441',
  glyph: 'note',
  summary,
  Screen
};
