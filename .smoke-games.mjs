// scratch: unit tests for the Arcade's pure logic — question building
// (single-language and Joker), session pools, playability, session reports.
import {
  LANGS, allEntries, buildQuestions, glossIn, langsFor, statKey
} from './src/modules/vocab/deck.js';
import { applyResult } from './src/modules/vocab/levels.js';
import {
  ARCADE_DEFAULTS, GAMES, MODES, isJoker, modeLabel, modePool, normaliseArcade,
  playable, sessionDeck, sessionReport
} from './src/modules/vocab/games.js';
import data from './src/modules/vocab/words.json';

let failed = 0;
const ok = (cond, name) => { if (!cond) { failed++; console.log('FAIL  ' + name); } else console.log('ok    ' + name); };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), `${name}  (${JSON.stringify(a)} vs ${JSON.stringify(b)})`);

const deck = allEntries();
const de = deck.filter(e => e.lang === 'de');
// Bank sizes read straight from words.json, so they keep up as the bank grows.
const BANK = LANGS.reduce((n, l) => n + (data.entries[l] || []).length, 0);
const BANK_DE = data.entries.de.length;

// --- glosses ---------------------------------------------------------------
const fernweh = de.find(e => e.w === 'Fernweh');
eq(glossIn(fernweh, 'de'), 'Fernweh', 'a word in its own language is its headword');
eq(glossIn(fernweh, 'en'), 'wanderlust', 'a word in another language is its gloss');
eq(glossIn(fernweh, 'xx'), null, 'an unknown language has no gloss');
eq(glossIn(null, 'en'), null, 'no entry, no gloss');
eq(glossIn({ lang: 'de', w: 'x', tr: {} }, 'en'), null, 'a missing gloss is null, not empty string');
eq(langsFor(fernweh), LANGS, 'a fully glossed word is available in all four');
eq(langsFor({ lang: 'de', w: 'x', tr: { en: 'y' } }), ['de', 'en'], 'a half-glossed word offers only what it has');

// --- single-language questions ---------------------------------------------
{
  const qs = buildQuestions(de, 10, 5);
  eq(qs.length, 10, 'ten questions from a thirty-word language');
  ok(qs.every(q => q.options.length === 4), 'every question has four options');
  ok(qs.every(q => q.options.filter(o => o.correct).length === 1), 'exactly one option is right');
  ok(qs.every(q => q.options.every(o => o.text)), 'no option is blank');
  ok(qs.every(q => new Set(q.options.map(o => o.text)).size === 4), 'no two options read the same');
  ok(qs.every(q => q.prompt), 'no prompt is blank');
  ok(qs.every(q => q.promptLang === 'de' && q.answerLang === 'de'), 'one-language mode stays in one language');
  ok(qs.every(q => ['meaning', 'word'].includes(q.kind)), 'both directions, no joker');
  ok(qs.some(q => q.kind === 'meaning') && qs.some(q => q.kind === 'word'), 'both directions actually occur');
  ok(qs.every(q => q.options.find(o => o.correct).text === q.answer), 'the right option is the stated answer');
  // the answer must never be findable by elimination on language alone
  ok(qs.every(q => q.options.every(o => de.some(e => (o.text === e.def || o.text === e.w)))),
    'every option is a real German word or definition');
  eq(buildQuestions(de, 10, 5).map(q => q.id), buildQuestions(de, 10, 5).map(q => q.id), 'same seed, same questions');
  ok(buildQuestions(de, 10, 5).map(q => q.id).join() !== buildQuestions(de, 10, 6).map(q => q.id).join(), 'different seed, different questions');
  eq(buildQuestions(de, 3, 5).length, 3, 'count is respected');
  eq(buildQuestions(de.slice(0, 3), 10, 5).length, 0, 'three words cannot make a fair question');
  eq(buildQuestions([], 10, 5).length, 0, 'an empty deck yields no questions');
}

