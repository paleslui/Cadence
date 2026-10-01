// scratch: unit tests for the Type game's pure logic — prompt building and the
// lenient matcher that decides right / almost / wrong.
import { LANGS, allEntries, glossIn } from './src/modules/vocab/deck.js';
import {
  answerVariants, buildTyping, editDistance, judgeTyped, normaliseAnswer, playable
} from './src/modules/vocab/games.js';

let failed = 0;
const ok = (cond, name) => { if (!cond) { failed++; console.log('FAIL  ' + name); } else console.log('ok    ' + name); };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), `${name}  (${JSON.stringify(a)} vs ${JSON.stringify(b)})`);
const judged = (input, expected, want, name) => eq(judgeTyped(input, expected), want, name);

const deck = allEntries();
const de = deck.filter(e => e.lang === 'de');
const fr = deck.filter(e => e.lang === 'fr');

// --- normalising -----------------------------------------------------------
eq(normaliseAnswer('Gelassenheit'), 'gelassenheit', 'case is folded away');
eq(normaliseAnswer('  spaced   out  '), 'spaced out', 'whitespace is collapsed');
eq(normaliseAnswer('désinvolture'), 'desinvolture', 'accents are folded away');
eq(normaliseAnswer('Muße'), 'musse', 'ß becomes ss rather than vanishing');
eq(normaliseAnswer("envie d'ailleurs"), 'envie d ailleurs', 'punctuation becomes a gap');
eq(normaliseAnswer('(gespielte) Lässigkeit'), 'gespielte lassigkeit', 'brackets are punctuation too');
eq(normaliseAnswer(null), '', 'nothing normalises to nothing');
eq(normaliseAnswer(undefined), '', 'and so does undefined');
eq(normaliseAnswer(''), '', 'and so does empty');

// --- variants --------------------------------------------------------------
{
  const v = answerVariants('(gespielte) Lässigkeit');
  ok(v.includes('lassigkeit'), 'the bracketed word is optional');
  ok(v.includes('gespielte lassigkeit'), 'and including it is also right');
  ok(v.includes('gespielte laessigkeit'), 'ae spelling is accepted');
  const alts = answerVariants('studied nonchalance; grace that seems effortless');
  ok(alts.includes('studied nonchalance'), 'either half of a two-part gloss will do');
  ok(alts.includes('grace that seems effortless'), 'including the second half');
  eq(answerVariants(''), [], 'an empty expectation has no variants');
  eq(answerVariants(null), [], 'nor does a missing one');
}

// --- edit distance ---------------------------------------------------------
eq(editDistance('abc', 'abc'), 0, 'identical strings are zero apart');
eq(editDistance('abc', 'abd'), 1, 'one substitution');
eq(editDistance('abc', 'ab'), 1, 'one deletion');
eq(editDistance('ab', 'abc'), 1, 'one insertion');
eq(editDistance('abc', 'axc') <= 1, true, 'a middle slip is one');
ok(editDistance('abc', 'xyz', 1) > 1, 'three apart is over a cap of one');
ok(editDistance('short', 'a much longer string', 2) > 2, 'a big gap bails out early');
eq(editDistance('', ''), 0, 'two empties are zero apart');

// --- judging ---------------------------------------------------------------
judged('Gelassenheit', 'Gelassenheit', 'right', 'the word itself');
judged('gelassenheit', 'Gelassenheit', 'right', 'lower case');
judged('  Gelassenheit  ', 'Gelassenheit', 'right', 'stray spaces');
judged('desinvolture', 'désinvolture', 'right', 'without the accent');
judged('DÉSINVOLTURE', 'désinvolture', 'right', 'shouted, with the accent');
judged('Musse', 'Muße', 'right', 'ss for ß');
judged('wehmuetig', 'wehmütig', 'right', 'ue for ü');
judged('wehmutig', 'wehmütig', 'right', 'u for ü');
judged('Lässigkeit', '(gespielte) Lässigkeit', 'right', 'skipping the bracketed word');
judged('studied nonchalance', 'studied nonchalance; grace', 'right', 'one of two glosses');

