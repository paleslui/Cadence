// scratch: render the Lexicon components to a string under node, to prove they
// mount and paint real content on the FIRST render (this app builds its decks in
// useState initialisers precisely so the first paint isn't an empty state).
import { createElement as h } from 'react';
import { renderToString } from 'react-dom/server';
import { allEntries } from './src/modules/vocab/deck.js';
import { applyResult } from './src/modules/vocab/levels.js';
import { modePool, sessionDeck } from './src/modules/vocab/games.js';
import { Flashcards } from './src/modules/vocab/Flashcards.jsx';
import { Test } from './src/modules/vocab/Test.jsx';
import { Arcade } from './src/modules/vocab/Arcade.jsx';
import { Type } from './src/modules/vocab/Type.jsx';
import { Cloze } from './src/modules/vocab/Cloze.jsx';
import { Speed } from './src/modules/vocab/Speed.jsx';
import { Survival } from './src/modules/vocab/Survival.jsx';
import { Match } from './src/modules/vocab/Match.jsx';
import { Browse } from './src/modules/vocab/Browse.jsx';
import { GameSummary, NotEnough } from './src/modules/vocab/GameSummary.jsx';

let failed = 0;
const ok = (cond, name) => { if (!cond) { failed++; console.log('FAIL  ' + name); } else console.log('ok    ' + name); };
const has = (html, needle, name) => ok(html.includes(needle), name + (html.includes(needle) ? '' : `  — no "${needle}" in ${html.slice(0, 300)}`));

const deck = allEntries();
const de = deck.filter(e => e.lang === 'de');
let stats = {};
for (let i = 0; i < 3; i++) stats = applyResult(stats, de[0], true);
for (let i = 0; i < 2; i++) stats = applyResult(stats, de[1], false);
const noop = () => {};

// --- Flashcards ------------------------------------------------------------
{
  const html = renderToString(h(Flashcards, { deck: de, stats, onStats: noop, onExit: noop }));
  has(html, 'flashcard', 'Flashcards renders a card on first paint');
  has(html, 'tap to turn over', 'Flashcards shows the front of the card');
  ok(!html.replace(/<!-- -->/g, '').includes(`All ${de.length} cards cleared`), 'Flashcards does not open on the done screen');
  const empty = renderToString(h(Flashcards, { deck: [], stats, onStats: noop, onExit: noop }));
  has(empty, 'This deck is empty', 'Flashcards handles an empty deck');
}

// --- Test ------------------------------------------------------------------
const report = () => ({ from: 0, to: 1 });
{
  const html = renderToString(h(Test, { deck: de, pool: de, joker: false, report, onEnd: noop, onExit: noop }));
  has(html, 'quiz-prompt', 'Test renders a question on first paint');
  ok((html.match(/class="quiz-option"/g) || []).length === 4, 'Test renders exactly four options');
  // React puts <!-- --> between adjacent text nodes; strip them before matching.
  has(html.replace(/<!-- -->/g, ''), '<span>1/10</span>', 'Test starts at question one of ten');
  ok(!html.includes('answer-note'), 'Test shows no answer note before anything is picked');

  const joker = renderToString(h(Test, { deck, pool: deck, joker: true, report, onEnd: noop, onExit: noop }));
  has(joker, 'Say it in', 'Joker Test names the language it wants');
  ok((joker.match(/class="quiz-option"/g) || []).length === 4, 'Joker Test renders four options');

  const tiny = renderToString(h(Test, { deck: de.slice(0, 2), pool: de.slice(0, 2), report, onEnd: noop, onExit: noop }));
  has(tiny, 'make a fair question', 'Test explains itself when the deck is too small');
}

// --- Type ------------------------------------------------------------------
{
  const html = renderToString(h(Type, { deck: de, joker: false, report, onEnd: noop, onExit: noop }));
  has(html, 'type-input', 'Type renders its field on first paint');
  has(html, 'Write it in', 'Type says which language it wants');
  has(html, 'quiz-defprompt', 'one-language Type shows the definition');
  ok(!html.includes('quiz-option'), 'Type offers no options to lean on');
  ok(!html.includes('answer-note'), 'and no verdict before anything is typed');
  has(html, 'disabled=""', 'Check is disabled until something is written');

  const joker = renderToString(h(Type, { deck, joker: true, report, onEnd: noop, onExit: noop }));
  has(joker, 'type-input', 'Joker Type renders');
  has(joker, 'quiz-word', 'and shows a word rather than a definition');

  const lonely = [{ lang: 'de', w: 'x', def: 'd', ex: 'e', tr: {} }];
  has(renderToString(h(Type, { deck: lonely, joker: true, report, onEnd: noop, onExit: noop })),
    'try another filter', 'Type bows out cleanly when nothing can be crossed');
}

