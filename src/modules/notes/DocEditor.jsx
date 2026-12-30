import { useEffect, useRef, useState } from 'react';
import { ActionSheet } from '../../components/ActionSheet.jsx';
import { Icon } from '../../components/Icons.jsx';
import { dateKey, dayLabel } from '../planner/model.js';
import { COLORS, colorHex } from './model.js';
import { ImageCropper } from './ImageCropper.jsx';
import { cropToDataUrl, fileToImageDataUrl, imageFilesFrom, rotateToDataUrl } from '../../services/docImages.js';

// modules/notes/DocEditor.jsx — the "Document" note: a small word processor.
//
// The writing surface is one contenteditable element, edited through the
// browser's own rich-text engine (execCommand) — the pragmatic, dependency-free
// way to get flowing rich text with inline, floatable images in a WebView. React
// never re-renders the surface (that would fight the caret); it is loaded once
// from note.html and read back, cleaned, on every edit. Images are <figure>
// blocks the caret can't enter; tapping one opens a toolbar to size, place,
// crop, rotate, caption or remove it. Everything saves as you type, like the
// other notes.

const pad = n => String(n).padStart(2, '0');
const oneLine = v => v.replace(/\r?\n/g, ' ');
function edited(at) {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return '';
  const key = dateKey(d);
  const clock = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return key === dateKey() ? `today ${clock}` : `${dayLabel(key)} ${clock}`;
}

// Toolbar menus. Font and size go through execCommand so they ride the current
// selection (and the next-typed text when nothing is selected).
const BLOCKS = [
  { label: 'Text', tag: 'P' },
  { label: 'Title', tag: 'H1' },
  { label: 'Heading', tag: 'H2' },
  { label: 'Subheading', tag: 'H3' },
  { label: 'Quote', tag: 'BLOCKQUOTE' }
];
const FONTS = [
  { label: 'Sans', css: "'Space Grotesk', system-ui, sans-serif" },
  { label: 'Serif', css: "Georgia, 'Times New Roman', serif" },
  { label: 'Mono', css: "'IBM Plex Mono', ui-monospace, monospace" },
  { label: 'Rounded', css: "'Trebuchet MS', 'Segoe UI', sans-serif" },
  { label: 'Classic', css: "'Times New Roman', Times, serif" }
];
const SIZES = [
  { label: 'Small', v: '2' },
  { label: 'Normal', v: '3' },
  { label: 'Large', v: '5' },
  { label: 'Huge', v: '6' },
  { label: 'Giant', v: '7' }
];
const TEXT_COLORS = ['#F4F1EA', '#E0A458', '#C0453F', '#7E9B6A', '#5B84B1', '#B5657A', '#C4785C', '#8A8580', '#121016'];
const HI_COLORS = ['#E0A458', '#C0453F', '#7E9B6A', '#5B84B1', '#B5657A', '#C4785C', '#4A4550'];
const ALIGN = [
  { id: 'left', cmd: 'justifyLeft', icon: 'align-left' },
  { id: 'center', cmd: 'justifyCenter', icon: 'align-center' },
  { id: 'right', cmd: 'justifyRight', icon: 'align-right' },
  { id: 'full', cmd: 'justifyFull', icon: 'align-justify' }
];