// --- Joker questions -------------------------------------------------------
{
  const qs = buildQuestions(deck, 40, 11, { joker: true });
  ok(qs.length >= 30, `Joker fills a long round (${qs.length} of 40)`);
  ok(qs.every(q => q.kind === 'joker'), 'every question is a joker');
  ok(qs.every(q => q.promptLang !== q.answerLang), 'prompt and answer are always different languages');
  ok(qs.every(q => q.prompt && q.answer), 'neither side is ever blank');
  ok(qs.every(q => q.options.length === 4), 'four options');
  ok(qs.every(q => q.options.filter(o => o.correct).length === 1), 'exactly one right option');
  ok(qs.every(q => new Set(q.options.map(o => o.text)).size === 4), 'no duplicate options across languages');
  ok(qs.every(q => q.options.every(o => o.text)), 'no blank option');
  // the rule that makes Joker fair: options are all in the ANSWER's language
  ok(qs.every(q => q.options.every(o => deck.some(e => glossIn(e, q.answerLang) === o.text))),
    'every option reads as the answer language');
  ok(qs.every(q => q.prompt === glossIn(q.entry, q.promptLang)), 'the prompt is the word in the prompt language');
  ok(qs.every(q => q.answer === glossIn(q.entry, q.answerLang)), 'the answer is the word in the answer language');
  // pairings are re-rolled, not fixed for the whole round
  ok(new Set(qs.map(q => q.promptLang + '>' + q.answerLang)).size > 4, 'the language pairing varies question to question');
  eq(buildQuestions(deck, 10, 11, { joker: true }).map(q => q.id),
     buildQuestions(deck, 10, 11, { joker: true }).map(q => q.id), 'Joker is reproducible from a seed');

  // a word with only one language can't be paired — skipped, never blank
  const lonely = { lang: 'de', w: 'Einzelgänger', def: 'd', ex: 'e', tr: {} };
  const mix = [lonely, ...deck];
  const withLonely = buildQuestions(mix, 40, 3, { joker: true });
  ok(!withLonely.some(q => q.entry.w === 'Einzelgänger'), 'an unglossed word is skipped rather than asked');
  ok(withLonely.length > 0, 'and the round is built anyway');
}

// --- the pool option: a narrow filter still gets fair distractors -----------
{
  const three = de.slice(0, 3);
  eq(buildQuestions(three, 3, 4).length, 0, 'three words alone cannot be tested');
  const qs = buildQuestions(three, 3, 4, { pool: de });
  eq(qs.length, 3, 'the same three can be tested against the wider pool');
  ok(qs.every(q => three.some(e => statKey(e) === statKey(q.entry))), 'only the chosen three are asked about');
  ok(qs.every(q => q.options.length === 4), 'and the options are still four');
}

// --- keepOrder: the weighted order must survive -----------------------------
{
  const order = de.slice(0, 6);
  const qs = buildQuestions(order, 6, 9, { keepOrder: true, pool: de });
  eq(qs.map(q => q.entry.w), order.map(e => e.w), 'keepOrder asks in the order given');
  const shuffled = buildQuestions(order, 6, 9, { pool: de });
  ok(shuffled.map(q => q.entry.w).join() !== order.map(e => e.w).join(), 'without it the order is shuffled');
}

// --- modes and pools -------------------------------------------------------
eq(MODES.map(m => m.id), [...LANGS, 'joker'], 'a mode per language, plus Joker');
ok(isJoker('joker') && !isJoker('de'), 'isJoker');
eq(modeLabel('de'), 'Deutsch', 'a language mode is named in its own language');
eq(modeLabel('joker'), 'Joker', 'Joker is named Joker');
eq(modePool('de').length, BANK_DE, 'a language mode draws on that language');
ok(modePool('de').every(e => e.lang === 'de'), 'and nothing else');
eq(modePool('joker').length, BANK, 'Joker draws on everything');

// --- persisted selections --------------------------------------------------
eq(normaliseArcade(undefined), ARCADE_DEFAULTS, 'nothing saved yet gives the defaults');
eq(normaliseArcade({}), ARCADE_DEFAULTS, 'an empty record gives the defaults');
eq(normaliseArcade({ game: 'test', mode: 'joker', level: 'struggling' }),
   { game: 'test', mode: 'joker', level: 'struggling' }, 'a valid selection is kept');
eq(normaliseArcade({ game: 'buzzword', mode: 'kl', level: 'nope' }), ARCADE_DEFAULTS,
   'a selection from another build falls back rather than pointing at nothing');
ok(GAMES.every(g => g.id && g.label && g.blurb), 'every game has a name and a line');

