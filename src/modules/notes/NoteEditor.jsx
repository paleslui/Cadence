import { useEffect, useRef, useState } from 'react';
import { COLORS, colorHex, newListItem } from './model.js';

// Full-screen editor. Everything is applied as you type and saved when you
// leave — Keep's model, and the right one for notes: an explicit save button is
// one more thing to forget before switching apps.
export function NoteEditor({ note, onChange, onClose, onDelete }) {
  const [n, setN] = useState(note);
  const bodyRef = useRef(null);

  useEffect(() => { setN(note); }, [note.id]);

  function patch(p) {
    const next = { ...n, ...p };
    setN(next);
    onChange(next);
  }

  function setItem(id, p) {
    patch({ items: (n.items || []).map(i => (i.id === id ? { ...i, ...p } : i)) });
  }

  function addItem(after = null) {
    const item = newListItem('');
    const items = [...(n.items || [])];
    const at = after ? items.findIndex(i => i.id === after) + 1 : items.length;
    items.splice(at, 0, item);
    patch({ items });
    // Focus the new line once React has rendered it.
    setTimeout(() => document.getElementById('li-' + item.id)?.focus(), 0);
  }

  function removeItem(id) {
    patch({ items: (n.items || []).filter(i => i.id !== id) });
  }

  // Switching kinds keeps your words: lines become items and vice versa, rather
  // than silently discarding whichever half you weren't looking at.
  function toggleKind() {
    if (n.kind === 'text') {
      const items = (n.body || '').split('\n').filter(l => l.trim()).map(l => newListItem(l.trim()));
      patch({ kind: 'list', items: items.length ? items : [newListItem('')], body: '' });
    } else {
      const body = (n.items || []).map(i => i.text).filter(Boolean).join('\n');
      patch({ kind: 'text', body, items: [] });
    }
  }

  const tint = colorHex(n.color);

  return (
    <div className="note-editor" style={tint ? { '--accent': tint } : undefined}>
      <div className="note-editor-bar">
        <button className="iconbtn" onClick={onClose} aria-label="Back">‹</button>
        <div className="spacer" />
        <button
          className={'iconbtn' + (n.pinned ? ' on' : '')}
          onClick={() => patch({ pinned: !n.pinned })}
          title={n.pinned ? 'Unpin' : 'Pin to top'}
        >{n.pinned ? '★' : '☆'}</button>
        <button className="iconbtn" onClick={toggleKind} title={n.kind === 'text' ? 'Make a checklist' : 'Make plain text'}>
          {n.kind === 'text' ? '☑' : '¶'}
        </button>
        <button className="iconbtn danger" onClick={onDelete} title="Delete">🗑</button>
      </div>

      <input
        className="note-title-input"
        value={n.title}
        onChange={e => patch({ title: e.target.value })}
        placeholder="Title"
      />

      {n.kind === 'text' ? (
        <textarea
          ref={bodyRef}
          className="note-body-input"
          value={n.body}
          onChange={e => patch({ body: e.target.value })}
          placeholder="Write something…"
        />
      ) : (
        <div className="note-list">
          {(n.items || []).map(item => (
            <div key={item.id} className={'note-li' + (item.done ? ' done' : '')}>
              <button
                className="tick"
                onClick={() => setItem(item.id, { done: !item.done })}
                aria-label={item.done ? 'Mark undone' : 'Mark done'}
              >{item.done ? '✓' : ''}</button>
              <input
                id={'li-' + item.id}
                value={item.text}
                onChange={e => setItem(item.id, { text: e.target.value })}
                onKeyDown={e => {
                  if (e.key === 'Enter') { e.preventDefault(); addItem(item.id); }
                  if (e.key === 'Backspace' && !item.text && (n.items || []).length > 1) {
                    e.preventDefault(); removeItem(item.id);
                  }
                }}
                placeholder="List item"
              />
              <button className="btn tiny" onClick={() => removeItem(item.id)} aria-label="Remove">×</button>
            </div>
          ))}
          <button className="btn ghost wide" onClick={() => addItem()}>+ Add item</button>
        </div>
      )}

      <div className="note-colors">
        {COLORS.map(c => (
          <button
            key={c.id}
            className={'swatch' + (n.color === c.id ? ' on' : '') + (c.hex ? '' : ' plain')}
            style={c.hex ? { background: c.hex } : undefined}
            onClick={() => patch({ color: c.id })}
            title={c.label}
            aria-label={c.label}
          />
        ))}
      </div>
    </div>
  );
}
