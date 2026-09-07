// modules/vocab/games.js — the Arcade's pure logic.
//
// What a mode is, what a session may draw on, whether a given game can be
// played with the words currently selected, and what a finished run amounts to.
// No React and no storage here, so all of it is testable on its own.
import { LABELS, LANGS, allEntries, buildQuestions, glossIn, langsFor, makeRng, shuffleWith } from './deck.js';
import { LEVEL_FILTERS, filterByLevel, playOrder } from './levels.js';

// One entry per game, added as each is built. The blurb is what the menu shows
// under the name — a game nobody can describe in a line is a game nobody plays.
export const GAMES = [
  { id: 'learn', label: 'Learn', blurb: 'Meet the words — no pressure, no scoring.' },
  { id: 'test', label: 'Test', blurb: 'Multiple choice, both ways round. The calm one.' },
  { id: 'type', label: 'Type', blurb: 'Spell it out. No options to lean on.' },
  { id: 'cloze', label: 'Cloze', blurb: 'The word, cut out of its own sentence.' },
  { id: 'speed', label: 'Speed', blurb: 'Six seconds a word. One miss ends it.' },
  { id: 'survival', label: 'Survival', blurb: 'Three lives, no finish line. It gets harder.' },
  { id: 'match', label: 'Match', blurb: 'Words and meanings, paired against the clock.' },
  { id: 'seed', label: 'Seed', blurb: 'Pick the word’s first letters, then finish it.' }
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

/**
 * Cloze's hardness. Two grades, stored as one boolean because there are two:
 *
 *   false — "with meaning": the gap sits under PromptClue, so the sentence
 *           tests where the word goes rather than whether you remember which
 *           sentence went with which word.
 *   true  — "hard": the gapped sentence and nothing else.
 *
 * Hard is deliberately the more memory-bound of the two, and that is the
 * point rather than a defect. Without the meaning a gap is under-constrained
 * — several words fit "the ——— was overwhelming" — so part of what it asks is
 * "which word belonged to this sentence". That is recall through rote, and
 * recall through rote is worth more than not reaching for the word at all.
 * The choice is the player's, which is why it is a toggle and not a rewrite.
 *
 * Read back as a strict `=== true` so anything an older build or a
 * hand-edited restore left in the slot lands on the gentler grade.
 */
export function normaliseClozeHard(saved) {
  return saved === true;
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
export function playable(gameId, { deck = [], pool = [], mode = 'joker', pairs = MATCH_SIZE } = {}) {
  if (!deck.length) return no('No words at this level yet — try another filter.');
  switch (gameId) {
    // Learn teaches anything: a word whose sentence can't be gapped still gets
    // the copy-the-word fallback, so one word in the deck is enough.
    case 'learn': return OK;
    case 'test': return canMultipleChoice(deck, pool, mode);
    case 'type': return canType(deck, mode);
    case 'cloze': return canCloze(deck, mode);
    case 'speed': return canMultipleChoice(deck, pool, mode);
    // Survival starts on multiple choice and turns to typing later, so it needs
    // both to hold — the multiple-choice test is the stricter of the two.
    case 'survival': return canMultipleChoice(deck, pool, mode);
    case 'match': return canMatch(deck, mode, pairs);
    case 'seed': return canSeed(deck, pool);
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

// --- cloze -----------------------------------------------------------------

export const GAP = ' ——— ';   // an em-space, a rule, an em-space

// Word characters only: an apostrophe ends a token, so "L'ansia" is read as
// "L" and "ansia" rather than as one word that matches neither.
const TOKEN = /\p{L}[\p{L}\p{M}-]*/gu;

/**
 * The word's own example sentence with the word cut out of it.
 *
 * Most examples carry the headword verbatim, but not all: seven of the bank's
 * 120 inflect it ("logorare" appears as "logora", "rocambolesco" as
 * "rocambolesca"). Matching only the exact form would silently drop those
 * words from the game, so this matches on the longest shared prefix instead —
 * at least four characters, and at least 60% of the headword, which is short
 * enough to catch an inflection and long enough not to blank the wrong word.
 *
 * `ok: false` means this entry has no sentence worth gapping. Callers skip it;
 * nothing renders a sentence with no gap in it, or a gap with no sentence.
 */
export function blankExample(entry) {
  const sentence = String((entry && entry.ex) || '');
  const want = normaliseAnswer((entry && entry.w) || '');
  const miss = { ok: false, text: sentence, matched: null };
  if (!sentence || !want) return miss;

  const need = Math.min(want.length, Math.max(4, Math.ceil(want.length * 0.6)));
  let best = null;
  for (const m of sentence.matchAll(TOKEN)) {
    const token = normaliseAnswer(m[0]);
    let n = 0;
    while (n < token.length && n < want.length && token[n] === want[n]) n++;
    if (n >= need && (!best || n > best.n)) best = { n, at: m.index, len: m[0].length };
  }
  if (!best) return miss;
  return {
    ok: true,
    matched: sentence.slice(best.at, best.at + best.len),
    text: sentence.slice(0, best.at) + GAP + sentence.slice(best.at + best.len)
  };
}

/**
 * Cloze rounds. One language: the gap wants the headword back. Joker: the
 * sentence stays in its own language — you have to read it — and the gap wants
 * the word's meaning in another.
 *
 * The inflected form that was actually removed is accepted alongside the
 * headword. Asked to complete "L'ansia lo ———", answering "logora" is reading
 * the sentence correctly; insisting on the infinitive would be marking grammar.
 */
export function buildCloze(deck, count = 10, seed = null, { joker = false } = {}) {
  const rnd = makeRng(seed);
  const out = [];
  for (const entry of deck || []) {
    if (out.length >= count) break;
    const gap = blankExample(entry);
    if (!gap.ok) continue;
    const base = { entry, sentence: gap.text, sentenceLang: entry.lang, removed: gap.matched };
    if (!joker) {
      out.push({ ...base, id: statKeyish(entry), answerLang: entry.lang, answer: entry.w,
        accept: [entry.w, gap.matched] });
      continue;
    }
    const across = shuffleWith(langsFor(entry).filter(l => l !== entry.lang), rnd);
    if (!across.length) continue;                 // nothing to cross to: skip it
    const to = across[0];
    out.push({ ...base, id: statKeyish(entry) + ':' + to, answerLang: to,
      answer: glossIn(entry, to), accept: [glossIn(entry, to)] });
  }
  return out;
}

const statKeyish = entry => entry.lang + ':' + entry.w;

// A gap needs a sentence with the word in it; Joker needs somewhere to cross to.
function canCloze(deck, mode) {
  const usable = deck.filter(e => blankExample(e).ok);
  if (!usable.length) return no('No example sentence here has its word in it.');
  if (isJoker(mode) && !usable.some(e => langsFor(e).length >= 2)) {
    return no('These sentences have no second language to answer in.');
  }
  return OK;
}

// --- seed ------------------------------------------------------------------

export const SEED_OPTIONS = 4;   // one right beginning and three wrong ones
const SEED_MIN = 2;              // never a single letter — that is not a beginning
const SEED_MAX = 6;              // and never so much of the word that nothing is left

/**
 * The front of a word — roughly the first third, floored at two letters and
 * capped at six.
 *
 * The cap matters more than it looks: a third of a long word would hand over
 * most of it, and the round would stop being a choice. The floor matters for
 * the opposite reason — one letter is a coin toss between four options, not a
 * decision about a word.
 *
 * By construction this is never longer than the prefix blankExample() matched
 * on (which is at least four characters and at least 60% of the headword), so
 * the seed always fits the inflected form the gap removed as well as the
 * headword itself: ceil(n/3) ≤ max(4, ceil(0.6n)) for every n.
 */
export function seedPrefix(word) {
  const target = String(word == null ? '' : word).split(/[;/]/)[0].trim();
  if (!target) return '';
  return target.slice(0, Math.min(SEED_MAX, Math.max(SEED_MIN, Math.ceil(target.length / 3))));
}

/**
 * One round of Seed: a gapped sentence, four word-beginnings under it, and a
 * field to finish the chosen one in.
 *
 * The wrong beginnings are the fronts of other real words of the same
 * language, drawn from the pool the way every other game draws distractors —
 * so they read as words that could have been meant, not as noise. All four
 * must read differently once folded, or two options would be the same choice
 * wearing two spellings.
 *
 * **Joker asks for the headword, not a gloss** — the one place this mode
 * departs from Cloze and Type, and deliberately. The whole interaction is
 * "pick the start of a word, then finish the word", and that only means
 * something if the target *is* a word. Every one of the bank's 270 headwords
 * is a single word; 12% of its glosses are not ("studied nonchalance", "to
 * linger", "(gespielte) Lässigkeit"), and a third of a phrase is a fragment
 * rather than a beginning — finishing it would test typing, with no hint here
 * to escape into. So in Joker the deck spans all four languages and the
 * prompt language varies round to round, which is the part of Joker that
 * carries its weight; the target stays the sentence's own headword, which
 * keeps every option in the answer's language and keeps judgeTyped honest.
 */
function seedRound(entry, source, rnd) {
  const gap = blankExample(entry);
  if (!gap.ok || !entry.w) return null;
  const want = seedPrefix(entry.w);
  if (!want) return null;

  const seen = new Set([normaliseAnswer(want)]);
  const wrong = [];
  for (const other of shuffleWith(source.filter(e => e.lang === entry.lang && e.w !== entry.w), rnd)) {
    const text = seedPrefix(other.w);
    const key = normaliseAnswer(text);
    if (!text || !key || seen.has(key)) continue;
    seen.add(key);
    wrong.push({ text, correct: false });
    if (wrong.length === SEED_OPTIONS - 1) break;
  }
  if (wrong.length < SEED_OPTIONS - 1) return null;

  return {
    id: statKeyish(entry) + ':seed',
    entry,
    sentence: gap.text,
    sentenceLang: entry.lang,
    removed: gap.matched,
    answerLang: entry.lang,
    answer: entry.w,
    // the inflected form the gap removed is accepted beside the headword,
    // exactly as in Cloze — the seed is a prefix of both.
    accept: [entry.w, gap.matched],
    seed: want,
    options: shuffleWith([{ text: want, correct: true }, ...wrong], rnd)
  };
}

/** A run of Seed rounds, asked in the order the weighted deck arrived in. */
export function buildSeed(deck, pool, count = 10, seed = null, { joker = false } = {}) {
  const rnd = makeRng(seed);
  const source = (pool && pool.length ? pool : deck) || [];
  const out = [];
  for (const entry of deck || []) {
    if (out.length >= count) break;
    const round = seedRound(entry, source, rnd);
    if (round) out.push(round);        // no gap, or too few beginnings: skip it
  }
  return out;
}

// Seed needs what Cloze needs — a sentence with its word in it — plus three
// other words of that language whose fronts read differently from its own.
function canSeed(deck, pool) {
  const source = (pool && pool.length ? pool : deck) || [];
  const list = deck || [];
  if (!list.some(e => blankExample(e).ok)) {
    return no('No example sentence here has its word in it.');
  }
  return list.some(e => seedRound(e, source, makeRng(1)))
    ? OK
    : no('Too few words share a language to offer four different beginnings.');
}

// --- learn -----------------------------------------------------------------

/**
 * Rounds for Learn, the teaching mode: the front of the card shows the word
 * with everything it has — definition, glosses in the other languages — and
 * the back asks for it once, typed into its own example sentence.
 *
 * There is no joker variant. The gap sits in the entry's own sentence, so only
 * the headword (or the inflected form the gap removed, exactly as in Cloze)
 * can fill it — a cross-language gloss inside an Italian sentence would be
 * wrong, not hard. In Joker the deck simply spans all four languages.
 *
 * A word whose sentence can't be gapped is kept, not skipped: `gapped: false`
 * tells the screen to show the word itself as the prompt, so the teaching mode
 * never silently drops a word.
 */
export function buildLearn(deck, count = 10) {
  const out = [];
  for (const entry of deck || []) {
    if (out.length >= count) break;
    if (!entry.w || !entry.def) continue;
    const gap = blankExample(entry);
    out.push(gap.ok
      ? { id: statKeyish(entry), entry, gapped: true, sentence: gap.text,
          removed: gap.matched, accept: [entry.w, gap.matched] }
      : { id: statKeyish(entry), entry, gapped: false, sentence: null,
          removed: null, accept: [entry.w] });
  }
  return out;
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
 *
 * `expected` may be a list, for the places where more than one answer is
 * genuinely right — Cloze accepts the inflected form it removed as well as the
 * headword it belongs to.
 */
export function judgeTyped(input, expected) {
  const got = normaliseAnswer(input);
  if (!got) return 'wrong';
  const variants = (Array.isArray(expected) ? expected : [expected])
    .filter(Boolean)
    .flatMap(answerVariants);
  if (variants.includes(got)) return 'right';
  const near = variants.some(v => v.length >= ALMOST_MIN && editDistance(got, v, 1) <= 1);
  return near ? 'almost' : 'wrong';
}

// --- hints (Type and Cloze) ------------------------------------------------

// Two presses and no more. The first seeds the field with the front half of
// the word; the second writes the whole thing in and leaves you to confirm it.
export const TIP_NONE = 0;
export const TIP_HALF = 1;
export const TIP_FULL = 2;

const tipStep = n => Math.max(TIP_NONE, Math.min(TIP_FULL, Math.trunc(Number(n)) || TIP_NONE));

/**
 * What a round is worth, given how much of the word was handed over.
 *
 *   no hint,    right → +1     no hint,    wrong → −1   (the original scoring)
 *   half word,  right → +1     half word,  wrong → −1   (the first press is free)
 *   whole word, right → −1     whole word, wrong → −2
 *
 * The half-hint costs nothing on purpose: a first letter or two is the
 * difference between recalling a word and staring at a sentence, and charging
 * for it would just teach you to guess instead. The whole word is the opposite
 * — the answer is on screen, so confirming it cannot be worth a level, and
 * getting it wrong *with the word in front of you* is worth less than getting
 * it wrong without.
 *
 * Two properties this must keep, both tested:
 *
 *   · monotone in correctness — at every hint level, being right is worth at
 *     least as much as being wrong. Otherwise the game rewards missing.
 *   · monotone in the hint — for a fixed correctness, more help is never worth
 *     more. Otherwise the hint is a cheat rather than a cost.
 *
 * And two floors that fall out of them: a right answer never drops below −1,
 * a wrong answer never climbs above −1.
 */
export function tipDelta(tipLevel, correct) {
  if (tipStep(tipLevel) >= TIP_FULL) return correct ? -1 : -2;
  return correct ? 1 : -1;
}

/**
 * What the hint writes into the field. The seed is a prefix of the *first*
 * reading of the answer — a gloss often carries alternatives ("studied
 * nonchalance; grace"), and seeding across the semicolon would hand over two
 * answers and a punctuation mark rather than one word to finish.
 *
 * Half rounds up, so a five-letter word gives three: on a short word the
 * smaller half is barely a hint at all.
 *
 * The full seed is by construction something judgeTyped accepts — it is the
 * first alternative of the expected answer, which answerVariants always
 * carries — so the second press really does end the round if you leave it be.
 */
export function tipSeed(expected, tipLevel) {
  const target = String(expected == null ? '' : expected).split(/[;/]/)[0].trim();
  const step = tipStep(tipLevel);
  if (!target || step === TIP_NONE) return '';
  if (step >= TIP_FULL) return target;
  return target.slice(0, Math.ceil(target.length / 2));
}

// --- the clock (Speed) -----------------------------------------------------

export const TICK = 100;              // ms between clock updates
export const SPEED_START = 6000;      // the first word's allowance
export const SPEED_FLOOR = 2600;      // and the tightest it ever gets
export const SPEED_STEP = 120;        // shaved off per word cleared
export const SPEED_BONUS = 1400;      // handed back for the first right answer
export const SPEED_BONUS_STEP = 25;   // less each time
export const SPEED_BONUS_FLOOR = 500; // down to this
export const COMBO_EVERY = 3;         // right answers per step of the multiplier
export const COMBO_MAX = 5;

/** The allowance for the next word: it tightens as the run goes on. */
export function speedLimit(cleared) {
  return Math.max(SPEED_FLOOR, SPEED_START - cleared * SPEED_STEP);
}

/**
 * Time handed back for a right answer, worth less every time. Both this and
 * the allowance have to decay, and this one is the reason the game ends: with
 * a fixed bonus, anyone answering faster than the bonus is long plays forever,
 * and the ramp is decoration. Simulated at a steady 0.9s per answer, a run now
 * lasts around thirty words rather than never finishing.
 */
export function speedBonus(cleared) {
  return Math.max(SPEED_BONUS_FLOOR, SPEED_BONUS - cleared * SPEED_BONUS_STEP);
}

/**
 * The clock after a right answer. Time is *added*, not reset, so answering
 * fast buys a breath later — but never more than that word's allowance, or a
 * good opening run would bank a minute and the game would stop being one.
 */
export function speedNext(remaining, cleared) {
  return Math.min(speedLimit(cleared), Math.max(0, remaining) + speedBonus(cleared));
}

/** Every third right answer in a row is worth more. Caps, so a long run is
 *  about staying alive rather than about the number getting silly. */
export function comboMultiplier(streak) {
  return Math.min(COMBO_MAX, 1 + Math.floor(Math.max(0, streak) / COMBO_EVERY));
}

// --- survival --------------------------------------------------------------

export const SURVIVAL_LIVES = 3;
export const SURVIVAL_WRITTEN_AT = 8;   // rounds cleared before it turns to typing
export const SURVIVAL_LENGTH = 80;      // rounds built up front; nobody gets here

/**
 * What the run asks for at this point. Recognition first, because starting a
 * lives-based game on a blank field is a way of losing three lives learning
 * the rules; production later, because eight rounds in you have no excuse.
 */
export function survivalStage(cleared) {
  return cleared < SURVIVAL_WRITTEN_AT
    ? { mode: 'choice', label: 'Multiple choice' }
    : { mode: 'typing', label: 'Written' };
}

/**
 * An endless ladder of rounds, built in one go because the stage at round n
 * depends only on n. The deck is cycled and reshuffled rather than exhausted —
 * a five-word deck is a legitimate Survival deck, it just comes round often.
 *
 * A round that can't be built (no second language to cross to, too few words
 * for fair options) is skipped, never rendered half-formed.
 */
export function buildSurvival(deck, pool, { joker = false, seed = null, length = SURVIVAL_LENGTH } = {}) {
  const list = deck || [];
  if (!list.length) return [];
  const rnd = makeRng(seed);
  const rounds = [];
  for (let cycle = 0; cycle < 200 && rounds.length < length; cycle++) {
    const order = cycle === 0 ? list : shuffleWith(list, rnd);
    for (const entry of order) {
      if (rounds.length >= length) break;
      const n = rounds.length;
      const sub = seed === null ? null : seed + n + cycle * 7919;
      const stage = survivalStage(n);
      const round = stage.mode === 'typing'
        ? buildTyping([entry], 1, sub, { joker })[0]
        : buildQuestions([entry], 1, sub, { joker, pool, keepOrder: true })[0];
      if (round) rounds.push({ ...round, stage: stage.mode, round: n });
    }
  }
  return rounds;
}

// --- match -----------------------------------------------------------------

export const MATCH_SIZE = 6;          // the grid you get if you never touch the knob
export const MATCH_MIN = 3;           // below this there's nothing to work out
export const MATCH_MAX = 8;           // and above it the grid stops fitting a phone
export const MATCH_SIZES = [4, 6, 8]; // what the toggle offers
export const MATCH_TIME = 45000;      // for a full six-pair grid
export const MATCH_PENALTY = 3000;    // charged for a wrong pairing

/** The clock for a grid of this size — a short grid gets proportionally less,
 *  a long one proportionally more, so a pair is always worth the same time. */
export function matchTime(size) {
  return Math.round((MATCH_TIME * Math.max(0, size)) / MATCH_SIZE);
}

/**
 * How many pairs the grid should hold. Device-local like the rest of the
 * Arcade's knobs, and read back defensively: a value saved by another build,
 * or a hand-edited restore, must not produce a grid of 37.
 */
export function normaliseMatchPairs(saved) {
  const n = Math.floor(Number(saved));
  return MATCH_SIZES.includes(n) ? n : MATCH_SIZE;
}

/**
 * A grid of pairs. One language pairs each word with its own definition;
 * Joker pairs it with itself in another language, per pair, so a grid reads
 * Fernweh ↔ wanderlust, sprezzatura ↔ nonchalance étudiée.
 *
 * Six is the default and eight the ceiling: sixteen cells is the most that
 * fits a phone before the grid becomes a scrolling exercise, and a grid you
 * have to scroll is a memory test rather than a matching one. Four exists for
 * the other end — a warm-up, or a level filter with little in it.
 *
 * Every cell in the grid must read differently from every other, on both
 * sides. Two identical glosses would make a pairing that is right in fact and
 * wrong on screen, which is the one thing a matching game cannot survive.
 */
export function buildMatch(deck, { joker = false, seed = null, size = MATCH_SIZE } = {}) {
  const rnd = makeRng(seed);
  const want = Math.min(MATCH_MAX, Math.max(0, size));
  const pairs = [];
  const seen = new Set();
  for (const entry of deck || []) {
    if (pairs.length >= want) break;
    const p = joker ? jokerPair(entry, rnd) : plainPair(entry);
    if (!p || !p.left || !p.right) continue;
    const l = normaliseAnswer(p.left);
    const r = normaliseAnswer(p.right);
    if (!l || !r || l === r || seen.has(l) || seen.has(r)) continue;
    seen.add(l);
    seen.add(r);
    pairs.push({ id: entry.lang + ':' + entry.w, entry, ...p });
  }
  if (pairs.length < MATCH_MIN) return { size: 0, pairs: [], leftOrder: [], rightOrder: [] };
  return {
    size: pairs.length,
    pairs,
    // The two columns are shuffled separately, or the answer is the diagonal.
    leftOrder: shuffleWith(pairs.map(p => p.id), rnd),
    rightOrder: shuffleWith(pairs.map(p => p.id), rnd)
  };
}

function plainPair(entry) {
  if (!entry.w || !entry.def) return null;
  return { left: entry.w, leftLang: entry.lang, right: entry.def, rightLang: entry.lang };
}

function jokerPair(entry, rnd) {
  const langs = shuffleWith(langsFor(entry), rnd);
  if (langs.length < 2) return null;
  const [a, b] = langs;
  return { left: glossIn(entry, a), leftLang: a, right: glossIn(entry, b), rightLang: b };
}

// Both kinds of Match are defined for any word, so this only ever fails on a
// filter too narrow to fill the grid that was asked for. The grid has to be
// full: a half-empty one is a different game with the same name, and the
// toggle is right there to turn down.
function canMatch(deck, mode, pairs) {
  const want = normaliseMatchPairs(pairs);
  const grid = buildMatch(deck, { joker: isJoker(mode), seed: 1, size: want });
  return grid.size >= want
    ? OK
    : no(`Match needs ${want} words that can be paired — turn the grid down, or try another filter.`);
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