export function DocEditor({ note, onChange, onClose, onDelete }) {
  const ref = useRef(null);          // the contenteditable surface
  const htmlRef = useRef(note.html || '');
  const selRange = useRef(null);     // last selection inside the surface
  const fileRef = useRef(null);
  const replaceRef = useRef(null);
  const saveTimer = useRef(null);

  const [n, setN] = useState(note);
  const [menu, setMenu] = useState(false);     // the ⋯ sheet
  const [pop, setPop] = useState(null);        // open toolbar popover, or null
  const [fmt, setFmt] = useState({});          // active format state
  const [selFig, setSelFig] = useState(null);  // selected image <figure>, or null
  const [imgW, setImgW] = useState(100);       // selected image width, %
  const [cropSrc, setCropSrc] = useState(null);

  // Load the note into the surface once (and when a different note opens). Never
  // on every keystroke — that would reset the caret under the typist.
  useEffect(() => {
    setN(note);
    htmlRef.current = note.html || '';
    if (ref.current) ref.current.innerHTML = note.html || '';
  }, [note.id]);

  useEffect(() => {
    try { document.execCommand('styleWithCSS', false, true); } catch { /* ok */ }
  }, []);

  // Keep the toolbar's active states in step with the caret.
  useEffect(() => {
    const onSel = () => {
      const el = ref.current, s = window.getSelection();
      if (!el || !s || !s.rangeCount) return;
      if (!el.contains(s.anchorNode)) return;
      selRange.current = s.getRangeAt(0).cloneRange();
      refreshFmt();
    };
    document.addEventListener('selectionchange', onSel);
    return () => document.removeEventListener('selectionchange', onSel);
  }, []);

  useEffect(() => () => clearTimeout(saveTimer.current), []);

  function refreshFmt() {
    try {
      setFmt({
        bold: document.queryCommandState('bold'),
        italic: document.queryCommandState('italic'),
        underline: document.queryCommandState('underline'),
        strike: document.queryCommandState('strikeThrough'),
        ul: document.queryCommandState('insertUnorderedList'),
        ol: document.queryCommandState('insertOrderedList'),
        block: String(document.queryCommandValue('formatBlock') || '').toLowerCase(),
        align: document.queryCommandState('justifyCenter') ? 'center'
          : document.queryCommandState('justifyRight') ? 'right'
            : document.queryCommandState('justifyFull') ? 'full' : 'left'
      });
    } catch { /* some engines throw outside an editable; ignore */ }
  }

  // --- saving ---------------------------------------------------------------
  function serialize() {
    const el = ref.current;
    if (!el) return htmlRef.current;
    const clone = el.cloneNode(true);
    clone.querySelectorAll('figure.is-sel').forEach(f => f.classList.remove('is-sel'));
    return clone.innerHTML;
  }
  function commit(extra = {}) {
    const next = { ...n, html: htmlRef.current, ...extra };
    setN(next);
    onChange(next);
  }
  function onInput() {
    htmlRef.current = serialize();
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => commit(), 300);
  }
  function saveNow() { htmlRef.current = serialize(); commit(); }

  // --- selection helpers ----------------------------------------------------
  function saveSel() {
    const el = ref.current, s = window.getSelection();
    if (el && s && s.rangeCount && el.contains(s.anchorNode)) selRange.current = s.getRangeAt(0).cloneRange();
  }
  function restoreSel() {
    const el = ref.current;
    if (!el) return;
    el.focus();
    const s = window.getSelection();
    if (selRange.current && el.contains(selRange.current.commonAncestorContainer)) {
      s.removeAllRanges(); s.addRange(selRange.current);
    }
  }

  // --- commands -------------------------------------------------------------
  function run(command, value = null) {
    restoreSel();
    try { document.execCommand('styleWithCSS', false, true); } catch { /* ok */ }
    try { document.execCommand(command, false, value); } catch { /* ok */ }
    htmlRef.current = serialize();
    saveNow();
    refreshFmt();
  }
  const setBlock = tag => { run('formatBlock', tag); setPop(null); };
  const setFont = css => { run('fontName', css); setPop(null); };
  const setSize = v => { run('fontSize', v); setPop(null); };
  const setColor = hex => { run('foreColor', hex); setPop(null); };
  const setHighlight = hex => { run('hiliteColor', hex); setPop(null); };
  const clearFmt = () => { run('removeFormat'); run('formatBlock', 'P'); };

  // --- images ---------------------------------------------------------------
  function pickImage() { saveSel(); fileRef.current && fileRef.current.click(); }
  async function onFiles(list) {
    const files = Array.from(list || []).filter(f => f.type && f.type.indexOf('image/') === 0);
    if (!files.length) return;
    restoreSel();
    for (const f of files) {
      try {
        const url = await fileToImageDataUrl(f);
        insertFigure(url);
      } catch { /* skip a file that won't decode */ }
    }
    saveNow();
  }
  function insertFigure(url) {
    const html =
      '<figure class="doc-fig align-center" contenteditable="false">' +
      '<img src="' + url + '" alt="">' +
      '<figcaption contenteditable="true"></figcaption>' +
      '</figure><p><br></p>';
    restoreSel();
    try { document.execCommand('insertHTML', false, html); } catch { /* ok */ }
  }

  function onPaste(e) {
    const imgs = imageFilesFrom(e.clipboardData);
    if (imgs.length) { e.preventDefault(); onFiles(imgs); return; }
    // Plain-text paste: external rich HTML is unpredictable and heavy; keep the
    // surface clean and let the toolbar do the formatting.
    const text = e.clipboardData && e.clipboardData.getData('text/plain');
    if (text != null) {
      e.preventDefault();
      restoreSel();
      try { document.execCommand('insertText', false, text); } catch { /* ok */ }
      onInput();
    }
  }
  function onDrop(e) {
    const imgs = imageFilesFrom(e.dataTransfer);
    if (imgs.length) { e.preventDefault(); onFiles(imgs); }
  }

  function onEditorClick(e) {
    const t = e.target;
    const fig = t.closest ? t.closest('figure.doc-fig') : null;
    if (fig && (!t.tagName || t.tagName !== 'FIGCAPTION')) {
      e.preventDefault();
      selectFigure(fig);
    } else if (!fig) {
      clearFigure();
    }
  }
  function clearFigureClasses() {
    ref.current && ref.current.querySelectorAll('figure.is-sel').forEach(f => f.classList.remove('is-sel'));
  }
  function selectFigure(fig) {
    clearFigureClasses();
    fig.classList.add('is-sel');
    setSelFig(fig);
    const w = parseInt(fig.style.width, 10);
    setImgW(Number.isFinite(w) ? w : 100);
    setPop(null);
  }
  function clearFigure() {
    clearFigureClasses();
    if (selFig) setSelFig(null);
  }
  const imgOf = () => selFig && selFig.querySelector('img');

  function setAlign(a) {
    if (!selFig) return;
    selFig.classList.remove('align-left', 'align-center', 'align-right', 'align-full');
    selFig.classList.add('align-' + a);
    saveNow();
  }
  function setImgWidth(pct) {
    setImgW(pct);
    if (!selFig) return;
    selFig.style.width = pct + '%';
    htmlRef.current = serialize();
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => commit(), 250);
  }
  async function rotate() {
    const img = imgOf();
    if (!img) return;
    try { img.src = await rotateToDataUrl(img.src, 90); saveNow(); } catch { /* ok */ }
  }
  function captionFocus() {
    const cap = selFig && selFig.querySelector('figcaption');
    if (cap) { cap.focus(); }
  }
  function removeFigure() {
    if (!selFig) return;
    selFig.remove();
    clearFigure();
    saveNow();
  }
  function openCrop() { const img = imgOf(); if (img) setCropSrc(img.src); }
  async function applyCrop(rect) {
    const img = imgOf();
    const src = cropSrc;
    setCropSrc(null);
    if (!img || !src) return;
    try { img.src = await cropToDataUrl(src, rect); saveNow(); } catch { /* ok */ }
  }
  function replaceImage() { replaceRef.current && replaceRef.current.click(); }
  async function onReplace(list) {
    const img = imgOf();
    const f = (list || [])[0];
    if (!img || !f) return;
    try { img.src = await fileToImageDataUrl(f); saveNow(); } catch { /* ok */ }
  }

  // A toolbar button that must not steal the caret from the surface.
  const hold = e => e.preventDefault();

  const tint = colorHex(n.color);
  const colour = COLORS.find(c => c.id === n.color) || COLORS[0];
  const blockLabel = (BLOCKS.find(b => b.tag.toLowerCase() === fmt.block) || BLOCKS[0]).label;

  return (
    <div className="note-editor doc-editor" style={tint ? { '--accent': tint } : undefined}>
      <div className="note-editor-bar">
        <button className="iconbtn note-tool" onClick={() => { saveNow(); onClose(); }} aria-label="Back to notes">
          <Icon name="back" size={18} />
        </button>
        <span className="note-kind">Document</span>
        <div className="spacer" />
        <button
          className={'iconbtn note-tool' + (n.pinned ? ' on' : '')}
          onClick={() => commit({ pinned: !n.pinned })}
          aria-pressed={!!n.pinned} aria-label="Pinned" title={n.pinned ? 'Unpin' : 'Pin to top'}
        ><Icon name={n.pinned ? 'pin-filled' : 'pin'} size={18} /></button>
        <button className="iconbtn note-tool" onClick={() => setMenu(true)} aria-label="More" title="More">
          <Icon name="more" size={18} />
        </button>
      </div>

      {/* the formatting toolbar — scrolls sideways on a narrow phone */}
      <div className="doc-toolwrap">
        <div className="doc-tools" role="toolbar" aria-label="Formatting">
          <button className="doc-tool wide" onMouseDown={hold} onClick={() => setPop(pop === 'block' ? null : 'block')}>
            {blockLabel}<Icon name="down" size={13} />
          </button>
          <button className="doc-tool wide" onMouseDown={hold} onClick={() => setPop(pop === 'font' ? null : 'font')}>
            Font<Icon name="down" size={13} />
          </button>
          <button className="doc-tool wide" onMouseDown={hold} onClick={() => setPop(pop === 'size' ? null : 'size')}>
            Size<Icon name="down" size={13} />
          </button>
          <span className="doc-div" />
          <button className={'doc-tool b' + (fmt.bold ? ' on' : '')} onMouseDown={hold} onClick={() => run('bold')} aria-label="Bold">B</button>
          <button className={'doc-tool i' + (fmt.italic ? ' on' : '')} onMouseDown={hold} onClick={() => run('italic')} aria-label="Italic">I</button>
          <button className={'doc-tool u' + (fmt.underline ? ' on' : '')} onMouseDown={hold} onClick={() => run('underline')} aria-label="Underline">U</button>
          <button className={'doc-tool s' + (fmt.strike ? ' on' : '')} onMouseDown={hold} onClick={() => run('strikeThrough')} aria-label="Strikethrough">S</button>
          <button className="doc-tool" onMouseDown={hold} onClick={() => setPop(pop === 'text' ? null : 'text')} aria-label="Text colour">
            <span className="doc-a">A</span>
          </button>
          <button className="doc-tool" onMouseDown={hold} onClick={() => setPop(pop === 'highlight' ? null : 'highlight')} aria-label="Highlight">
            <span className="doc-a hi">A</span>
          </button>
          <span className="doc-div" />
          <button className={'doc-tool' + (fmt.ul ? ' on' : '')} onMouseDown={hold} onClick={() => run('insertUnorderedList')} aria-label="Bulleted list"><Icon name="list" size={17} /></button>
          <button className={'doc-tool' + (fmt.ol ? ' on' : '')} onMouseDown={hold} onClick={() => run('insertOrderedList')} aria-label="Numbered list"><Icon name="list-ol" size={17} /></button>
          {ALIGN.map(a => (
            <button key={a.id} className={'doc-tool' + (fmt.align === a.id ? ' on' : '')} onMouseDown={hold} onClick={() => run(a.cmd)} aria-label={'Align ' + a.id}>
              <Icon name={a.icon} size={17} />
            </button>
          ))}
          <span className="doc-div" />
          <button className="doc-tool" onMouseDown={hold} onClick={pickImage} aria-label="Insert image"><Icon name="image" size={17} /></button>
          <button className="doc-tool" onMouseDown={hold} onClick={clearFmt} aria-label="Clear formatting"><span className="doc-clear">T✕</span></button>
        </div>

        {pop === 'block' && (
          <Popover onClose={() => setPop(null)}>
            {BLOCKS.map(b => <button key={b.tag} className={'pop-item blk-' + b.tag.toLowerCase()} onMouseDown={hold} onClick={() => setBlock(b.tag)}>{b.label}</button>)}
          </Popover>
        )}
        {pop === 'font' && (
          <Popover onClose={() => setPop(null)}>
            {FONTS.map(f => <button key={f.label} className="pop-item" style={{ fontFamily: f.css }} onMouseDown={hold} onClick={() => setFont(f.css)}>{f.label}</button>)}
          </Popover>
        )}
        {pop === 'size' && (
          <Popover onClose={() => setPop(null)}>
            {SIZES.map(s => <button key={s.v} className="pop-item" onMouseDown={hold} onClick={() => setSize(s.v)}>{s.label}</button>)}
          </Popover>
        )}
        {pop === 'text' && (
          <Popover onClose={() => setPop(null)}>
            <div className="pop-colours">
              {TEXT_COLORS.map(c => <button key={c} className="pop-swatch" style={{ background: c }} onMouseDown={hold} onClick={() => setColor(c)} aria-label={'Text ' + c} />)}
            </div>
          </Popover>
        )}
        {pop === 'highlight' && (
          <Popover onClose={() => setPop(null)}>
            <div className="pop-colours">
              <button className="pop-swatch none" onMouseDown={hold} onClick={() => setHighlight('transparent')} aria-label="No highlight"><Icon name="close" size={14} /></button>
              {HI_COLORS.map(c => <button key={c} className="pop-swatch" style={{ background: c }} onMouseDown={hold} onClick={() => setHighlight(c)} aria-label={'Highlight ' + c} />)}
            </div>
          </Popover>
        )}
      </div>

      <div className={'note-sheet doc-sheet' + (tint ? ' tinted' : '')}>
        <textarea
          className="note-title-input"
          rows={1}
          value={n.title}
          onChange={e => commit({ title: oneLine(e.target.value) })}
          onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }}
          placeholder="Title"
          aria-label="Title"
        />
        <div
          ref={ref}
          className="doc-surface"
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label="Document body"
          data-ph="Write your document…"
          onInput={onInput}
          onPaste={onPaste}
          onDrop={onDrop}
          onClick={onEditorClick}
          onBlur={saveNow}
        />
      </div>

      <section className="note-colours">
        <div className="eyebrow">Colour<span className="eyebrow-count">{colour.label}</span></div>
        <div className="note-swatches" role="group" aria-label="Colour">
          {COLORS.map(c => (
            <button
              key={c.id}
              className={'swatch' + (n.color === c.id ? ' on' : '') + (c.hex ? '' : ' plain')}
              style={c.hex ? { background: c.hex } : undefined}
              onClick={() => commit({ color: c.id })}
              title={c.label} aria-label={c.label} aria-pressed={n.color === c.id}
            >{n.color === c.id ? <Icon name="check-mark" size={16} /> : null}</button>
          ))}
        </div>
      </section>

      <p className="hint note-saved">Saved as you type{note.updatedAt ? ` · edited ${edited(note.updatedAt)}` : ''}.</p>

      {/* hidden inputs for inserting and replacing images */}
      <input ref={fileRef} type="file" accept="image/*" multiple hidden
        onChange={e => { onFiles(e.target.files); e.target.value = ''; }} />
      <input ref={replaceRef} type="file" accept="image/*" hidden
        onChange={e => { onReplace(e.target.files); e.target.value = ''; }} />

      {/* the image toolbar, when one is selected */}
      {selFig && (
        <div className="doc-imgbar" role="toolbar" aria-label="Image">
          <div className="doc-imgbar-row">
            <button className="imgbtn" onClick={() => setAlign('left')} aria-label="Float left"><Icon name="align-left" size={16} /></button>
            <button className="imgbtn" onClick={() => setAlign('center')} aria-label="Centre"><Icon name="align-center" size={16} /></button>
            <button className="imgbtn" onClick={() => setAlign('right')} aria-label="Float right"><Icon name="align-right" size={16} /></button>
            <button className="imgbtn" onClick={() => setAlign('full')} aria-label="Full width"><Icon name="align-justify" size={16} /></button>
            <span className="doc-div" />
            <button className="imgbtn" onClick={openCrop} aria-label="Crop"><Icon name="crop" size={16} /></button>
            <button className="imgbtn" onClick={rotate} aria-label="Rotate"><Icon name="rotate" size={16} /></button>
            <button className="imgbtn" onClick={captionFocus} aria-label="Caption"><Icon name="text" size={16} /></button>
            <button className="imgbtn" onClick={replaceImage} aria-label="Replace"><Icon name="image" size={16} /></button>
            <span className="spacer" />
            <button className="imgbtn danger" onClick={removeFigure} aria-label="Remove image"><Icon name="close" size={16} /></button>
          </div>
          <div className="doc-imgbar-row">
            <span className="imgbar-label">Size</span>
            <input className="imgbar-range" type="range" min="20" max="100" step="1" value={imgW}
              onChange={e => setImgWidth(Number(e.target.value))} aria-label="Image width" />
            <span className="imgbar-pct">{imgW}%</span>
            <button className="btn ghost tiny" onClick={clearFigure}>Done</button>
          </div>
        </div>
      )}

      {cropSrc && <ImageCropper src={cropSrc} onApply={applyCrop} onCancel={() => setCropSrc(null)} />}

      {menu && (
        <ActionSheet
          title={n.title || 'Untitled document'}
          subtitle="Document"
          onClose={() => setMenu(false)}
          actions={[
            { id: 'delete', label: 'Delete', danger: true, hint: 'Removes it everywhere, on both devices', run: async () => onDelete() }
          ]}
        />
      )}
    </div>
  );
}

// A small popover under the toolbar. Closes on an outside tap; its own buttons
// hold the caret (onMouseDown preventDefault) so a command lands on the text.
function Popover({ children, onClose }) {
  useEffect(() => {
    const onDown = e => { if (!e.target.closest || !e.target.closest('.doc-pop')) onClose(); };
    // next tick, so the opening click doesn't immediately close it
    const t = setTimeout(() => document.addEventListener('pointerdown', onDown), 0);
    return () => { clearTimeout(t); document.removeEventListener('pointerdown', onDown); };
  }, [onClose]);
  return <div className="doc-pop">{children}</div>;
}