// --- Cloze -----------------------------------------------------------------
{
  const html = renderToString(h(Cloze, { deck: de, joker: false, report, onEnd: noop, onExit: noop }));
  has(html, 'cloze-sentence', 'Cloze renders a sentence on first paint');
  has(html, 'cloze-gap', 'with a gap in it');
  has(html, 'Fill the gap', 'and says what to do');
  ok(!html.includes('cloze-gap filled'), 'the gap is not pre-filled');
  // the word must not be sitting in the sentence it was cut out of
  const shown = /class="cloze-sentence"[^>]*>(.*?)<\/p>/s.exec(html)[1];
  ok(!/Fernweh|Zeitgeist/.test(shown.replace(/<[^>]+>/g, '')), 'the answer is not left in the sentence');

  const joker = renderToString(h(Cloze, { deck, joker: true, report, onEnd: noop, onExit: noop }));
  has(joker, 'Fill the gap in', 'Joker Cloze names the answer language');
  has(joker, 'cloze-gap', 'and still has a gap');

  const gapless = [{ lang: 'de', w: 'Fernweh', def: 'd', ex: 'Nothing here.', tr: { en: 'x' } }];
  has(renderToString(h(Cloze, { deck: gapless, joker: false, report, onEnd: noop, onExit: noop })),
    'try another filter', 'Cloze bows out when nothing can be gapped');
}

// --- Speed -----------------------------------------------------------------
{
  const html = renderToString(h(Speed, { deck: de, pool: de, joker: false, best: 12, report, recordBest: () => false, onEnd: noop, onExit: noop }));
  has(html, 'class="clock"', 'Speed renders its clock on first paint');
  has(html, 'width:100%', 'with the bar full');
  has(html, 'quiz-option', 'and a question ready to answer');
  has(html.replace(/<!-- -->/g, ''), '0 cleared', 'starting from nothing cleared');
  has(html.replace(/<!-- -->/g, ''), '6.0s left', 'with the full six seconds');
  ok(!html.includes('clock urgent'), 'and no urgency yet');

  const joker = renderToString(h(Speed, { deck, pool: deck, joker: true, best: 0, report, recordBest: () => false, onEnd: noop, onExit: noop }));
  has(joker, 'class="clock"', 'Joker Speed renders');
  ok((joker.match(/class="quiz-option"/g) || []).length === 4, 'with four options');

  const tiny = de.slice(0, 2);
  has(renderToString(h(Speed, { deck: tiny, pool: tiny, joker: false, best: 0, report, recordBest: () => false, onEnd: noop, onExit: noop })),
    'make a fair question', 'Speed bows out when the words cannot make one');
}

// --- Survival --------------------------------------------------------------
{
  const props = { deck: de, pool: de, joker: false, best: 5, report, recordBest: () => false, onEnd: noop, onExit: noop };
  const html = renderToString(h(Survival, props));
  has(html, 'class="lives"', 'Survival shows its lives on first paint');
  ok((html.match(/class="life"/g) || []).length === 3, 'three of them, all lit');
  ok(!html.includes('life spent'), 'none spent yet');
  has(html, 'quiz-option', 'and it opens on multiple choice');
  ok(!html.includes('type-input'), 'not on a blank field');
  has(html.replace(/<!-- -->/g, ''), '0 cleared', 'from nothing cleared');
  ok(!html.includes('answer-note'), 'with no verdict yet');

  const joker = renderToString(h(Survival, { ...props, deck, pool: deck, joker: true }));
  has(joker, 'class="lives"', 'Joker Survival renders');
  ok((joker.match(/class="quiz-option"/g) || []).length === 4, 'with four options');

  const tiny = de.slice(0, 2);
  has(renderToString(h(Survival, { ...props, deck: tiny, pool: tiny })),
    'try another filter', 'Survival bows out when it cannot fill a run');
}

// --- Match -----------------------------------------------------------------
{
  const props = { deck: de, joker: false, best: 0, report, recordBest: () => false, onEnd: noop, onExit: noop };
  const html = renderToString(h(Match, props));
  has(html, 'match-grid', 'Match renders its grid on first paint');
  ok((html.match(/class="match-cell"/g) || []).length === 12, 'twelve cells, six a side');
  ok(!html.includes('match-cell done'), 'none pre-solved');
  ok(!html.includes('match-cell on'), 'and none pre-selected');
  has(html.replace(/<!-- -->/g, ''), '0/6 paired', 'nothing paired yet');
  has(html, 'class="clock"', 'with a clock running');

  const joker = renderToString(h(Match, { ...props, deck, joker: true }));
  ok((joker.match(/class="match-cell"/g) || []).length === 12, 'Joker grid is twelve cells too');
  has(joker, 'match-lang', 'and labels which language each cell is in');

  const four = renderToString(h(Match, { ...props, deck: de.slice(0, 4) }));
  ok((four.match(/class="match-cell"/g) || []).length === 8, 'a four-word deck makes an eight-cell grid');

  has(renderToString(h(Match, { ...props, deck: de.slice(0, 2) })),
    'try another filter', 'Match bows out when a grid cannot be filled');
}

