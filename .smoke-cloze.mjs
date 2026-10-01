// scratch: unit tests for Cloze — cutting the word out of its own sentence,
// including the seven entries whose example inflects it.
import { LANGS, allEntries, glossIn } from './src/modules/vocab/deck.js';
import { GAP, blankExample, buildCloze, judgeTyped, playable } from './src/modules/vocab/games.js';
import data from './src/modules/vocab/words.json';

let failed = 0;
const ok = (cond, name) => { if (!cond) { failed++; console.log('FAIL  ' + name); } else console.log('ok    ' + name); };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), `${name}  (${JSON.stringify(a)} vs ${JSON.stringify(b)})`);

const deck = allEntries();
const de = deck.filter(e => e.lang === 'de');
const it = deck.filter(e => e.lang === 'it');
const find = w => deck.find(e => e.w === w);

// --- blanking a sentence ---------------------------------------------------
{
  const g = blankExample(find('Fernweh'));
  ok(g.ok, 'a verbatim headword is found');
  eq(g.matched, 'Fernweh', 'and reported as matched');
  eq(g.text, 'Das Foto weckte sein ' + GAP + '.', 'and cut out of the sentence, spacing intact');
  ok(!g.text.includes('Fernweh'), 'the word is not left in the gapped sentence');
  ok(g.text.includes(GAP), 'the gap is marked');
}

// the inflected seven: the whole reason this isn't a string replace
const INFLECTED = {
  rocambolesco: 'rocambolesca',
  lezioso: 'leziosi',
  abborracciare: 'abborracciato',
  arguto: 'arguta',
  logorare: 'logora',
  schwelgen: 'schwelgte',
  rocailleux: 'rocailleuse'
};
for (const [head, surface] of Object.entries(INFLECTED)) {
  const g = blankExample(find(head));
  ok(g.ok, `${head} is found in its sentence`);
  eq(g.matched, surface, `${head} is matched as "${surface}"`);
  ok(!g.text.toLowerCase().includes(surface.toLowerCase()), `and "${surface}" is gone from the gapped sentence`);
}

// every entry in the bank must gap cleanly, or be skipped — never render half-done
{
  let good = 0;
  const bad = [];
  for (const e of deck) {
    const g = blankExample(e);
    if (!g.ok) { bad.push(e.lang + ':' + e.w); continue; }
    good++;
    const [before, after] = g.text.split(GAP);
    ok(before !== undefined && after !== undefined, `${e.w}: exactly one gap`);
    if (g.text.split(GAP).length !== 2) failed++;
  }
  console.log(`      ${good}/${deck.length} of the bank can be gapped`);
  ok(bad.length === 0, 'every word in the bank can be cut out of its own sentence' + (bad.length ? ': ' + bad.join(', ') : ''));
  // the whole bank as words.json holds it, so this keeps up as the bank grows
  const bank = LANGS.reduce((n, l) => n + (data.entries[l] || []).length, 0);
  eq(good, bank, `all ${bank}`);
}

// it must not blank a word that merely starts the same way
{
  const fake = { lang: 'de', w: 'Wagemut', pos: 'n', def: 'd', ex: 'Der Wagen stand da.', tr: {} };
  eq(blankExample(fake).ok, false, 'a five-letter shared prefix is not enough to blank the wrong word');
  const real = { lang: 'de', w: 'Wagemut', pos: 'n', def: 'd', ex: 'Sein Wagemut war groß.', tr: {} };
  eq(blankExample(real).matched, 'Wagemut', 'the real word still matches');
}

// degenerate input is refused rather than crashing
eq(blankExample({ lang: 'de', w: 'x', ex: '' }).ok, false, 'no sentence, no gap');
eq(blankExample({ lang: 'de', w: '', ex: 'Something.' }).ok, false, 'no word, no gap');
eq(blankExample({}).ok, false, 'an empty entry is refused');
eq(blankExample(null).ok, false, 'a missing entry is refused');
eq(blankExample({ lang: 'de', w: 'Fernweh', ex: 'Nothing to see here.' }).ok, false,
   'a sentence without the word is refused rather than gapped at random');

// apostrophes: "L'ansia lo logora" must read as L / ansia / lo / logora
{
  const g = blankExample(find('logorare'));
  ok(g.text.startsWith("L'ansia lo"), 'the elided article survives untouched');
}

