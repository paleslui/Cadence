import { useEffect, useState } from 'react';
import { ActionSheet } from '../../components/ActionSheet.jsx';
import { Icon } from '../../components/Icons.jsx';
import { dateKey, dayLabel } from '../planner/model.js';
import { COLORS, colorHex, listProgress, newListItem } from './model.js';

// Full-screen editor. Everything is applied as you type and saved when you
// leave — Keep's model, and the right one for notes: an explicit save button is
// one more thing to forget before switching apps.
//
// The writing surface is a card in the note's own colour, so the thing you are
// editing looks like the thing you tapped. The bar above it holds the three
// things you do TO a note — pin it, switch it between text and checklist, and
// the rest behind ⋯ — as icons, the same three every time; deleting sits
// behind that sheet rather than a bare icon: it is the one irreversible act
// here, it removes the note on both devices, and it used to be one mis-tap
// away. Under the card: its colour, and when it was last touched.

const pad = n => String(n).padStart(2, '0');

// Titles and checklist lines are single lines — as they were when they were
// inputs — even though they wrap on screen now: a pasted newline becomes a space.
const oneLine = v => v.replace(/\r?\n/g, ' ');
function edited(at) {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return '';
  const key = dateKey(d);
  const clock = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return key === dateKey() ? `today ${clock}` : `${dayLabel(key)} ${clock}`;
}

export function NoteEditor({ note, onChange, onClose, onDelete }) {
  const [n, setN] = useState(note);
  const [menu, setMenu] = useState(false);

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
  const colour = COLORS.find(c => c.id === n.color) || COLORS[0];
  const isList = n.kind === 'list';
  const { done, total } = listProgress(n);

  return (
    <div className="note-editor" style={tint ? { '--accent': tint } : undefined}>
      <div className="note-editor-bar">
        <button className="iconbtn note-tool" onClick={onClose} aria-label="Back to notes">
          <Icon name="back" size={18} />
        </button>
        <span className="note-kind">
          {isList ? 'Checklist' : 'Note'}
          {isList && total > 0 && <span className="note-kind-count">{done}/{total}</span>}
        </span>
        <div className="spacer" />
        <button
          className={'iconbtn note-tool' + (n.pinned ? ' on' : '')}
          onClick={() => patch({ pinned: !n.pinned })}
          aria-pressed={!!n.pinned}
          aria-label="Pinned"
          title={n.pinned ? 'Unpin' : 'Pin to top'}
        ><Icon name={n.pinned ? 'pin-filled' : 'pin'} size={18} /></button>
        <button className="iconbtn note-tool" onClick={toggleKind}
          aria-label={isList ? 'Make plain text' : 'Make a checklist'}
          title={isList ? 'Make plain text' : 'Make a checklist'}>
          <Icon name={isList ? 'text' : 'list'} size={18} />
        </button>
        <button className="iconbtn note-tool" onClick={() => setMenu(true)} aria-label="More" title="More">
          <Icon name="more" size={18} />
        </button>
      </div>

      <div className={'note-sheet' + (tint ? ' tinted' : '')}>
        {/* A title is one line of text, but a long one wraps here as it does
            on the card — a textarea that grows, which never takes a newline. */}
        <textarea
          className="note-title-input"
          rows={1}
          value={n.title}
          onChange={e => patch({ title: oneLine(e.target.value) })}
          onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }}
          placeholder="Title"
          aria-label="Title"
        />

        {isList ? (
          <div className="note-list">
            {(n.items || []).map(item => (
              <div key={item.id} className={'note-li' + (item.done ? ' done' : '')}>
                <button
                  className="note-tick"
                  onClick={() => setItem(item.id, { done: !item.done })}
                  aria-label={item.text ? `Done: ${item.text}` : 'Done'}
                  aria-pressed={!!item.done}
                ><span className={'note-box' + (item.done ? ' on' : '')}>
                  {item.done && <Icon name="check-mark" size={14} />}
                </span></button>
                <textarea
                  id={'li-' + item.id}
                  rows={1}
                  value={item.text}
                  onChange={e => setItem(item.id, { text: oneLine(e.target.value) })}
                  onKeyDown={e => {
                    if (e.key === 'Enter') { e.preventDefault(); addItem(item.id); }
                    if (e.key === 'Backspace' && !item.text && (n.items || []).length > 1) {
                      e.preventDefault(); removeItem(item.id);
                    }
                  }}
                  placeholder="List item"
                  aria-label="List item"
                />
                <button className="note-li-remove" onClick={() => removeItem(item.id)}
                  aria-label="Remove line" title="Remove line"><Icon name="close" size={14} /></button>
              </div>
            ))}
            <button className="note-add-item" onClick={() => addItem()}>
              <Icon name="plus" size={14} /><span>Add item</span>
            </button>
          </div>
        ) : (
          <textarea
            className="note-body-input"
            value={n.body}
            onChange={e => patch({ body: e.target.value })}
            placeholder="Write something…"
            aria-label="Note body"
          />
        )}
      </div>

      <section className="note-colours">
        <div className="eyebrow">Colour<span className="eyebrow-count">{colour.label}</span></div>
        <div className="note-swatches" role="group" aria-label="Colour">
          {COLORS.map(c => (
            <button
              key={c.id}
              className={'swatch' + (n.color === c.id ? ' on' : '') + (c.hex ? '' : ' plain')}
              style={c.hex ? { background: c.hex } : undefined}
              onClick={() => patch({ color: c.id })}
              title={c.label}
              aria-label={c.label}
              aria-pressed={n.color === c.id}
            >{n.color === c.id ? <Icon name="check-mark" size={16} /> : null}</button>
          ))}
        </div>
      </section>

      <p className="hint note-saved">Saved as you type{note.updatedAt ? ` · edited ${edited(note.updatedAt)}` : ''}.</p>

      {menu && (
        <ActionSheet
          title={n.title || (isList ? 'Untitled checklist' : 'Untitled note')}
          subtitle={isList ? `${total} line${total === 1 ? '' : 's'}` : 'Note'}
          onClose={() => setMenu(false)}
          actions={[
            {
              id: 'kind',
              label: isList ? 'Turn into plain text' : 'Turn into a checklist',
              hint: 'Your words come with it, either way',
              run: async () => toggleKind()
            },
            {
              id: 'delete', label: 'Delete', danger: true,
              hint: 'Removes it everywhere, on both devices',
              run: async () => onDelete()
            }
          ]}
        />
      )}
    </div>
  );
}