// --- playability -----------------------------------------------------------
{
  eq(playable('test', { deck: [], pool: de, mode: 'de' }).ok, false, 'no words, no game');
  ok(playable('test', { deck: [], pool: de, mode: 'de' }).why.includes('level'), 'and it says why');
  eq(playable('test', { deck: de, pool: de, mode: 'de' }).ok, true, 'a full language is playable');
  eq(playable('test', { deck: de.slice(0, 1), pool: de, mode: 'de' }).ok, true,
     'one word is playable when the pool can supply distractors');
  eq(playable('test', { deck: de.slice(0, 2), pool: de.slice(0, 2), mode: 'de' }).ok, false,
     'two words with nothing behind them are not');
  eq(playable('test', { deck, pool: deck, mode: 'joker' }).ok, true, 'Joker is playable on the whole bank');
  const lonely = [{ lang: 'de', w: 'x', def: 'd', ex: 'e', tr: {} }];
  eq(playable('test', { deck: lonely, pool: lonely, mode: 'joker' }).ok, false,
     'a single unglossed word cannot make a Joker question');
}

// --- session decks ---------------------------------------------------------
{
  let stats = {};
  for (const e of de.slice(0, 5)) for (let i = 0; i < 3; i++) stats = applyResult(stats, e, false);
  const pool = modePool('de');
  eq(sessionDeck(pool, stats, 'all', 1).length, BANK_DE, 'no filter, the whole language');
  eq(sessionDeck(pool, stats, 'struggling', 1).length, 5, 'the filter narrows the deck');
  ok(sessionDeck(pool, stats, 'struggling', 1).every(e => de.slice(0, 5).some(x => x.w === e.w)),
    'and narrows it to the right words');
  eq(sessionDeck(pool, stats, 'all', 1).map(e => e.w), sessionDeck(pool, stats, 'all', 1).map(e => e.w),
     'a seeded session deck is reproducible');
  // The order is weighted, not sorted: a -3 word draws at twice the weight of
  // an unseen one, so the five should land in the first five clearly more
  // often than their share of the pool would put them there. Averaged over
  // seeds — one seed's "2 of the first 5" was calibrated to the 30-word bank
  // (5 of 30); at 5 of 80 the same bias yields fewer per round, not none.
  const SEEDS = 500;
  let inFront = 0;
  for (let s = 1; s <= SEEDS; s++) {
    inFront += sessionDeck(pool, stats, 'all', s).slice(0, 5).filter(e => de.slice(0, 5).some(x => x.w === e.w)).length;
  }
  const mean = inFront / SEEDS;
  const share = 5 * 5 / pool.length;   // what an unweighted order would put in the first five
  ok(mean >= 1.25 * share,
    `the struggling five crowd the front of the deck (${mean.toFixed(2)} of the first 5 on average, ${share.toFixed(2)} unweighted)`);
}

// --- session report --------------------------------------------------------
{
  eq(sessionReport([]), { asked: 0, right: 0, words: [], up: [], down: [], flat: [] }, 'an empty log reports nothing');
  eq(sessionReport(null).asked, 0, 'a missing log does not crash');
  const log = [
    { key: 'de:A', w: 'A', lang: 'de', from: 0, to: 1, correct: true },
    { key: 'de:B', w: 'B', lang: 'de', from: 2, to: 1, correct: false },
    { key: 'de:A', w: 'A', lang: 'de', from: 1, to: 2, correct: true },
    { key: 'it:C', w: 'C', lang: 'it', from: 3, to: 3, correct: true }
  ];
  const r = sessionReport(log);
  eq(r.asked, 4, 'every answer is counted');
  eq(r.right, 3, 'right answers are counted');
  eq(r.words.length, 3, 'one line per word, not per answer');
  eq(r.up.map(w => w.w), ['A'], 'A went up');
  eq(r.up[0].from, 0, 'from where the word started the run');
  eq(r.up[0].to, 2, 'to where it ended it');
  eq(r.up[0].asked, 2, 'having been asked twice');
  eq(r.down.map(w => w.w), ['B'], 'B went down');
  eq(r.flat.map(w => w.w), ['C'], 'C held at +3');
  // biggest movers first
  const many = sessionReport([
    { key: 'a', w: 'a', lang: 'de', from: 0, to: 1, correct: true },
    { key: 'b', w: 'b', lang: 'de', from: 0, to: 1, correct: true },
    { key: 'b', w: 'b', lang: 'de', from: 1, to: 2, correct: true }
  ]);
  eq(many.up.map(w => w.w), ['b', 'a'], 'the biggest riser is listed first');
}

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
