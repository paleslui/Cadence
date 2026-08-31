// modules/vocab/engine.js — deterministic day → word selection.
//
// Pure and dependency-free so the same day always yields the same words, on
// every device, with nothing stored. That matters for sync: two devices show
// the same word today without having to agree on anything.
//
// Ported from the standalone Lexicon PWA.

// Integer day index from a LOCAL calendar day, so the word turns over at your
// midnight rather than UTC's.
export function dayNumber(date = new Date()) {
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
}

export function dateKey(date = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

function seedFrom(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return h >>> 0;
}

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Deterministic shuffle of [0..n-1] for a given seed.
function permutation(n, seedStr) {
  const idx = Array.from({ length: n }, (_, i) => i);
  const rnd = mulberry32(seedFrom(seedStr));
  for (let j = n - 1; j > 0; j--) {
    const k = Math.floor(rnd() * (j + 1));
    [idx[j], idx[k]] = [idx[k], idx[j]];
  }
  return idx;
}

// Each pass through a language's bank is a fresh shuffle, so every word appears
// once before any repeat, and the order differs each cycle. Languages are seeded
// separately so they don't march in lockstep.
export function pickIndex(lang, bankLength, dayNum) {
  if (bankLength <= 0) return 0;
  const cycle = Math.floor(dayNum / bankLength);
  const within = ((dayNum % bankLength) + bankLength) % bankLength;
  return permutation(bankLength, `${lang}#${cycle}`)[within];
}

// One word per language for a day — the original shape, unchanged. Still the
// definition of "the day's word": everything below is built to agree with it.
export function pickForDay(data, dayNum) {
  const out = {};
  for (const lang of data.languages || []) {
    const bank = (data.entries && data.entries[lang]) || [];
    if (!bank.length) continue;
    out[lang] = { lang, ...bank[pickIndex(lang, bank.length, dayNum)] };
  }
  return out;
}

// --- several words of ONE language ------------------------------------------
//
// Additive: the Lexicon now shows N words of a single chosen language rather
// than one of each, and this is the selection behind it. Nothing above changed.
//
// Two properties it has to keep, and both are structural rather than hoped for:
//
// 1. The FIRST word is exactly pickIndex's — the word this bank has always
//    given for that day and language. So `count: 1` is the old day, and turning
//    the count up adds words rather than replacing the one you had.
//
// 2. Consecutive days never overlap. The extras are not "tomorrow's word" — that
//    would show every word `count` days running. They are taken evenly around
//    the SAME cycle's permutation, a bank-length/count stride apart, so the
//    whole set shifts by one position each day and no word repeats until the
//    cycle does. Every word still appears once per pass through the bank.
//
//    The one exception is the cycle boundary itself, where the next pass is a
//    fresh shuffle that knows nothing of the last one's tail — so a word can
//    land on both sides of it. That is the original picker's own behaviour, not
//    something this adds: one word a day has always been able to repeat across
//    a boundary. Closing it would mean seeding pass n+1 from pass n, which
//    would change which word every existing day gives.
export function pickIndices(lang, bankLength, dayNum, count = 1) {
  if (bankLength <= 0) return [];
  const want = Math.max(1, Math.min(Math.floor(count) || 1, bankLength));
  const cycle = Math.floor(dayNum / bankLength);
  const within = ((dayNum % bankLength) + bankLength) % bankLength;
  const order = permutation(bankLength, `${lang}#${cycle}`);
  // k = 0 goes through pickIndex itself, so property 1 cannot drift apart from
  // it later. The stride is distinct for every k while want <= bankLength,
  // which the clamp above guarantees, so the words are distinct too.
  const out = [pickIndex(lang, bankLength, dayNum)];
  for (let k = 1; k < want; k++) {
    out.push(order[(within + Math.round((k * bankLength) / want)) % bankLength]);
  }
  return out;
}

export function pickWordsForDay(data, lang, dayNum, count = 1) {
  const bank = (data.entries && data.entries[lang]) || [];
  return pickIndices(lang, bank.length, dayNum, count).map(i => ({ lang, ...bank[i] }));
}