judged('Gelasenheit', 'Gelassenheit', 'almost', 'one letter missing is almost');
judged('Gelassenheir', 'Gelassenheit', 'almost', 'one letter wrong is almost');
judged('Gelassenheits', 'Gelassenheit', 'almost', 'one letter too many is almost');
judged('Zuversicht', 'Gelassenheit', 'wrong', 'a different word is wrong');
judged('Glsnht', 'Gelassenheit', 'wrong', 'a mangling is wrong, not almost');
judged('', 'Gelassenheit', 'wrong', 'nothing typed is wrong');
judged('   ', 'Gelassenheit', 'wrong', 'whitespace is nothing typed');
judged('al', 'il', 'wrong', 'two short words are never almost');
judged('brulla', 'brullo', 'almost', 'six letters is long enough to be almost');
judged('mure', 'muro', 'wrong', 'four is not');

// almost is a miss, not a pass — the caller reports it as wrong
ok(judgeTyped('Gelasenheit', 'Gelassenheit') !== 'right', 'almost is not right');

// every headword in the bank recognises itself, exactly as typed
{
  let self = 0;
  for (const e of deck) if (judgeTyped(e.w, e.w) === 'right') self++;
  eq(self, deck.length, `every one of the ${deck.length} headwords matches itself`);
  let glosses = 0, total = 0;
  for (const e of deck) for (const l of LANGS) {
    const g = glossIn(e, l);
    if (!g) continue;
    total++;
    if (judgeTyped(g, g) === 'right') glosses++;
  }
  eq(glosses, total, `every gloss matches itself (${total} of them)`);
}

// --- building prompts ------------------------------------------------------
{
  const rounds = buildTyping(de, 10, 1);
  eq(rounds.length, 10, 'ten rounds from a language');
  ok(rounds.every(r => r.prompt && r.answer), 'no round has a blank side');
  ok(rounds.every(r => r.answer === r.entry.w), 'one language asks for the headword');
  ok(rounds.every(r => r.prompt === r.entry.def), 'given its definition');
  ok(rounds.every(r => r.promptLang === r.answerLang), 'and stays in one language');
  eq(rounds.map(r => r.entry.w), de.slice(0, 10).map(e => e.w), 'the weighted deck order is kept');

  const joker = buildTyping(deck, 20, 2, { joker: true });
  eq(joker.length, 20, 'twenty Joker rounds');
  ok(joker.every(r => r.promptLang !== r.answerLang), 'Joker always crosses two languages');
  ok(joker.every(r => r.prompt && r.answer), 'neither side is ever blank');
  ok(joker.every(r => r.prompt === glossIn(r.entry, r.promptLang)), 'the prompt is the word in its prompt language');
  ok(joker.every(r => r.answer === glossIn(r.entry, r.answerLang)), 'the answer is the word in its answer language');
  ok(new Set(joker.map(r => r.promptLang + '>' + r.answerLang)).size > 4, 'the pairing is re-rolled per round');
  eq(buildTyping(deck, 8, 2, { joker: true }).map(r => r.id),
     buildTyping(deck, 8, 2, { joker: true }).map(r => r.id), 'seeded and reproducible');

  // an unglossed word can be typed in its own language but not crossed
  const lonely = { lang: 'de', w: 'Alleinstellung', def: 'd', ex: 'e', tr: {} };
  eq(buildTyping([lonely], 5, 1).length, 1, 'one language can still ask for it');
  eq(buildTyping([lonely], 5, 1, { joker: true }).length, 0, 'Joker skips it rather than showing a blank');
  eq(buildTyping([], 5, 1).length, 0, 'an empty deck makes no rounds');

  // typing a whole round of answers correctly, as a player would
  let right = 0;
  for (const r of buildTyping(fr, 10, 4)) if (judgeTyped(r.answer, r.answer) === 'right') right++;
  eq(right, 10, 'a perfect French round is judged perfect');
}

// --- playability -----------------------------------------------------------
eq(playable('type', { deck: de.slice(0, 1), pool: de, mode: 'de' }).ok, true, 'one word is enough to type');
eq(playable('type', { deck: [], pool: de, mode: 'de' }).ok, false, 'no words is not');
eq(playable('type', { deck, pool: deck, mode: 'joker' }).ok, true, 'Joker typing is playable');
{
  const lonely = [{ lang: 'de', w: 'x', def: 'd', ex: 'e', tr: {} }];
  eq(playable('type', { deck: lonely, pool: lonely, mode: 'joker' }).ok, false, 'unless nothing can be crossed');
  eq(playable('type', { deck: lonely, pool: lonely, mode: 'de' }).ok, true, 'though one language still can');
}

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
