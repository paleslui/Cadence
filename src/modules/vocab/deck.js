// modules/vocab/deck.js — deck building, scoring and per-word statistics.
// Pure functions: no React, no storage, so the study logic can be tested alone.
import data from './words.json';

export const LANGS = data.languages || ['it', 'de', 'en', 'fr'];
export const LABELS = { it: 'Italiano', de: 'Deutsch', en: 'English', fr: 'Français' };
export const ACCENTS = { it: '#D9A441', de: '#7E9B6A', en: '#B5657A', fr: '#5B84B1' };

export const statKey = entry => `${entry.lang}:${entry.w}`;

// Every entry, tagged with its language so a deck can mix languages.
export function allEntries() {
  const out = [];
  for (const lang of LANGS) for (const e of data.entries[lang] || []) out.push({ lang, ...e });
  return out;
}

// scope: 'today' | 'all' | a language code
export function buildDeck(scope, todayPicks = {}) {
  if (scope === 'today') return LANGS.map(l => todayPicks[l]).filter(Boolean);
  if (scope === 'all') return allEntries();
  return (data.entries[scope] || []).map(e => ({ lang: scope, ...e }));
}

export function deckLabel(scope) {
  if (scope === 'today') return 'Today’s words';
  if (scope === 'all') return 'Everything';
  return LABELS[scope] || scope;
}

// A seeded generator when given a seed, Math.random otherwise. Shared, so the
// shuffle here and the Arcade's weighted picker are reproducible from the same
// knob: tests pass a seed, normal use passes nothing and gets real randomness.
export function makeRng(seed = null) {
  if (seed === null || seed === undefined) return Math.random;
  let x = seed >>> 0;
  return () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; };
}

// Shuffle against a generator you already hold — so a caller drawing many
// things from one seeded stream stays deterministic across all of them.
export function shuffleWith(list, rnd) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Deterministic shuffle when given a seed, genuinely random otherwise. The seed
// exists so tests aren't flaky; normal use wants a different order every time.
export function shuffle(list, seed = null) {
  return shuffleWith(list, makeRng(seed));
}

// --- languages -------------------------------------------------------------

// A word as it reads in `lang`: its own headword in its own language, the
// stored gloss in any other. Null when that gloss is missing — every caller
// checks, because a cross-lingual question with a blank side is worse than no
// question at all.
export function glossIn(entry, lang) {
  if (!entry || !lang) return null;
  if (lang === entry.lang) return entry.w || null;
  const t = entry.tr && entry.tr[lang];
  return t ? String(t) : null;
}

/** Every language this word can be shown in — its own, plus its glosses. */
export function langsFor(entry) {
  return LANGS.filter(l => glossIn(entry, l));
}

// --- statistics ------------------------------------------------------------

// `level` joined seen/correct/wrong/last later — records written by earlier
// builds simply don't have it, so it defaults to 0 like an unseen word.
export function statFor(stats, entry) {
  const cur = (stats || {})[statKey(entry)];
  return { seen: 0, correct: 0, wrong: 0, level: 0, last: null, ...(cur || {}) };
}

// Recording an answer lives in levels.js — see applyResult(), which moves the
// counters and the word's level together so a record is never half-updated.

// A coarse confidence signal, deliberately not a spaced-repetition schedule:
// enough to show which words are shaky, without pretending to be an algorithm.
export function mastery(stats, entry) {
  const s = statFor(stats, entry);
  if (!s.seen) return { level: 'new', label: 'new', ratio: 0 };
  const ratio = s.correct / s.seen;
  if (s.seen >= 3 && ratio >= 0.8) return { level: 'strong', label: 'solid', ratio };
  if (ratio >= 0.5) return { level: 'ok', label: 'getting there', ratio };
  return { level: 'weak', label: 'shaky', ratio };
}

// --- test questions --------------------------------------------------------

