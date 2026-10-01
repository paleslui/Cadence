// modules/vocab/progress.js — pure aggregation for the Progress view.
// Read-only over vocab.stats and vocab.learned: nothing here scores an answer,
// moves a level or writes a key. Every function takes today as a parameter so
// the whole file is deterministic under test.
import { levelCounts, MAX_LEVEL, MIN_LEVEL } from './levels.js';
import { LANGS, statKey } from './deck.js';

// Local date arithmetic on 'YYYY-MM-DD' keys — small enough to keep here
// rather than reaching into another module's model.
const pad = n => String(n).padStart(2, '0');
const toKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

/** Consecutive study days ending at (or just before) today. Today itself is
 *  forgiven while unticked — a streak shouldn't read 0 at breakfast. */
export function studyStreak(learned, todayKey) {
  const map = learned || {};
  let n = 0;
  let d = fromKey(todayKey);
  for (let i = 0; i < 4000; i++) {
    if (map[toKey(d)]) n++;
    else if (i > 0) break;
    d = addDays(d, -1);
  }
  return n;
}

/** The last `weeks` weeks as a Monday-first grid, chronological, the current
 *  week last. Each cell: { key, on, future } — future cells exist so the grid
 *  keeps its shape through the week. */
export function studyCalendar(learned, todayKey, weeks = 12) {
  const map = learned || {};
  const today = fromKey(todayKey);
  const monday = addDays(today, -((today.getDay() + 6) % 7));
  const out = [];
  for (let w = weeks - 1; w >= 0; w--) {
    const start = addDays(monday, -7 * w);
    out.push(Array.from({ length: 7 }, (_, i) => {
      const key = toKey(addDays(start, i));
      return { key, on: !!map[key], future: key > todayKey };
    }));
  }
  return out;
}

/**
 * The whole picture in one object:
 *   distribution  words of the bank at each level, −3…+3 (unseen sit at 0)
 *   known         how many have reached +3
 *   practised     stat records — matches the tile's "n/total practised"
 *   accuracy      lifetime right/asked over every record, null before any
 *   perLang       the same, per language
 *   streak / daysStudied  from vocab.learned
 */
export function progressSummary(entries, stats, learned, todayKey) {
  const bank = entries || [];
  const s = stats || {};
  const distribution = levelCounts(bank, s);

  let seen = 0;
  let right = 0;
  for (const rec of Object.values(s)) {
    seen += rec?.seen || 0;
    right += rec?.correct || 0;
  }

  const perLang = LANGS.map(lang => {
    const own = bank.filter(e => e.lang === lang);
    const counts = levelCounts(own, s);
    return {
      lang,
      total: own.length,
      practised: own.filter(e => (s[statKey(e)] || {}).seen > 0).length,
      known: counts[MAX_LEVEL],
      struggling: Array.from({ length: -MIN_LEVEL }, (_, i) => counts[-(i + 1)])
        .reduce((a, b) => a + b, 0)
    };
  }).filter(l => l.total > 0);

  return {
    total: bank.length,
    distribution,
    known: distribution[MAX_LEVEL],
    practised: Object.keys(s).length,
    accuracy: seen ? right / seen : null,
    perLang,
    streak: studyStreak(learned, todayKey),
    daysStudied: Object.keys(learned || {}).filter(k => (learned || {})[k]).length
  };
}
