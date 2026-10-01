// scratch: unit tests for the level system (see levels.js). Bundled with
// esbuild and run under node; not part of the app.
import {
  MIN_LEVEL, MAX_LEVEL, applyResult, clampLevel, countAtLevel, filterByLevel,
  levelCounts, levelOf, levelSign, levelTone, levelWeight, matchesLevelFilter, playOrder
} from './src/modules/vocab/levels.js';
import { allEntries, statFor, statKey } from './src/modules/vocab/deck.js';

let failed = 0;
const ok = (cond, name) => { if (!cond) { failed++; console.log('FAIL  ' + name); } else console.log('ok    ' + name); };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), `${name}  (${JSON.stringify(a)} vs ${JSON.stringify(b)})`);

const E = { lang: 'de', w: 'Fernweh', def: 'x', ex: 'y', tr: {} };
const F = { lang: 'it', w: 'sprezzatura', def: 'x', ex: 'y', tr: {} };

// --- clamping --------------------------------------------------------------
eq(clampLevel(0), 0, 'clampLevel 0');
eq(clampLevel(9), MAX_LEVEL, 'clampLevel over the top');
eq(clampLevel(-9), MIN_LEVEL, 'clampLevel under the bottom');
eq(clampLevel(undefined), 0, 'clampLevel undefined');
eq(clampLevel(null), 0, 'clampLevel null');
eq(clampLevel('2'), 2, 'clampLevel numeric string');
eq(clampLevel(NaN), 0, 'clampLevel NaN');

// --- levelOf / applyResult -------------------------------------------------
eq(levelOf({}, E), 0, 'unseen word is level 0');
eq(levelOf(null, E), 0, 'levelOf tolerates no stats at all');

let s = {};
for (let i = 0; i < 3; i++) s = applyResult(s, E, true);
eq(levelOf(s, E), 3, 'three right answers reach +3');
s = applyResult(s, E, true);
eq(levelOf(s, E), 3, 'a fourth right answer does not overshoot');
eq(s[statKey(E)].seen, 4, 'seen still counts past the ceiling');
eq(s[statKey(E)].correct, 4, 'correct still counts past the ceiling');

let d = {};
for (let i = 0; i < 5; i++) d = applyResult(d, E, false);
eq(levelOf(d, E), -3, 'five wrong answers bottom out at -3');
eq(d[statKey(E)].wrong, 5, 'wrong counter keeps counting');
eq(d[statKey(E)].correct, 0, 'correct untouched by wrong answers');
ok(typeof d[statKey(E)].last === 'string', 'last is an ISO stamp');

// one step per answer, both directions
let t = applyResult({}, E, true);
eq(levelOf(t, E), 1, 'right: 0 -> +1');
t = applyResult(t, E, false);
eq(levelOf(t, E), 0, 'wrong: +1 -> 0');
t = applyResult(t, E, false);
eq(levelOf(t, E), -1, 'wrong: 0 -> -1');

// purity + isolation between words
const before = applyResult({}, E, true);
const after = applyResult(before, F, false);
eq(levelOf(after, E), 1, 'answering one word leaves another alone');
eq(levelOf(after, F), -1, 'the other word moved');
eq(Object.keys(before).length, 1, 'applyResult does not mutate its input');

// legacy records (no level field) survive and start from 0
const legacy = { [statKey(E)]: { seen: 9, correct: 9, wrong: 0, last: '2020-01-01' } };
eq(levelOf(legacy, E), 0, 'a pre-levels record reads as level 0');
const lifted = applyResult(legacy, E, true);
eq(lifted[statKey(E)].seen, 10, 'pre-levels counters carry forward');
eq(lifted[statKey(E)].level, 1, 'pre-levels record gains a level');
eq(statFor(legacy, E).level, 0, 'statFor defaults the level');

