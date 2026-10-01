// scratch: unit tests for Match — grid building, the 6×6 ceiling, and the rule
// that no two cells may read the same.
import { allEntries, glossIn } from './src/modules/vocab/deck.js';
import {
  MATCH_MIN, MATCH_SIZE, MATCH_TIME, buildMatch, matchTime, normaliseAnswer, playable
} from './src/modules/vocab/games.js';

let failed = 0;
const ok = (cond, name) => { if (!cond) { failed++; console.log('FAIL  ' + name); } else console.log('ok    ' + name); };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), `${name}  (${JSON.stringify(a)} vs ${JSON.stringify(b)})`);

const deck = allEntries();
const de = deck.filter(e => e.lang === 'de');

// --- the clock -------------------------------------------------------------
eq(matchTime(MATCH_SIZE), MATCH_TIME, 'a full grid gets the full time');
eq(matchTime(3), Math.round(MATCH_TIME / 2), 'half a grid, half the time');
eq(matchTime(0), 0, 'no grid, no clock');
ok(matchTime(MATCH_SIZE) / MATCH_SIZE > 5000, 'which is more than five seconds a pair');

// --- one language ----------------------------------------------------------
{
  const g = buildMatch(de, { seed: 1 });
  eq(g.size, MATCH_SIZE, 'a six-pair grid');
  eq(g.pairs.length, MATCH_SIZE, 'with six pairs in it');
  ok(g.pairs.every(p => p.left === p.entry.w), 'the left side is the word');
  ok(g.pairs.every(p => p.right === p.entry.def), 'the right side is its meaning');
  ok(g.pairs.every(p => p.leftLang === p.rightLang), 'both in the same language');
  ok(g.pairs.every(p => p.left && p.right), 'no cell is blank');
  eq(g.leftOrder.length, MATCH_SIZE, 'six cells down the left');
  eq(g.rightOrder.length, MATCH_SIZE, 'six down the right');
  eq(new Set(g.leftOrder).size, MATCH_SIZE, 'each pair appears once on the left');
  eq(new Set(g.rightOrder).size, MATCH_SIZE, 'and once on the right');
  eq([...g.leftOrder].sort(), [...g.rightOrder].sort(), 'the two columns hold the same pairs');
  ok(g.leftOrder.join() !== g.rightOrder.join(), 'shuffled separately — the answer is not the diagonal');

  // the rule that matters: every cell reads differently from every other
  const texts = g.pairs.flatMap(p => [normaliseAnswer(p.left), normaliseAnswer(p.right)]);
  eq(new Set(texts).size, texts.length, 'no two cells in the grid read the same');
}

// --- the ceiling -----------------------------------------------------------
{
  eq(buildMatch(deck, { seed: 2 }).size, MATCH_SIZE, `${deck.length} words still make a grid of six`);
  // the grid is a toggle now (4/6/8), so the ceiling moved to eight
  eq(buildMatch(de, { seed: 2, size: 99 }).size, 8, 'asking for more than eight gets eight');
  eq(buildMatch(de, { seed: 2 }).size, MATCH_SIZE, 'and no size given is still six');
  eq(buildMatch(de, { seed: 2, size: 4 }).size, 4, 'asking for four gets four');
  eq(buildMatch(de.slice(0, 4), { seed: 2 }).size, 4, 'a four-word deck makes a four-pair grid');
  eq(buildMatch(de.slice(0, MATCH_MIN), { seed: 2 }).size, MATCH_MIN, 'the minimum grid is allowed');
  eq(buildMatch(de.slice(0, MATCH_MIN - 1), { seed: 2 }).size, 0, 'below it, no grid at all');
  eq(buildMatch(de.slice(0, MATCH_MIN - 1), { seed: 2 }).pairs, [], 'and no half-built pairs');
  eq(buildMatch([], { seed: 2 }).size, 0, 'an empty deck makes no grid');
  eq(buildMatch(null, { seed: 2 }).size, 0, 'nor does a missing one');
}

