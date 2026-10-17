// modules/vocab/weeks.js — Language Weeks: which language a calendar week is for.
//
// Every Monday-to-Sunday week belongs to one language, and the four take turns:
// a cycle of four weeks, in an order you can change. Nothing about it is
// stored. A week's language is COMPUTED from the date — whole weeks counted
// from a fixed Monday, modulo the rotation — so there is no timer to drift,
// nothing to repair after a month away, and two devices holding the same order
// agree without ever talking about it.
//
// The one stored thing is an override, `{ weekKey, lang }`, and it names the
// week it was made for. It applies to that week and to no other, so it runs out
// by itself at Monday's midnight: nothing has to remember to clear it.
//
// Pure: no React, no storage, no words. Calendar days are LOCAL — the same
// "your midnight" the day's words turn over at (engine.js dayNumber) — and
// weeks start on Monday, as they do in the planner and the calendar. A date is
// read for its local year, month and day once; everything after that is
// arithmetic on whole days, so no DST night, offset change or zone can make a
// week longer or shorter than seven days.

/** The rotation when none has been chosen: Italian, German, English, French. */
export const DEFAULT_ORDER = ['it', 'de', 'en', 'fr'];

/**
 * The Monday that position 0 of the rotation belongs to: 12 October 2026, the
 * first day of ISO week 2026-W42 — the week Language Weeks arrived, so the
 * default rotation opens on Italian there. Any Monday would do. What matters is
 * that it never moves: moving it would re-deal every week, past and future.
 * Written as a calendar day rather than an instant, so it is the same Monday in
 * every time zone.
 */
export const ANCHOR_MONDAY = '2026-10-12';

const DAY = 86400000;
const pad = n => String(n).padStart(2, '0');
const mod = (n, m) => ((n % m) + m) % m;

// The local calendar day of a value, as whole days since 1970-01-01 — or NaN
// for something that isn't a date. Takes a Date (any time of that day), a
// timestamp, or a string: 'YYYY-MM-DD…' is read as that calendar day (so a
// date key and the date part of an ISO string agree), anything else is handed
// to Date first. The day number is the same in every zone; differences
// between two are exact.
function dayNumberOf(value) {
  let y, m, d;
  const key = typeof value === 'string' && /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (key) {
    [y, m, d] = [Number(key[1]), Number(key[2]) - 1, Number(key[3])];
  } else {
    const x = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(x.getTime())) return NaN;
    [y, m, d] = [x.getFullYear(), x.getMonth(), x.getDate()];
  }
  const t = new Date(0);
  t.setUTCFullYear(y, m, d);           // not Date.UTC: that maps years 0–99 to 19xx
  return Math.floor(t.getTime() / DAY);
}

// The Monday of the week holding day number `n`. Day 0 was a Thursday.
const mondayOf = n => n - mod(n + 3, 7);

// A day number back to its calendar parts (UTC arithmetic: zone-free).
const partsOf = n => { const t = new Date(n * DAY); return [t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()]; };

// The anchor's Monday: a caller's anchor if it is a date at all (any day of its
// week counts as its Monday), the fixed one otherwise — null, garbage and
// typos never silently shift the whole rotation.
function anchorMondayOf(anchor) {
  const n = anchor == null ? NaN : dayNumberOf(anchor);
  return mondayOf(Number.isFinite(n) ? n : dayNumberOf(ANCHOR_MONDAY));
}

// A rotation as handed in, holes and non-strings dropped; the default when
// nothing usable is left. Never yields an undefined language.
function listOf(order) {
  const list = Array.isArray(order) ? order.filter(l => typeof l === 'string' && l) : [];
  return list.length ? list : DEFAULT_ORDER;
}

/** Monday 00:00 (local) of the week holding `date`. Invalid Date for a non-date. */
export function weekStartMonday(date = new Date()) {
  const n = dayNumberOf(date ?? new Date());
  if (!Number.isFinite(n)) return new Date(NaN);
  const [y, m, d] = partsOf(mondayOf(n));
  return new Date(y, m, d);
}

/**
 * Where `date` falls in its week: 0 for Monday … 6 for Sunday. The same local
 * calendar day and the same Monday weekStartMonday() reads, so a day can never
 * be the first of a week here and the last of one there. NaN for a non-date.
 */
export function weekdayIndex(date = new Date()) {
  const n = dayNumberOf(date ?? new Date());
  return Number.isFinite(n) ? n - mondayOf(n) : NaN;
}

/** Whole weeks from the anchor's week to `date`'s — negative before it; NaN for a non-date. */
export function weeksSinceAnchor(date = new Date(), anchorMonday = ANCHOR_MONDAY) {
  // Both ends are Mondays, so the difference is an exact multiple of seven.
  return (mondayOf(dayNumberOf(date ?? new Date())) - anchorMondayOf(anchorMonday)) / 7;
}

