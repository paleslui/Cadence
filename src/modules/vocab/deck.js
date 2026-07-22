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

// Deterministic shuffle when given a seed, genuinely random otherwise. The seed
// exists so tests aren't flaky; normal use wants a different order every time.
export function shuffle(list, seed = null) {
  const a = [...list];
  let rnd = Math.random;
  if (seed !== null) {
    let x = seed >>> 0;
    rnd = () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; };
  }
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// --- statistics ------------------------------------------------------------

export function statFor(stats, entry) {
  return (stats || {})[statKey(entry)] || { seen: 0, correct: 0, wrong: 0, last: null };
}

export function recordAnswer(stats, entry, wasCorrect) {
  const key = statKey(entry);
  const cur = statFor(stats, entry);
  return {
    ...(stats || {}),
    [key]: {
      seen: cur.seen + 1,
      correct: cur.correct + (wasCorrect ? 1 : 0),
      wrong: cur.wrong + (wasCorrect ? 0 : 1),
      last: new Date().toISOString()
    }
  };
}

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

// Two directions, so you can't pass by recognising shapes alone:
//   'meaning'  — given the word, choose its definition
//   'word'     — given the definition, choose the word
// Distractors always come from the same language, otherwise the answer is
// obvious from the script alone rather than from knowing the word.
export function buildQuestions(deck, count = 10, seed = null) {
  const pool = shuffle(deck, seed);
  const questions = [];
  for (const entry of pool) {
    if (questions.length >= count) break;
    const sameLang = deck.filter(e => e.lang === entry.lang && e.w !== entry.w);
    if (sameLang.length < 3) continue;                 // not enough to make it fair
    const distractors = shuffle(sameLang, seed === null ? null : seed + questions.length).slice(0, 3);
    const kind = (seed === null ? Math.random() : ((seed + questions.length) % 2) / 2) < 0.5
      ? 'meaning' : 'word';
    const options = shuffle(
      [entry, ...distractors],
      seed === null ? null : seed + 100 + questions.length
    );
    questions.push({
      id: statKey(entry),
      kind,
      entry,
      prompt: kind === 'meaning' ? entry.w : entry.def,
      options: options.map(o => ({
        key: statKey(o),
        text: kind === 'meaning' ? o.def : o.w,
        correct: o.w === entry.w
      }))
    });
  }
  return questions;
}

export function scoreLabel(correct, total) {
  if (!total) return '';
  const pct = Math.round((correct / total) * 100);
  if (pct === 100) return `${pct}% — every one`;
  if (pct >= 80) return `${pct}% — strong`;
  if (pct >= 50) return `${pct}% — getting there`;
  return `${pct}% — worth another pass`;
}
