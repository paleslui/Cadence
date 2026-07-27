// modules/vocab/games.js — the Arcade's pure logic.
//
// What a mode is, what a session may draw on, whether a given game can be
// played with the words currently selected, and what a finished run amounts to.
// No React and no storage here, so all of it is testable on its own.
import { LABELS, LANGS, allEntries, glossIn, langsFor, makeRng, shuffleWith } from './deck.js';
import { LEVEL_FILTERS, filterByLevel, playOrder } from './levels.js';

// One entry per game, added as each is built. The blurb is what the menu shows
// under the name — a game nobody can describe in a line is a game nobody plays.
export const GAMES = [
  { id: 'test', label: 'Test', blurb: 'Multiple choice, both ways round. The calm one.' },
  { id: 'type', label: 'Type', blurb: 'Spell it out. No options to lean on.' }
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
    case 'type': return canType(deck, mode);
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

// Typing needs a word to ask for and, in Joker, a second language to ask it in.
function canType(deck, mode) {
  if (!isJoker(mode)) return OK;
  return deck.some(e => langsFor(e).length >= 2)
    ? OK
    : no('These words have no second language to cross to.');
}

// --- typing ----------------------------------------------------------------

/**
 * Prompts for the Type game. One language: the definition, answered with the
 * headword. Joker: the word in one language, answered in another.
 *
 * The deck arrives already weighted, so it's asked in the order given.
 */
export function buildTyping(deck, count = 10, seed = null, { joker = false } = {}) {
  const rnd = makeRng(seed);
  const out = [];
  for (const entry of deck || []) {
    if (out.length >= count) break;
    const t = joker ? jokerTyping(entry, rnd) : plainTyping(entry);
    if (t) out.push(t);                      // no second language here: skip it
  }
  return out;
}

function plainTyping(entry) {
  if (!entry.def || !entry.w) return null;
  return {
    id: entry.lang + ':' + entry.w,
    entry,
    promptLang: entry.lang,
    answerLang: entry.lang,
    prompt: entry.def,
    answer: entry.w
  };
}

function jokerTyping(entry, rnd) {
  const langs = shuffleWith(langsFor(entry), rnd);
  if (langs.length < 2) return null;
  const [from, to] = langs;
  return {
    id: entry.lang + ':' + entry.w + ':' + to,
    entry,
    promptLang: from,
    answerLang: to,
    prompt: glossIn(entry, from),
    answer: glossIn(entry, to)
  };
}

// --- judging what was typed ------------------------------------------------

// Fold away everything that isn't the word: case, accents, punctuation, and
// runs of spaces. Typing "gelassenheit" for "Gelassenheit" is knowing the word;
// so is typing "desinvolture" without reaching for the accent key.
// ß is spelled out rather than dropped — it decomposes to nothing under NFD,
// and "Musse" is what someone without a German keyboard will type for "Muße".
export function normaliseAnswer(text) {
  return String(text == null ? '' : text)
    .replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// The other German convention: ä→ae, not ä→a. Both readings are accepted, so
// "Wehmuetig" and "Wehmutig" are equally right.
const spellOutUmlauts = s => String(s)
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')
  .replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue');

/**
 * Everything that counts as having got this one right. A gloss often carries
 * alternatives ("studied nonchalance; grace") or an optional word in brackets
 * ("(gespielte) Lässigkeit") — both readings are the answer, and demanding the
 * exact punctuation of a dictionary entry tests typing, not vocabulary.
 */
export function answerVariants(expected) {
  const out = new Set();
  const raw = String(expected == null ? '' : expected);
  const add = s => {
    for (const v of [normaliseAnswer(s), normaliseAnswer(spellOutUmlauts(s))]) if (v) out.add(v);
  };
  add(raw);
  for (const part of raw.split(/[;/]/)) {
    const p = part.trim();
    if (!p) continue;
    add(p);
    const bare = p.replace(/\([^)]*\)/g, ' ');
    if (bare.trim() && bare.trim() !== p) add(bare);
  }
  return [...out];
}

/** Levenshtein distance, abandoned once it passes `cap` — nothing above the
 *  cap is interesting, and the early exit keeps a long gloss cheap. */
export function editDistance(a, b, cap = 2) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (row[j] < best) best = row[j];
    }
    if (best > cap) return cap + 1;
    prev = row;
  }
  return prev[b.length];
}

// A one-letter slip on a word this long is a typo, not a gap. Below it, the
// distance stops meaning anything: "brullo" and "brullà" differ by as much as
// "il" and "al".
const ALMOST_MIN = 5;

/**
 * 'right' | 'almost' | 'wrong'. An almost is still wrong — it moves the level
 * down like any other miss. It exists so a slipped key reads as a slipped key
 * rather than as not knowing the word, which is the difference between
 * carrying on and giving up.
 */
export function judgeTyped(input, expected) {
  const got = normaliseAnswer(input);
  if (!got) return 'wrong';
  const variants = answerVariants(expected);
  if (variants.includes(got)) return 'right';
  const near = variants.some(v => v.length >= ALMOST_MIN && editDistance(got, v, 1) <= 1);
  return near ? 'almost' : 'wrong';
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