/**
 * The rotation's language for `date`'s week. Generic over the order it is
 * handed — any list cycles at its own length — and an empty or missing one
 * falls back to the default. An anchor that is not a Monday counts from the
 * Monday of its week. A non-date gets the rotation's first language.
 */
export function languageForWeek(date = new Date(), order = DEFAULT_ORDER, anchorMonday = ANCHOR_MONDAY) {
  const list = listOf(order);
  const n = weeksSinceAnchor(date, anchorMonday);
  return Number.isFinite(n) ? list[mod(n, list.length)] : list[0];
}

/**
 * ISO 8601 week key, e.g. '2026-W42'. A week belongs to the year its Thursday
 * falls in, so Thursday 31 December 2026 is '2026-W53', and so is the Sunday
 * after it; Monday 4 January 2027 opens '2027-W01'. '' for a non-date, which
 * no override can match.
 */
export function weekKey(date = new Date()) {
  const n = dayNumberOf(date ?? new Date());
  if (!Number.isFinite(n)) return '';
  const monday = mondayOf(n);
  const [year] = partsOf(monday + 3);                       // its Thursday's year
  const t = new Date(0);
  t.setUTCFullYear(year, 0, 4);                             // 4 January is always in week 1
  const week1 = mondayOf(Math.floor(t.getTime() / DAY));
  return `${year}-W${pad(1 + (monday - week1) / 7)}`;
}

/**
 * Whether a stored override decides `date`'s week: it was made for that very
 * week and names a language the rotation knows. Anything else — last week's,
 * a malformed record, a language since dropped — is simply not consulted.
 */
export function overrideApplies(override, date = new Date(), order = DEFAULT_ORDER) {
  return !!override && typeof override === 'object' && typeof override.weekKey === 'string'
    && override.weekKey !== '' && override.weekKey === weekKey(date) && listOf(order).includes(override.lang);
}

/** The language `date`'s week actually shows: its override, else the rotation's. */
export function effectiveLanguage(date = new Date(), order = DEFAULT_ORDER, anchorMonday = ANCHOR_MONDAY, override = null) {
  return overrideApplies(override, date, order)
    ? override.lang
    : languageForWeek(date, order, anchorMonday);
}

/**
 * The override to store when `lang` is picked for `date`'s week. Picking the
 * language the rotation already has is going back to it, not pinning it, so
 * that stores nothing at all (null) — as does a language the rotation lacks;
 * a caller that must tell those apart checks the language first.
 */
export function overrideFor(lang, date = new Date(), order = DEFAULT_ORDER, anchorMonday = ANCHOR_MONDAY) {
  const list = listOf(order);
  if (!list.includes(lang) || lang === languageForWeek(date, list, anchorMonday)) return null;
  const key = weekKey(date);
  return key ? { weekKey: key, lang } : null;
}

/**
 * What becomes of a stored override once the rotation or the clock has moved:
 * kept only while it still applies AND still differs from the rotation's own
 * choice, null otherwise. After a reorder that hands this week to the very
 * language it was pinned to, a kept override would be a pin nothing on screen
 * can show — it would quietly stop the week following the NEXT reorder.
 */
export function settleOverride(override, date = new Date(), order = DEFAULT_ORDER, anchorMonday = ANCHOR_MONDAY) {
  return overrideApplies(override, date, order) && override.lang !== languageForWeek(date, order, anchorMonday)
    ? override
    : null;
}

/**
 * A rotation read from storage, made whole: known languages only, each once,
 * in the order given, and any missing ones appended in `langs`' order. So a
 * record written by an older build — or by hand — always yields a full cycle,
 * and garbage yields the default.
 */
export function normaliseOrder(order, langs = DEFAULT_ORDER) {
  const out = [];
  for (const l of Array.isArray(order) ? order : []) {
    if (langs.includes(l) && !out.includes(l)) out.push(l);
  }
  for (const l of langs) if (!out.includes(l)) out.push(l);
  return out;
}

/**
 * The weeks from `date`'s on, one row each, for a preview: its key, its Monday
 * and Sunday (local midnights), the language it shows, and the rotation's own
 * choice beside it. An override shows only on the row of the week it names —
 * from today, that is the first.
 */
export function weeksAhead(date = new Date(), order = DEFAULT_ORDER, anchorMonday = ANCHOR_MONDAY, override = null, count = 4) {
  const start = weekStartMonday(date);
  return Array.from({ length: Math.max(0, count) }, (_, i) => {
    const monday = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7 * i);
    const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
    const scheduled = languageForWeek(monday, order, anchorMonday);
    const lang = effectiveLanguage(monday, order, anchorMonday, override);
    return { key: weekKey(monday), monday, sunday, lang, scheduled, overridden: lang !== scheduled };
  });
}
