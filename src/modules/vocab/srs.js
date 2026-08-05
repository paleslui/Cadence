// modules/vocab/srs.js — when a word should come back.
//
// A pure review scheduler over the stats the module already keeps. The level
// (−3…+3, levels.js, untouched) says how well a word sits right now; this file
// only derives HOW LONG that answer is trusted: a struggling word is due again
// tomorrow, a +3 word can rest a week. Right/wrong never changes here — only
// levels.js moves a level, and only through the shells' report().
//
// Persistence, decided deliberately: there is NO new storage key. Due-ness
// derives entirely from each record's `last` timestamp inside vocab.stats —
// which already syncs — so the review queue is the same on every device by
// construction, and answering a word anywhere (a review, the Arcade, the
// cards) refreshes `last` and clears it from the queue naturally. A separate
// "reviewed on" ledger would be a second clock that could disagree with the
// first.
//
// Everything takes `todayKey` as a parameter, so the whole file is
// deterministic under test.
import { statKey } from './deck.js';
import { clampLevel } from './levels.js';

// Days a level's answer is trusted before the word is asked for again.
// Below zero the trust is gone — those come back daily until they climb.
export const INTERVALS = { '-3': 1, '-2': 1, '-1': 1, 0: 1, 1: 2, 2: 4, 3: 8 };

export function intervalFor(level) {
  return INTERVALS[clampLevel(level)];
}

// --- local-day arithmetic ---------------------------------------------------
const pad = n => String(n).padStart(2, '0');
const toKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };

/** Whole local days from `aKey` to `bKey` (positive when b is later). */
export function daysBetween(aKey, bKey) {
  return Math.round((fromKey(bKey) - fromKey(aKey)) / 86400000);
}

/** The local day a record was last answered on, or null if it never was
 *  (or its timestamp is unreadable — treated as never, not as due). */
export function lastKeyOf(record) {
  if (!record || !record.last) return null;
  const d = new Date(record.last);
  if (Number.isNaN(d.getTime())) return null;
  return toKey(d);
}

/**
 * Is this record due today? Never-answered words are NOT due: meeting new
 * words is the daily four's job and the Arcade's — review only re-asks what
 * has an answer to re-check.
 */
export function isDue(record, todayKey) {
  if (!record || !(record.seen > 0)) return false;
  const lastKey = lastKeyOf(record);
  if (!lastKey) return false;
  return daysBetween(lastKey, todayKey) >= intervalFor(record.level);
}

/** The day this record next comes due, or null for never-answered ones. */
export function dueKeyOf(record) {
  const lastKey = lastKeyOf(record);
  if (!record || !(record.seen > 0) || !lastKey) return null;
  const d = fromKey(lastKey);
  d.setDate(d.getDate() + intervalFor(record.level));
  return toKey(d);
}

/**
 * Every entry due today, most urgent first: furthest overdue, then lowest
 * level, then a stable key — so the same inputs always give the same deck,
 * and a ten-question session eats the queue from the worst end.
 */
export function dueWords(entries, stats, todayKey) {
  const s = stats || {};
  const scored = [];
  for (const e of entries || []) {
    const rec = s[statKey(e)];
    if (!isDue(rec, todayKey)) continue;
    scored.push({
      e,
      over: daysBetween(lastKeyOf(rec), todayKey) - intervalFor(rec.level),
      level: clampLevel(rec.level)
    });
  }
  scored.sort((a, b) =>
    b.over - a.over || a.level - b.level || statKey(a.e).localeCompare(statKey(b.e)));
  return scored.map(x => x.e);
}

/** The dashboard's one line: how many are due, and when the next one lands
 *  if none are. */
export function dueSummary(entries, stats, todayKey) {
  const s = stats || {};
  let due = 0;
  let next = null;
  for (const e of entries || []) {
    const rec = s[statKey(e)];
    if (isDue(rec, todayKey)) { due++; continue; }
    const at = dueKeyOf(rec);
    if (at && (next === null || at < next)) next = at;
  }
  return { due, next };
}
