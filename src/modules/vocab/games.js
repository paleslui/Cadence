// modules/vocab/games.js — the Arcade's pure logic.
//
// What a mode is, what a session may draw on, whether a given game can be
// played with the words currently selected, and what a finished run amounts to.
// No React and no storage here, so all of it is testable on its own.
import { LABELS, LANGS, allEntries, glossIn, langsFor } from './deck.js';
import { LEVEL_FILTERS, filterByLevel, playOrder } from './levels.js';

// One entry per game, added as each is built. The blurb is what the menu shows
// under the name — a game nobody can describe in a line is a game nobody plays.
export const GAMES = [
  { id: 'test', label: 'Test', blurb: 'Multiple choice, both ways round. The calm one.' }
];

export function gameById(id) {
  return GAMES.find(g => g.id === id) || null;
}

// A mode is a language — everything in it — or Joker, which crosses them.
export const MODES = [
  ...LANGS.map(l => ({ id: l, label: LABELS[l] })),
  { id: 'joker', label: 'Joker' }
];

export const isJoker = mode => mode === 'joker';

export function modeLabel(mode) {
  return isJoker(mode) ? 'Joker' : (LABELS[mode] || mode);
}

// --- what the Arcade last had open -----------------------------------------

export const ARCADE_DEFAULTS = { game: GAMES[0].id, mode: LANGS[0], level: 'all' };

// Device-local, and read back defensively: a selection saved by a later build
// (a game this one doesn't have) must not leave the menu pointing at nothing.
export function normaliseArcade(saved) {
  const s = saved || {};
  return {
    game: GAMES.some(g => g.id === s.game) ? s.game : ARCADE_DEFAULTS.game,
    mode: MODES.some(m => m.id === s.mode) ? s.mode : ARCADE_DEFAULTS.mode,
    level: LEVEL_FILTERS.some(f => f.id === s.level) ? s.level : ARCADE_DEFAULTS.level
  };
}

// --- what a session draws on -----------------------------------------------

/** Every word the mode allows, before any level filtering. */
export function modePool(mode, entries = null) {
  const all = entries || allEntries();
  return isJoker(mode) ? all : all.filter(e => e.lang === mode);
}

/**
 * The words a session actually asks about: the level filter narrows the pool,
 * then playOrder weights it so the shaky and the unseen come round first.
 *
 * Distractors keep coming from the *pool*, not from this — otherwise filtering
 * to "Struggling" would leave three words to choose between and every question
 * would be a giveaway.
 */
export function sessionDeck(pool, stats, levelId, seed = null) {
  return playOrder(filterByLevel(pool, stats, levelId), stats, { seed });
}

// --- can this be played at all ---------------------------------------------

const OK = { ok: true, why: '' };
const no = why => ({ ok: false, why });

/** Whether `gameId` can make a sensible round out of these words. */
export function playable(gameId, { deck = [], pool = [], mode = 'joker' } = {}) {
  if (!deck.length) return no('No words at this level yet — try another filter.');
  switch (gameId) {
    case 'test': return canMultipleChoice(deck, pool, mode);
    default: return OK;
  }
}

// Multiple choice needs three other words to sit beside the right answer, all
// of them readable in the answer's language.
function canMultipleChoice(deck, pool, mode) {
  if (!isJoker(mode)) {
    return pool.length >= 4
      ? OK
      : no('A fair question needs three other words in the same language.');
  }
  const enough = to => pool.filter(e => glossIn(e, to)).length >= 4;
  const ok = deck.some(e => langsFor(e).length >= 2 && langsFor(e).some(enough));
  return ok ? OK : no('Too few words share a language to make the options fair.');
}

// --- what a run amounted to ------------------------------------------------

/**
 * Fold a session's answers into one line per word: where it started, where it
 * ended, how it did on the way. A word asked twice counts once, from its level
 * at the start of the run to its level at the end — which is the only reading
 * that makes sense on a summary screen.
 */
export function sessionReport(log) {
  const byWord = new Map();
  for (const r of log || []) {
    const cur = byWord.get(r.key);
    if (cur) {
      cur.to = r.to;
      cur.asked++;
      cur.right += r.correct ? 1 : 0;
    } else {
      byWord.set(r.key, {
        key: r.key, w: r.w, lang: r.lang,
        from: r.from, to: r.to, asked: 1, right: r.correct ? 1 : 0
      });
    }
  }
  const words = [...byWord.values()];
  const rise = (a, b) => (b.to - b.from) - (a.to - a.from);
  return {
    asked: (log || []).length,
    right: (log || []).filter(r => r.correct).length,
    words,
    up: words.filter(w => w.to > w.from).sort(rise),
    down: words.filter(w => w.to < w.from).sort((a, b) => rise(b, a)),
    flat: words.filter(w => w.to === w.from)
  };
}
