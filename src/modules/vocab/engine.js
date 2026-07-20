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

export function pickForDay(data, dayNum) {
  const out = {};
  for (const lang of data.languages || []) {
    const bank = (data.entries && data.entries[lang]) || [];
    if (!bank.length) continue;
    out[lang] = { lang, ...bank[pickIndex(lang, bank.length, dayNum)] };
  }
  return out;
}
