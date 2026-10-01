// scratch: unit tests for Survival's ladder — the stage ramp and the endless
// round list built from it.
import { allEntries, glossIn } from './src/modules/vocab/deck.js';
import {
  SURVIVAL_LENGTH, SURVIVAL_LIVES, SURVIVAL_WRITTEN_AT, buildSurvival, judgeTyped, playable, survivalStage
} from './src/modules/vocab/games.js';

let failed = 0;
const ok = (cond, name) => { if (!cond) { failed++; console.log('FAIL  ' + name); } else console.log('ok    ' + name); };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), `${name}  (${JSON.stringify(a)} vs ${JSON.stringify(b)})`);

const deck = allEntries();
const de = deck.filter(e => e.lang === 'de');

// --- the ramp --------------------------------------------------------------
eq(survivalStage(0).mode, 'choice', 'it opens on multiple choice');
eq(survivalStage(SURVIVAL_WRITTEN_AT - 1).mode, 'choice', 'right up to the switch');
eq(survivalStage(SURVIVAL_WRITTEN_AT).mode, 'typing', 'then turns written');
eq(survivalStage(500).mode, 'typing', 'and stays written');
ok(SURVIVAL_LIVES === 3, 'three lives');
ok(survivalStage(0).label && survivalStage(99).label, 'both stages are named on screen');

// --- the ladder ------------------------------------------------------------
{
  const rounds = buildSurvival(de, de, { seed: 1 });
  eq(rounds.length, SURVIVAL_LENGTH, 'a full ladder is built up front');
  ok(rounds.every((r, n) => r.stage === survivalStage(n).mode), 'every round matches the stage for its position');
  eq(rounds.filter(r => r.stage === 'choice').length, SURVIVAL_WRITTEN_AT, 'the first eight are multiple choice');
  ok(rounds.slice(0, SURVIVAL_WRITTEN_AT).every(r => r.options && r.options.length === 4),
    'and each has four options');
  ok(rounds.slice(SURVIVAL_WRITTEN_AT).every(r => !r.options), 'the written ones have none');
  ok(rounds.every(r => r.prompt && r.answer), 'no round has a blank side');
  ok(rounds.every(r => r.entry), 'every round knows its word');
  eq(buildSurvival(de, de, { seed: 1 }).map(r => r.id), buildSurvival(de, de, { seed: 1 }).map(r => r.id),
     'seeded and reproducible');
}

// the deck cycles rather than running out — a five-word deck is legitimate
{
  const five = de.slice(0, 5);
  const rounds = buildSurvival(five, de, { seed: 2 });
  eq(rounds.length, SURVIVAL_LENGTH, 'five words still fill a full ladder');
  eq(new Set(rounds.map(r => r.entry.w)).size, 5, 'by coming round again');
  const firstFive = rounds.slice(0, 5).map(r => r.entry.w);
  eq(new Set(firstFive).size, 5, 'each of the five before any repeats');
  eq(firstFive, five.map(e => e.w), 'in the weighted order given, first time through');
  const second = rounds.slice(5, 10).map(r => r.entry.w);
  ok(second.join() !== firstFive.join(), 'and reshuffled on the way round again');
}

// a single word is survivable too
{
  const one = [de[0]];
  const rounds = buildSurvival(one, de, { seed: 3 });
  eq(rounds.length, SURVIVAL_LENGTH, 'one word fills a ladder');
  ok(rounds.every(r => r.entry.w === de[0].w), 'with the same word every time');
}

// --- Joker -----------------------------------------------------------------
{
  const rounds = buildSurvival(deck, deck, { seed: 4, joker: true });
  eq(rounds.length, SURVIVAL_LENGTH, 'Joker fills a ladder');
  ok(rounds.every(r => r.promptLang !== r.answerLang), 'every round crosses two languages');
  ok(rounds.every(r => r.prompt && r.answer), 'nothing is blank');
  ok(rounds.every(r => r.answer === glossIn(r.entry, r.answerLang)), 'and the answer is the right gloss');
  const written = rounds.filter(r => r.stage === 'typing');
  let good = 0;
  for (const r of written) if (judgeTyped(r.answer, r.answer) === 'right') good++;
  eq(good, written.length, `every written Joker round accepts its own answer (${written.length})`);

  // a word with nothing to cross to is skipped, not rendered blank
  const lonely = { lang: 'de', w: 'Alleinstellung', pos: 'n', def: 'd', ex: 'e', tr: {} };
  const mixed = buildSurvival([lonely, ...deck.slice(0, 10)], deck, { seed: 5, joker: true });
  ok(!mixed.some(r => r.entry.w === 'Alleinstellung'), 'the unglossed word never appears');
  ok(mixed.length > 0, 'and the ladder is built anyway');
}

// --- degenerate input ------------------------------------------------------
eq(buildSurvival([], de, { seed: 1 }), [], 'no deck, no ladder');
eq(buildSurvival(null, de, { seed: 1 }), [], 'a missing deck does not crash');
{
  // nothing buildable at all: it must return rather than spin
  const lonely = [{ lang: 'de', w: 'x', pos: 'n', def: 'd', ex: 'e', tr: {} }];
  const started = Date.now();
  const rounds = buildSurvival(lonely, lonely, { seed: 1, joker: true });
  ok(Date.now() - started < 2000, 'an unbuildable deck gives up quickly rather than spinning');
  eq(rounds.length, 0, 'and produces nothing rather than something broken');
}

// --- playability -----------------------------------------------------------
eq(playable('survival', { deck: de, pool: de, mode: 'de' }).ok, true, 'a language is survivable');
eq(playable('survival', { deck: [], pool: de, mode: 'de' }).ok, false, 'an empty filter is not');
eq(playable('survival', { deck: de.slice(0, 1), pool: de, mode: 'de' }).ok, true,
   'one word against a full pool is');
eq(playable('survival', { deck: de.slice(0, 2), pool: de.slice(0, 2), mode: 'de' }).ok, false,
   'two words with nothing behind them are not');

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
