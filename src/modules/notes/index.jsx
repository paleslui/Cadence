// modules/notes/index.jsx — Notes.
//
// Keep-style: a board of cards, text or checklist, colour-tagged and pinnable.
// Notes are saved as you type rather than behind a save button, and deletes
// leave tombstones so sync can't resurrect them.
//
// This file is the shell — load, persist, decide whether you are on the board
// or in a note. The board is NoteBoard.jsx and the editor is NoteEditor.jsx,
// both presentational, so both can be rendered and checked without a device.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { deviceIdSync, warmDeviceId } from '../../services/device.js';
import { NoteBoard } from './NoteBoard.jsx';
import { NoteEditor } from './NoteEditor.jsx';
import { DocEditor } from './DocEditor.jsx';
import {
  isEmpty, liveNotes, newListItem, newNote, searchNotes, sortNotes, tombstone, touch
} from './model.js';

const KEY = 'notes.items';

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

  const live = useMemo(() => liveNotes(raw), [raw]);
  const notes = useMemo(() => sortNotes(searchNotes(live, query)), [live, query]);
  const editing = raw.find(n => n.id === editingId) || null;

  async function create(kind) {
    const partial = kind === 'list' ? { kind: 'list', items: [newListItem('')] }
      : kind === 'doc' ? { kind: 'doc', html: '' }
      : {};
    const note = newNote(partial);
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

  return (
    <div className="module notes">
      {editing ? (
        editing.kind === 'doc' ? (
          <DocEditor
            note={editing}
            onChange={update}
            onClose={close}
            onDelete={() => remove(editing.id)}
          />
        ) : (
          <NoteEditor
            note={editing}
            onChange={update}
            onClose={close}
            onDelete={() => remove(editing.id)}
          />
        )
      ) : (
        <NoteBoard
          live={live}
          notes={notes}
          query={query}
          onQuery={setQuery}
          onOpen={setEditingId}
          onCreate={create}
        />
      )}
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