// --- colour tokens ---------------------------------------------------------
eq(levelTone(-3), 'low3', 'tone -3');
eq(levelTone(-1), 'low1', 'tone -1');
eq(levelTone(0), 'zero', 'tone 0');
eq(levelTone(2), 'high2', 'tone +2');
eq(levelTone(99), 'high3', 'tone clamps before naming');
eq(levelSign(3), '+3', 'sign +3');
eq(levelSign(0), '0', 'sign 0');
eq(levelSign(-2), '−2', 'sign -2 uses a real minus');

// --- filters ---------------------------------------------------------------
const inFilter = id => [-3, -2, -1, 0, 1, 2, 3].filter(n => matchesLevelFilter(n, id));
eq(inFilter('all'), [-3, -2, -1, 0, 1, 2, 3], 'All matches every level');
eq(inFilter('struggling'), [-3, -2, -1], 'Struggling is -3..-1');
eq(inFilter('new'), [0], 'New is exactly 0');
eq(inFilter('learning'), [1, 2], 'Learning is +1..+2');
eq(inFilter('known'), [3], 'Known is +3 only');
eq(inFilter('nonsense'), [-3, -2, -1, 0, 1, 2, 3], 'an unknown filter lets everything through');

const deck = allEntries();
let mixed = {};
mixed = applyResult(mixed, deck[0], true);                       // +1  learning
mixed = applyResult(mixed, deck[1], false);                      // -1  struggling
for (let i = 0; i < 3; i++) mixed = applyResult(mixed, deck[2], true);   // +3 known
eq(filterByLevel(deck, mixed, 'all').length, deck.length, 'All keeps the whole deck');
eq(filterByLevel(deck, mixed, 'struggling').map(e => e.w), [deck[1].w], 'Struggling picks the one wrong word');
eq(filterByLevel(deck, mixed, 'learning').map(e => e.w), [deck[0].w], 'Learning picks the +1 word');
eq(filterByLevel(deck, mixed, 'known').map(e => e.w), [deck[2].w], 'Known picks the +3 word');
eq(filterByLevel(deck, mixed, 'new').length, deck.length - 3, 'New is everything untouched');
eq(filterByLevel([], mixed, 'known'), [], 'filtering an empty deck is empty, not a crash');
ok(filterByLevel(deck, mixed, 'all') !== deck, 'filterByLevel returns a copy');

eq(levelCounts([deck[0], deck[1], deck[2], deck[3]], mixed),
  { '-3': 0, '-2': 0, '-1': 1, 0: 1, 1: 1, 2: 0, 3: 1 }, 'levelCounts tallies each level');
eq(countAtLevel(mixed, 3), 1, 'countAtLevel finds the one +3');
eq(countAtLevel({}, 3), 0, 'countAtLevel on empty stats');

// --- weights ---------------------------------------------------------------
const weights = [-3, -2, -1, 0, 1, 2, 3].map(levelWeight);
ok(weights.every(w => w > 0), 'every level has a positive weight');
ok(weights[0] > weights[6], 'the weakest word outweighs the strongest');
ok(weights[3] > weights[6], 'an unseen word outweighs a known one');
for (let i = 1; i < weights.length; i++) ok(weights[i] <= weights[i - 1], `weight falls from ${i - 4} to ${i - 3}`);

// --- playOrder -------------------------------------------------------------
const small = deck.slice(0, 12);
eq(playOrder(small, {}, { seed: 7 }).map(e => e.w),
   playOrder(small, {}, { seed: 7 }).map(e => e.w), 'the same seed gives the same order');
ok(playOrder(small, {}, { seed: 7 }).map(e => e.w).join() !== playOrder(small, {}, { seed: 8 }).map(e => e.w).join(),
  'a different seed gives a different order');
eq(playOrder(small, {}, { seed: 1 }).length, small.length, 'every word appears');
eq(new Set(playOrder(small, {}, { seed: 1 }).map(e => e.w)).size, small.length, 'no word appears twice');
eq(playOrder(small, {}, { seed: 1, limit: 5 }).length, 5, 'limit cuts the order short');
eq(playOrder([], {}, { seed: 1 }), [], 'an empty deck gives an empty order');
eq(playOrder(small, {}, { seed: 1, limit: 99 }).length, small.length, 'a limit past the end is harmless');