// --- rounds ----------------------------------------------------------------
{
  const rounds = buildCloze(de, 10, 1);
  eq(rounds.length, 10, 'ten rounds from a language');
  ok(rounds.every(r => r.sentence.includes(GAP)), 'every round has a gap');
  ok(rounds.every(r => r.answer === r.entry.w), 'one language wants the headword back');
  ok(rounds.every(r => r.answerLang === r.entry.lang), 'and answers in the sentence language');
  ok(rounds.every(r => !r.sentence.includes(r.removed)), 'the removed form is never left visible');
  eq(rounds.map(r => r.entry.w), de.slice(0, 10).map(e => e.w), 'the weighted order is kept');

  const joker = buildCloze(deck, 20, 2, { joker: true });
  eq(joker.length, 20, 'twenty Joker rounds');
  ok(joker.every(r => r.sentenceLang !== r.answerLang), 'Joker answers in a different language than it reads');
  ok(joker.every(r => r.sentenceLang === r.entry.lang), 'the sentence stays in the word’s own language');
  ok(joker.every(r => r.answer === glossIn(r.entry, r.answerLang)), 'and wants that word’s gloss');
  ok(joker.every(r => r.answer && r.sentence), 'nothing is blank');
  ok(new Set(joker.map(r => r.answerLang)).size > 2, 'the answer language varies round to round');
  eq(buildCloze(deck, 8, 2, { joker: true }).map(r => r.id),
     buildCloze(deck, 8, 2, { joker: true }).map(r => r.id), 'seeded and reproducible');

  const lonely = [{ lang: 'de', w: 'Wagemut', pos: 'n', def: 'd', ex: 'Sein Wagemut war groß.', tr: {} }];
  eq(buildCloze(lonely, 5, 1).length, 1, 'one language can gap an unglossed word');
  eq(buildCloze(lonely, 5, 1, { joker: true }).length, 0, 'Joker skips it rather than asking for nothing');
  eq(buildCloze([], 5, 1).length, 0, 'an empty deck makes no rounds');
}

// --- what counts as filling the gap ----------------------------------------
{
  const logora = buildCloze([find('logorare')], 1, 1)[0];
  eq(judgeTyped('logorare', logora.accept), 'right', 'the headword fills the gap');
  eq(judgeTyped('logora', logora.accept), 'right', 'so does the form actually removed from the sentence');
  eq(judgeTyped('Logora', logora.accept), 'right', 'case-insensitively');
  eq(judgeTyped('indugiare', logora.accept), 'wrong', 'a different word does not');

  // every one-language round is answerable with its own headword
  let good = 0;
  const all = buildCloze(deck, 200, 5);
  for (const r of all) if (judgeTyped(r.entry.w, r.accept) === 'right') good++;
  eq(good, all.length, `every gap accepts its own headword (${all.length} rounds)`);
  // and with the surface form that was removed
  let surface = 0;
  for (const r of all) if (judgeTyped(r.removed, r.accept) === 'right') surface++;
  eq(surface, all.length, 'and the form that was removed');

  // Joker rounds are answerable with the gloss they ask for
  const jok = buildCloze(deck, 200, 6, { joker: true });
  let crossed = 0;
  for (const r of jok) if (judgeTyped(r.answer, r.accept) === 'right') crossed++;
  eq(crossed, jok.length, `every Joker gap accepts its gloss (${jok.length} rounds)`);
}

// --- playability -----------------------------------------------------------
eq(playable('cloze', { deck: it, pool: it, mode: 'it' }).ok, true, 'a language is playable');
eq(playable('cloze', { deck: [], pool: it, mode: 'it' }).ok, false, 'nothing is not');
eq(playable('cloze', { deck, pool: deck, mode: 'joker' }).ok, true, 'Joker is playable');
{
  const gapless = [{ lang: 'de', w: 'Fernweh', def: 'd', ex: 'Nothing here.', tr: { en: 'x' } }];
  eq(playable('cloze', { deck: gapless, pool: gapless, mode: 'de' }).ok, false, 'a sentence without its word is not');
  ok(playable('cloze', { deck: gapless, pool: gapless, mode: 'de' }).why.includes('example sentence'), 'and it says why');
}

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
