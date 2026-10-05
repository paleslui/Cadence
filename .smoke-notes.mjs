// Notes on screen: the board (empty, text and checklist cards, pinned band,
// search), and the editor (text and checklist) — rendered to markup on the
// first paint. Presentation only: the model and its sync are untouched, and
// these check that every control the board and editor had is still there.
//
// Run from the repo root (CJS bundle; every @capacitor/* aliased to the stub):
//   npx esbuild .smoke-notes.mjs --bundle --platform=node --format=cjs \
//     --jsx=automatic --loader:.js=jsx --loader:.json=json \
//     --alias:@capacitor/preferences=./.smoke-capacitor.mjs \
//     --alias:@capacitor/local-notifications=./.smoke-capacitor.mjs \
//     --alias:@capacitor/core=./.smoke-capacitor.mjs \
//     --outfile=/tmp/smoke-notes.cjs && node /tmp/smoke-notes.cjs
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NoteBoard } from './src/modules/notes/NoteBoard.jsx';
import { NoteEditor } from './src/modules/notes/NoteEditor.jsx';
import { newNote, searchNotes, sortNotes } from './src/modules/notes/model.js';

let failed = 0;
const ok = (cond, name) => { if (!cond) { failed++; console.log('FAIL  ' + name); } else console.log('ok    ' + name); };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), `${name}  (${JSON.stringify(a)} vs ${JSON.stringify(b)})`);
const render = el => renderToStaticMarkup(el).replace(/<!-- -->/g, '');
const has = (html, needle, name) => ok(html.includes(needle), name + (html.includes(needle) ? '' : `  — no "${needle}"`));
const hasNot = (html, needle, name) => ok(!html.includes(needle), name + (html.includes(needle) ? `  — found "${needle}"` : ''));
const count = (html, re) => (html.match(re) || []).length;
const noop = () => {};

const now = new Date(2026, 9, 5, 14, 20);
const t = (d, hh, mi = 0) => new Date(2026, 9, d, hh, mi).toISOString();
const notes = [
  newNote({ id: 'n1', title: 'Groceries', kind: 'list', color: 'sage', pinned: true, updatedAt: t(5, 9, 5), items: [
    { id: 'a', text: 'Oat milk', done: true }, { id: 'b', text: 'Bread', done: false }, { id: 'c', text: 'Coffee', done: false }] }),
  newNote({ id: 'n2', title: 'Cabin weekend', body: 'Board games\nSauna\nTrains on Friday', color: 'amber', pinned: true, updatedAt: t(4, 18) }),
  newNote({ id: 'n3', title: '', body: 'Call the landlord about the radiator.', updatedAt: t(3, 12) }),
  newNote({ id: 'n4', title: 'Long', body: Array.from({ length: 20 }, (_, i) => 'line ' + (i + 1)).join('\n'), updatedAt: t(2, 9) }),
  newNote({ id: 'n5', title: 'Packing', kind: 'list', updatedAt: t(1, 9), items: Array.from({ length: 9 }, (_, i) => ({ id: 'p' + i, text: 'thing ' + i, done: i < 2 })) }),
  // all ticked: the preview shows the done lines (with open ones it shows those first — model.preview)
  newNote({ id: 'n6', title: 'Done list', kind: 'list', updatedAt: t(1, 8), items: [{ id: 'd1', text: 'Charger', done: true }, { id: 'd2', text: 'Passport', done: true }] })
];