// --- Joker: the point of the whole game ------------------------------------
{
  const g = buildMatch(deck, { seed: 3, joker: true });
  eq(g.size, MATCH_SIZE, 'a full Joker grid');
  ok(g.pairs.every(p => p.leftLang !== p.rightLang), 'every pair crosses two languages');
  ok(g.pairs.every(p => p.left === glossIn(p.entry, p.leftLang)), 'the left cell is the word in its language');
  ok(g.pairs.every(p => p.right === glossIn(p.entry, p.rightLang)), 'the right cell is the same word in another');
  ok(g.pairs.every(p => p.left && p.right), 'no cell is blank');
  const texts = g.pairs.flatMap(p => [normaliseAnswer(p.left), normaliseAnswer(p.right)]);
  eq(new Set(texts).size, texts.length, 'no two cells read the same across the grid');
  // the languages should genuinely vary within one grid, not settle on a pair
  const combos = new Set(g.pairs.map(p => p.leftLang + '>' + p.rightLang));
  ok(combos.size > 1, `a grid mixes several language pairings (${[...combos].join(', ')})`);

  // over many grids, every language turns up on both sides
  const seenLeft = new Set(), seenRight = new Set();
  for (let s = 1; s <= 40; s++) {
    for (const p of buildMatch(deck, { seed: s, joker: true }).pairs) {
      seenLeft.add(p.leftLang); seenRight.add(p.rightLang);
    }
  }
  eq([...seenLeft].sort(), ['de', 'en', 'fr', 'it'], 'all four languages appear on the left');
  eq([...seenRight].sort(), ['de', 'en', 'fr', 'it'], 'and all four on the right');

  // a word with nothing to cross to can't be a Joker pair
  const lonely = [{ lang: 'de', w: 'Alleinstellung', pos: 'n', def: 'd', ex: 'e', tr: {} }, ...deck];
  ok(!buildMatch(lonely, { seed: 4, joker: true }).pairs.some(p => p.entry.w === 'Alleinstellung'),
    'and is left out of the grid rather than half-rendered');
}

// --- reproducibility -------------------------------------------------------
eq(buildMatch(de, { seed: 7 }).leftOrder, buildMatch(de, { seed: 7 }).leftOrder, 'seeded grids are identical');
ok(buildMatch(de, { seed: 7 }).leftOrder.join() !== buildMatch(de, { seed: 8 }).leftOrder.join(),
  'and different seeds differ');

// --- no duplicate-reading grid anywhere in the bank ------------------------
// The one failure a matching game can't survive is a pairing that's right in
// fact and wrong on screen. Check every grid the bank can produce.
{
  let checked = 0;
  for (let seed = 1; seed <= 120; seed++) {
    for (const joker of [false, true]) {
      for (const d of [deck, de, deck.filter(e => e.lang === 'fr'), deck.slice(seed % 100)]) {
        const g = buildMatch(d, { seed, joker });
        if (!g.size) continue;
        checked++;
        const texts = g.pairs.flatMap(p => [normaliseAnswer(p.left), normaliseAnswer(p.right)]);
        if (new Set(texts).size !== texts.length) {
          failed++;
          console.log('FAIL  duplicate cell text at seed ' + seed + (joker ? ' (joker)' : ''));
        }
        if (g.pairs.some(p => !p.left || !p.right)) { failed++; console.log('FAIL  blank cell at seed ' + seed); }
        if (g.size > MATCH_SIZE) { failed++; console.log('FAIL  oversized grid at seed ' + seed); }
      }
    }
  }
  ok(true, `${checked} grids checked for duplicate or blank cells`);
}

// --- playability -----------------------------------------------------------
eq(playable('match', { deck: de, pool: de, mode: 'de' }).ok, true, 'a language is matchable');
eq(playable('match', { deck, pool: deck, mode: 'joker' }).ok, true, 'so is Joker');
// playable now demands the *chosen* grid, so three words no longer fill the
// default six — they fill a three-grid, which the toggle no longer offers.
eq(playable('match', { deck: de.slice(0, MATCH_MIN), pool: de, mode: 'de' }).ok, false, 'three words no longer fill the default six');
eq(playable('match', { deck: de.slice(0, 4), pool: de, mode: 'de', pairs: 4 }).ok, true, 'but four fill a four-grid');
eq(playable('match', { deck: de.slice(0, 2), pool: de, mode: 'de' }).ok, false, 'two are not');
ok(playable('match', { deck: de.slice(0, 2), pool: de, mode: 'de' }).why.includes('paired'), 'and it says why');
eq(playable('match', { deck: [], pool: de, mode: 'de' }).ok, false, 'nor is nothing');

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