// Three shapes of question, all the same object so one component can render
// any of them:
//   'meaning'  — given the word, choose its definition   (one language)
//   'word'     — given the definition, choose the word   (one language)
//   'joker'    — given the word in one language, choose it in another
//
// The rule that makes any of them worth answering: every option is in the same
// language as the right answer. Mix languages inside the options and you can
// pick the odd one out by its script alone, without knowing a thing.
//
// opts.joker      cross-lingual, with the pair of languages re-rolled per question
// opts.pool       where distractors come from, if that's wider than the deck
//                 being asked about (a level filter can leave too few to be fair)
// opts.keepOrder  take the deck in the order given — the Arcade has already
//                 weighted it toward the words that need the work
export function buildQuestions(deck, count = 10, seed = null, opts = {}) {
  const { joker = false, pool = null, keepOrder = false } = opts;
  const rnd = makeRng(seed);
  const source = (pool && pool.length ? pool : deck) || [];
  const asked = keepOrder ? [...(deck || [])] : shuffleWith(deck || [], rnd);
  const questions = [];
  for (const entry of asked) {
    if (questions.length >= count) break;
    const q = joker ? jokerQuestion(entry, source, rnd) : plainQuestion(entry, source, rnd);
    if (q) questions.push(q);                          // no fair question here: skip it
  }
  return questions;
}

function plainQuestion(entry, source, rnd) {
  const sameLang = source.filter(e => e.lang === entry.lang && e.w !== entry.w);
  if (sameLang.length < 3) return null;                // not enough to make it fair
  const kind = rnd() < 0.5 ? 'meaning' : 'word';
  const text = e => (kind === 'meaning' ? e.def : e.w);
  const distractors = pickDistractors(sameLang, text, text(entry), rnd);
  if (!distractors) return null;
  const prompt = kind === 'meaning' ? entry.w : entry.def;
  return question(entry, kind, entry.lang, entry.lang, prompt, text(entry), distractors, text, rnd);
}

// The pair of languages is chosen per question, from the ones this word
// actually has — so a missing gloss costs one pairing, never a blank prompt.
// The answer language also has to be one three other words can be glossed in,
// or the options would give it away.
function jokerQuestion(entry, source, rnd) {
  const langs = shuffleWith(langsFor(entry), rnd);
  if (langs.length < 2) return null;
  for (const to of langs) {
    const answer = glossIn(entry, to);
    const others = source.filter(e => e.w !== entry.w && glossIn(e, to));
    if (others.length < 3) continue;
    const text = e => glossIn(e, to);
    const distractors = pickDistractors(others, text, answer, rnd);
    if (!distractors) continue;
    const from = langs.find(l => l !== to);
    return question(entry, 'joker', from, to, glossIn(entry, from), answer, distractors, text, rnd);
  }
  return null;
}

// Three wrong answers that don't accidentally read as right: a bank this size
// has words glossed identically in a third language ("wanderlust" twice over),
// and two identical options is a broken question, not a hard one.
function pickDistractors(candidates, text, answer, rnd) {
  const seen = new Set([answer]);
  const out = [];
  for (const c of shuffleWith(candidates, rnd)) {
    const t = text(c);
    if (!t || seen.has(t)) continue;
    seen.add(t);
    out.push(c);
    if (out.length === 3) return out;
  }
  return null;
}

function question(entry, kind, promptLang, answerLang, prompt, answer, distractors, text, rnd) {
  return {
    id: statKey(entry) + ':' + kind + ':' + answerLang,
    kind,
    entry,
    promptLang,
    answerLang,
    prompt,
    answer,
    options: shuffleWith([entry, ...distractors], rnd).map(o => ({
      key: statKey(o),
      text: text(o),
      correct: o.w === entry.w && o.lang === entry.lang
    }))
  };
}

export function scoreLabel(correct, total) {
  if (!total) return '';
  const pct = Math.round((correct / total) * 100);
  if (pct === 100) return `${pct}% — every one`;
  if (pct >= 80) return `${pct}% — strong`;
  if (pct >= 50) return `${pct}% — getting there`;
  return `${pct}% — worth another pass`;
}