async function main() {
  // --- the board --------------------------------------------------------------
  {
    const empty = render(h(NoteBoard, { live: [], notes: [], query: '', onQuery: noop, onOpen: noop, onCreate: noop, now }));
    has(empty, 'class="empty-state"', 'board: empty → the considered nothing');
    has(empty, '<span>Note</span>', 'board: empty → start a note');
    has(empty, '<span>Checklist</span>', 'board: empty → or a checklist');
    hasNot(empty, 'Search notes', 'board: empty → no search over nothing');

    const board = render(h(NoteBoard, { live: notes, notes: sortNotes(notes), query: '', onQuery: noop, onOpen: noop, onCreate: noop, now }));
    has(board, 'aria-label="Search notes"', 'board: search');
    ok(board.indexOf('aria-label="New note"') < board.indexOf('class="note-section"'), 'board: the ways to start are above the cards');
    has(board, 'aria-label="New checklist"', 'board: …note and checklist both');
    eq(count(board, /class="note-card[ "]/g), 6, 'board: a card per note');
    has(board, '<div class="eyebrow">Pinned<span class="eyebrow-count">2</span></div>', 'board: pinned band');
    has(board, '<div class="eyebrow">Everything else<span class="eyebrow-count">4</span></div>', 'board: …and the rest');
    ok(board.indexOf('Groceries') < board.indexOf('Call the landlord'), 'board: pinned first');
    has(board, 'role="img" aria-label="Pinned"', 'board: a pinned card says so');
    // checklist cards: real boxes, ticked ones struck, a meter, "+n more"
    has(board, '<span class="note-box on" aria-hidden="true"></span><span class="note-sr">done: </span><span class="note-card-li-text">Charger</span>', 'card: a ticked line has a filled box');
    has(board, '<span class="note-box" aria-hidden="true"></span><span class="note-card-li-text">Bread</span>', 'card: an open line an empty one');
    hasNot(board, '>Oat milk<', 'card: with lines still open, the card previews those (as before)');
    has(board, 'class="note-card-li done"', 'card: …and is struck');
    has(board, '<span class="note-progress"><span class="note-sr">done </span>1/3</span>', 'card: the checklist meter');
    has(board, '+1 more', 'card: a long checklist shows six open lines and counts the open rest');
    hasNot(board.slice(board.indexOf('Groceries'), board.indexOf('Cabin weekend')), 'more', 'card: …and nothing when every open line is shown');
    has(board, '<span class="note-sr">done </span>1/3', 'card: the meter is read out');
    has(board, '<span class="note-sr">done: </span><span class="note-card-li-text">Charger</span>', 'card: a done line is read as done');
    hasNot(board, '☐', 'card: no font-glyph boxes');
    // text cards: lines kept, clamped by CSS, the edited time at the foot
    has(board, 'Board games\nSauna\nTrains on Friday', 'card: a text note keeps its line breaks');
    has(board, '<span class="note-card-foot">09:05</span>', 'card: edited today → the time');
    has(board, 'class="note-card no-title"', 'card: an untitled note is marked so its text can take the corner');
    hasNot(board, 'line 11', 'card: a long text previews ten lines at most');
    // tinted cards wear their colour
    has(board, 'style="--accent:#7E9B6A"', 'card: a coloured note wears its colour');

    const found = searchNotes(notes, 'sauna');
    const search = render(h(NoteBoard, { live: notes, notes: found, query: 'sauna', onQuery: noop, onOpen: noop, onCreate: noop, now }));
    has(search, '<div class="eyebrow">Found<span class="eyebrow-count">1 of 6</span></div>', 'search: found, of how many');
    has(search, 'aria-label="Clear search"', 'search: clearable');
    hasNot(search, '>Pinned<', 'search: no pinned band while searching');
    const none = render(h(NoteBoard, { live: notes, notes: [], query: 'zebra', onQuery: noop, onOpen: noop, onCreate: noop, now }));
    has(none, 'Nothing matches <span class="note-query">“zebra”</span>.', 'search: nothing found says what was looked for (and wraps it)');
    has(none, '<p class="note-sr" role="status">No notes match</p>', 'search: …and says so aloud');
    has(search, '<p class="note-sr" role="status">1 of 6 notes match</p>', 'search: what it found, aloud');
    has(board, '<p class="note-sr" role="status"></p>', 'board: the live line is there, quiet, before any search');
  }

  // --- the editor ---------------------------------------------------------------
  {
    const text = render(h(NoteEditor, { note: notes[1], onChange: noop, onClose: noop, onDelete: noop }));
    has(text, 'aria-label="Back to notes"', 'editor: back');
    has(text, '<span class="note-kind">Note</span>', 'editor: says what it is');
    has(text, 'aria-pressed="true" aria-label="Pinned"', 'editor: pinned → the pin is pressed (one fixed name)');
    has(text, 'aria-label="Make a checklist"', 'editor: text → can become a checklist');
    has(text, 'aria-label="More"', 'editor: more, behind which delete sits');
    has(text, 'class="note-sheet tinted"', 'editor: the writing surface in the note\'s colour');
    has(text, 'aria-label="Note body"', 'editor: the body');
    has(text, '<span class="eyebrow-count">Amber</span>', 'editor: the colour is named');
    eq(count(text, /class="swatch[ "]/g), 7, 'editor: seven colours');
    ok(/class="swatch on"[^>]*aria-pressed="true"/.test(text), 'editor: the chosen colour is pressed');
    has(text, '<textarea class="note-title-input" rows="1"', 'editor: a title that wraps rather than clips');
    has(text, 'Saved as you type · edited', 'editor: saved, and when');
    hasNot(text, 'Delete', 'editor: deleting is not a bare button');

    const list = render(h(NoteEditor, { note: notes[0], onChange: noop, onClose: noop, onDelete: noop }));
    has(list, 'Checklist<span class="note-kind-count">1/3</span>', 'editor: a checklist counts what is done');
    eq(count(list, /class="note-li[ "]/g), 3, 'editor: a row per line');
    has(list, 'aria-label="Done: Oat milk" aria-pressed="true"', 'editor: ticks are toggles, named by their line');
    has(list, 'class="note-tick"', 'editor: …with a full-size target');
    ok(/<textarea id="li-b" rows="1"/.test(list), 'editor: lines wrap rather than clip');
    eq(count(list, /aria-label="Remove line"/g), 3, 'editor: every line can be removed — visible, not on hover');
    has(list, 'class="note-add-item"', 'editor: add a line');
    has(list, 'aria-label="Make plain text"', 'editor: checklist → can become text');
  }

  console.log(failed ? `\n${failed} FAILED` : '\nall passed');
  process.exit(failed ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
