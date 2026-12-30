// modules/notes/model.js — pure note logic.
// Notes sync, so every record carries the same metadata the planner's do:
// updatedAt for last-write-wins, and tombstones so a delete on one device
// isn't undone by the other copying it back.

export const COLORS = [
  { id: 'plain',  label: 'Plain',  hex: null },
  { id: 'amber',  label: 'Amber',  hex: '#E0A458' },
  { id: 'sage',   label: 'Sage',   hex: '#7E9B6A' },
  { id: 'azure',  label: 'Azure',  hex: '#5B84B1' },
  { id: 'rose',   label: 'Rose',   hex: '#B5657A' },
  { id: 'clay',   label: 'Clay',   hex: '#C4785C' },
  { id: 'slate',  label: 'Slate',  hex: '#8A8580' }
];

export const colorHex = id => (COLORS.find(c => c.id === id) || COLORS[0]).hex;

export function newNote(partial = {}) {
  const now = new Date().toISOString();
  return {
    id: 'note_' + Math.random().toString(36).slice(2, 10),
    title: '',
    body: '',
    kind: 'text',          // 'text' | 'list' | 'doc'
    items: [],             // [{ id, text, done }] when kind === 'list'
    html: '',              // rich HTML when kind === 'doc' (images inline as data URLs)
    color: 'plain',
    pinned: false,
    createdAt: now,
    updatedAt: now,
    updatedBy: null,
    deleted: false,
    deletedAt: null,
    ...partial
  };
}

export function newListItem(text = '') {
  return { id: 'li_' + Math.random().toString(36).slice(2, 8), text, done: false };
}

// --- document (rich) notes -------------------------------------------------
// A doc note keeps its content as an HTML string in `html`, images inline as
// data URLs. These helpers read it without a DOM (regex only), so the model
// stays pure and the smoke tests run in node: the board's preview and search
// both lean on them.

// Plain text of a doc, block tags turned into line breaks — for the card
// preview and for search. Base64 image data lives inside <img …> tags, which
// are stripped whole, so it never reaches the text.
export function docText(html) {
  return String(html || '')
    .replace(/<\s*br\s*\/?\s*>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|blockquote|figcaption|tr)\s*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&#39;|&apos;/gi, "'").replace(/&quot;/gi, '"')
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function docHasImage(html) { return /<img\b/i.test(String(html || '')); }

// The first image's src, for a card thumbnail. Handles single or double quotes.
export function docFirstImage(html) {
  const m = String(html || '').match(/<img\b[^>]*?\bsrc\s*=\s*(["'])(.*?)\1/i);
  return m ? m[2] : null;
}

export function isLive(n) { return !!n && !n.deleted; }
export function liveNotes(list) { return (list || []).filter(isLive); }

export function touch(note, deviceId = null) {
  return { ...note, updatedAt: new Date().toISOString(), updatedBy: deviceId || note.updatedBy || null };
}

export function tombstone(note, deviceId = null) {
  const now = new Date().toISOString();
  return { ...note, deleted: true, deletedAt: now, updatedAt: now, updatedBy: deviceId || null };
}

// A note with no title, no body and no list content is nothing at all — closing
// the editor on one shouldn't leave an empty card behind.
export function isEmpty(note) {
  if (!note) return true;
  if ((note.title || '').trim()) return false;
  if (note.kind === 'list') return !(note.items || []).some(i => (i.text || '').trim());
  if (note.kind === 'doc') return !docText(note.html) && !docHasImage(note.html);
  return !(note.body || '').trim();
}

// Pinned first, then most recently touched. Deliberately not alphabetical:
// notes are a working surface, and what you edited last is what you want.
export function sortNotes(list) {
  return [...(list || [])].sort((a, b) => {
    if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });
}

export function searchNotes(list, query) {
  const q = (query || '').trim().toLowerCase();
  if (!q) return list;
  return (list || []).filter(n =>
    (n.title || '').toLowerCase().includes(q) ||
    (n.body || '').toLowerCase().includes(q) ||
    (n.kind === 'doc' && docText(n.html).toLowerCase().includes(q)) ||
    (n.items || []).some(i => (i.text || '').toLowerCase().includes(q))
  );
}

export function listProgress(note) {
  const items = note.items || [];
  return { done: items.filter(i => i.done).length, total: items.length };
}

// A short preview for the card, so one long note doesn't push everything else
// off the screen. Checklists preview as their first few unticked lines.
export function preview(note, lines = 6) {
  if (note.kind === 'list') {
    const items = note.items || [];
    const open = items.filter(i => !i.done);
    return (open.length ? open : items).slice(0, lines);
  }
  return (note.body || '').split('\n').slice(0, lines);
}
