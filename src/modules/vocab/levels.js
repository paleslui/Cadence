// modules/vocab/levels.js — the level system behind the Arcade.
//
// Every word carries one number, −3…+3, that moves a single step per answer:
// right pushes it up, wrong pulls it down. That's the whole model. It's not a
// spaced-repetition schedule and doesn't pretend to be — it's an honest "how am
// I doing on this word right now", and it drives three things:
//
//   · the Arcade's picker, which shows weak and unseen words far more often
//   · the level filter (Struggling / New / Learning / Known)
//   · the colour and number beside every word in Browse
//
// Levels live *inside* the existing per-word vocab.stats record, alongside
// seen/correct/wrong/last, so they sync with them and need no new collection.
import { makeRng, statFor, statKey } from './deck.js';

export const MIN_LEVEL = -3;
export const MAX_LEVEL = 3;

export const clampLevel = n =>
  Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, Math.round(Number(n) || 0)));

/** A word's current level. 0 for anything never answered. */
export function levelOf(stats, entry) {
  return clampLevel(statFor(stats, entry).level);
}

/**
 * How the third argument is read. A boolean is the original contract and the
 * one almost every caller still uses: right is worth +1, wrong −1. An object
 * is the way a game says an answer was worth something other than a step —
 * the hint system in Type and Cloze is the only thing that does, and the
 * arithmetic for it lives in games.js (`tipDelta`), never here.
 *
 * `correct` and `delta` are deliberately separate. The counters record what
 * was typed; the level records what it was worth. An answer given after the
 * whole word was handed over is still a correct answer — it just costs a
 * level rather than earning one, and inflating `wrong` for it would quietly
 * corrupt `mastery()` and the Progress tab, which count answers, not score.
 */
function resultOf(result) {
  if (result && typeof result === 'object') {
    const delta = Math.trunc(Number(result.delta));
    const d = Number.isFinite(delta) ? delta : 0;
    return { correct: 'correct' in result ? !!result.correct : d > 0, delta: d };
  }
  return { correct: !!result, delta: result ? 1 : -1 };
}

/**
 * Record one answer: counters and level move together, so a record is never
 * left half-updated. Returns a new stats map — nothing is mutated.
 *
 * `result` is a boolean (right/wrong, +1/−1 — the original and the common
 * case) or `{ correct, delta }` for an answer worth something else. This is
 * still the only place a level moves.
 *
 * On sync: mergeCounters takes the max of every numeric field, so two devices
 * that disagree about a word keep the higher level. That is acceptable and
 * deliberate — silently throwing away a hard-won +3 because the other device
 * was offline while you slipped is worse than the reverse, and one wrong
 * answer pulls it straight back down. seen/correct/wrong/last are untouched by
 * this choice; they merge exactly as they always did.
 */
export function applyResult(stats, entry, result) {
  const { correct, delta } = resultOf(result);
  const cur = statFor(stats, entry);
  return {
    ...(stats || {}),
    [statKey(entry)]: {
      seen: cur.seen + 1,
      correct: cur.correct + (correct ? 1 : 0),
      wrong: cur.wrong + (correct ? 0 : 1),
      level: clampLevel(clampLevel(cur.level) + delta),
      last: new Date().toISOString()
    }
  };
}

// --- colour ----------------------------------------------------------------

// A token, not a colour: components put it in a class name and styles.css owns
// what red, neutral and green actually are — including in the light theme,
// where the same hex would not hold contrast.
//   low3 low2 low1  ·  zero  ·  high1 high2 high3
export function levelTone(level) {
  const n = clampLevel(level);
  if (n < 0) return 'low' + -n;
  if (n > 0) return 'high' + n;
  return 'zero';
}

/** "+3", "0", "−2" — the level as it's shown, with a real minus sign. */
export function levelSign(level) {
  const n = clampLevel(level);
  if (n > 0) return '+' + n;
  if (n < 0) return '−' + -n;
  return '0';
}

// --- filtering -------------------------------------------------------------

export const LEVEL_FILTERS = [
  { id: 'all', label: 'All', hint: 'everything' },
  { id: 'struggling', label: 'Struggling', hint: '−3 to −1' },
  { id: 'new', label: 'New', hint: 'not answered yet' },
  { id: 'learning', label: 'Learning', hint: '+1 and +2' },
  { id: 'known', label: 'Known', hint: '+3' }
];

export function matchesLevelFilter(level, filterId) {
  const n = clampLevel(level);
  switch (filterId) {
    case 'struggling': return n < 0;
    case 'new': return n === 0;
    case 'learning': return n === 1 || n === 2;
    case 'known': return n >= MAX_LEVEL;
    default: return true;              // 'all', and anything unrecognised
  }
}

export function filterByLevel(deck, stats, filterId) {
  const list = deck || [];
  if (!filterId || filterId === 'all') return [...list];
  return list.filter(e => matchesLevelFilter(levelOf(stats, e), filterId));
}

/** How many words of `deck` sit at each level — for the menu's filter counts. */
export function levelCounts(deck, stats) {
  const out = {};
  for (let n = MIN_LEVEL; n <= MAX_LEVEL; n++) out[n] = 0;
  for (const e of deck || []) out[levelOf(stats, e)]++;
  return out;
}

/** How many words in the whole bank have reached `level` — for the tile. */
export function countAtLevel(stats, level) {
  return Object.values(stats || {})
    .filter(s => clampLevel(s && s.level) === clampLevel(level)).length;
}

// --- the picker ------------------------------------------------------------

// Weight per level. Unseen words (0) sit high on purpose: a word you've never
// answered is at least as urgent as one you're currently getting wrong, and
// without this a big bank would never surface its untouched half. A +3 word
// still appears — eight times less often, which is roughly the point.
const WEIGHTS = { '-3': 8, '-2': 6, '-1': 5, 0: 4, 1: 3, 2: 2, 3: 1 };

export function levelWeight(level) {
  return WEIGHTS[clampLevel(level)];
}

/**
 * A play order biased toward the words that need it: weighted sampling without
 * replacement, so every word still appears exactly once, but the weak and the
 * unseen come round early. Seedable, so tests aren't flaky.
 */
export function playOrder(deck, stats, { seed = null, limit = Infinity } = {}) {
  const rnd = makeRng(seed);
  const pool = (deck || []).map(e => ({ e, w: levelWeight(levelOf(stats, e)) }));
  const out = [];
  while (pool.length && out.length < limit) {
    let total = 0;
    for (const p of pool) total += p.w;
    let r = rnd() * total;
    let i = 0;
    for (; i < pool.length - 1; i++) {
      r -= pool[i].w;
      if (r <= 0) break;
    }
    out.push(pool.splice(i, 1)[0].e);
  }
  return out;
}