// --- the shared end screen -------------------------------------------------
{
  const log = [
    { key: 'de:A', w: 'Fernweh', lang: 'de', from: 0, to: 1, correct: true },
    { key: 'de:B', w: 'Tücke', lang: 'de', from: 0, to: -1, correct: false }
  ];
  const html = renderToString(h(GameSummary, { title: 'Test', score: '8/10', detail: '80% — strong', log, onAgain: noop, onExit: noop }));
  has(html, 'Where the words went', 'the summary lists movements');
  has(html, 'Fernweh', 'the word that went up is named');
  has(html, 'lvl-high1', 'and carries its new level tone');
  has(html, 'lvl-low1', 'as does the one that went down');
  has(html.replace(/<!-- -->/g, ''), '1/2 right', 'the summary counts the answers');
  has(html, 'Play again', 'and offers another run');

  const nothing = renderToString(h(GameSummary, { title: 'Test', score: '0', log: [], onAgain: noop, onExit: noop }));
  has(nothing, 'Nothing answered', 'an abandoned run says so instead of showing an empty list');
  has(renderToString(h(NotEnough, { why: 'No words at this level yet.', onExit: noop })), 'No words at this level', 'NotEnough states the reason');
}

// --- the Arcade shell ------------------------------------------------------
{
  const settings = { arcade: { game: 'test', mode: 'de', level: 'all' }, bests: {} };
  const html = renderToString(h(Arcade, { stats, onStats: noop, settings, onSettings: noop }));
  has(html, 'class="rail-tile', 'the hall shows a rack of games');
  has(html, 'Deutsch', 'the mode chips are there');
  has(html, 'Joker', 'including Joker');
  has(html, 'Struggling', 'the level filter is there');
  // the hero's "In play" stat; with no level filter it is the whole language
  has(html.replace(/<!-- -->/g, ''), `In play</div><div class="v">${de.length}</div>`, 'and it says how many words are in play');
  ok(!html.includes('quiz-prompt'), 'the hall opens on the menu, not mid-game');

  // a filter with nothing in it must disable the chip rather than offer an empty game
  const empty = renderToString(h(Arcade, { stats: {}, onStats: noop, settings: { arcade: { game: 'test', mode: 'de', level: 'all' } }, onSettings: noop }));
  has(empty, 'disabled=""', 'empty level filters are disabled');

  const nosettings = renderToString(h(Arcade, { stats, onStats: noop, settings: {}, onSettings: noop }));
  has(nosettings, 'class="rail-tile', 'the hall renders with nothing saved yet');
}

// --- Browse ----------------------------------------------------------------
{
  const html = renderToString(h(Browse, { deck: de, stats }));
  has(html, 'browse-list', 'Browse lists the bank');
  has(html, 'class="search"', 'with its search box');
  has(html, 'filter-chips', 'and the level filter');
  has(html, 'Struggling', 'named like everywhere else');
  ok(!html.includes('dot-mastery'), 'the coarse mastery dot is gone');
  // every row carries a level badge, and the two words with history carry theirs
  ok((html.match(/class="lvl lvl-/g) || []).length === de.length, 'every row shows a level');
  has(html, 'lvl-high3', 'the word answered right three times shows +3');
  has(html, 'lvl-low2', 'the one missed twice shows -2');
  has(html, '>+3<', 'and the number itself is on screen');
  has(html.replace(/<!-- -->/g, ''), `${de.length} of ${de.length}`, 'the count is the whole language to start with');

  // filtering is a real filter, not a highlight
  const anyStats = renderToString(h(Browse, { deck: de, stats: {} }));
  ok((anyStats.match(/class="lvl lvl-zero"/g) || []).length === de.length, 'an untouched bank is all zeroes');
}

// --- a whole session, driven by hand ---------------------------------------
// Not a UI check: proof that the shell's contract (deck in, report out) holds
// end to end, and that a game's questions all come from the filtered deck.
{
  const pool = modePool('joker');
  let live = {};
  for (const e of pool.slice(0, 6)) live = applyResult(live, e, false);   // six at -1
  const sessionDeckWords = sessionDeck(pool, live, 'struggling', 3);
  ok(sessionDeckWords.length === 6, 'the struggling filter yields the six');
  const html = renderToString(h(Test, { deck: sessionDeckWords, pool, joker: true, report, onEnd: noop, onExit: noop }));
  has(html, 'quiz-prompt', 'a six-word Joker session still renders');
}

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