// The point of the whole thing: weak and new words come round earlier than
// known ones. Averaged over many seeds so this isn't a single lucky draw.
let stats = {};
for (const e of deck.slice(0, 20)) for (let i = 0; i < 3; i++) stats = applyResult(stats, e, true);   // 20 known
for (const e of deck.slice(20, 40)) for (let i = 0; i < 3; i++) stats = applyResult(stats, e, false); // 20 struggling
const known = new Set(deck.slice(0, 20).map(statKey));
const weak = new Set(deck.slice(20, 40).map(statKey));
let sumKnown = 0, nKnown = 0, sumWeak = 0, nWeak = 0, sumNew = 0, nNew = 0;
for (let seed = 1; seed <= 200; seed++) {
  playOrder(deck, stats, { seed }).forEach((e, i) => {
    const k = statKey(e);
    if (known.has(k)) { sumKnown += i; nKnown++; }
    else if (weak.has(k)) { sumWeak += i; nWeak++; }
    else { sumNew += i; nNew++; }
  });
}
const avgKnown = sumKnown / nKnown, avgWeak = sumWeak / nWeak, avgNew = sumNew / nNew;
console.log(`      mean position — struggling ${avgWeak.toFixed(1)} · new ${avgNew.toFixed(1)} · known ${avgKnown.toFixed(1)}`);
ok(avgWeak < avgNew, 'struggling words come round before unseen ones');
ok(avgNew < avgKnown, 'unseen words come round before known ones');
ok(avgKnown - avgWeak > 15, 'the bias is substantial, not a rounding artefact');

// first-ten composition: how the first questions of a session actually look
let firstTenKnown = 0;
for (let seed = 1; seed <= 200; seed++) {
  firstTenKnown += playOrder(deck, stats, { seed, limit: 10 }).filter(e => known.has(statKey(e))).length;
}
const shareKnown = firstTenKnown / (200 * 10);
console.log(`      known words in the first ten: ${(shareKnown * 100).toFixed(1)}% (flat would be 16.7%)`);
ok(shareKnown < 0.12, 'known words are rare in the opening ten');

// --- sync: levels must ride along inside vocab.stats -----------------------
const { mergeCounters } = await import('./src/services/merge.js');

let devA = {}, devB = {};
for (let i = 0; i < 3; i++) devA = applyResult(devA, E, true);      // phone: +3
devB = applyResult(devB, E, false);                                 // laptop: -1
const both = mergeCounters(devA, devB);
eq(both[statKey(E)].level, 3, 'merged level takes the higher of the two devices');
eq(mergeCounters(devB, devA)[statKey(E)].level, 3, 'and does so whichever way round it merges');
eq(both[statKey(E)].seen, 3, 'seen still takes the max');
eq(both[statKey(E)].correct, 3, 'correct still takes the max');
eq(both[statKey(E)].wrong, 1, 'wrong still takes the max');
ok(typeof both[statKey(E)].last === 'string', 'last survives the merge');
eq(mergeCounters(both, both), both, 'merging twice changes nothing');

// negative levels merge without tripping the max rule
let sunk = {}, sunker = {};
sunk = applyResult(sunk, F, false);
for (let i = 0; i < 3; i++) sunker = applyResult(sunker, F, false);
eq(mergeCounters(sunk, sunker)[statKey(F)].level, -1, 'the less-bad level wins between two negatives');

// a device still on the old build has no level field at all
const oldDevice = { [statKey(E)]: { seen: 2, correct: 2, wrong: 0, last: '2024-01-01T00:00:00.000Z' } };
const newDevice = applyResult({}, E, true);
eq(mergeCounters(oldDevice, newDevice)[statKey(E)].level, 1, 'a level arrives from the newer device');
eq(mergeCounters(newDevice, oldDevice)[statKey(E)].level, 1, 'and is not lost merging the other way');
eq(mergeCounters(oldDevice, newDevice)[statKey(E)].seen, 2, 'the old device keeps its higher seen count');

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
