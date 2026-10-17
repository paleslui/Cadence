#!/usr/bin/env node
// Unit test for Language Weeks (src/modules/vocab/weeks.js): the weekly
// rotation computed from the date, its Monday boundary, the ISO week key and
// the self-expiring override.
//
// Run:  node scripts/test-language-weeks.mjs
// weeks.js is dependency-free ESM, so plain node is enough. It is local
// calendar arithmetic, so run it in more than one zone — every expected value
// below is a calendar day, and must mean the same thing in each:
//   for tz in UTC Europe/London Europe/Zurich America/New_York Pacific/Auckland America/Nuuk \
//       Asia/Kathmandu America/St_Johns Pacific/Kiritimati Pacific/Pago_Pago \
//       America/Santiago America/Havana Australia/Lord_Howe Asia/Tehran \
//       Europe/Moscow America/Sao_Paulo America/Mexico_City; do
//     TZ=$tz node scripts/test-language-weeks.mjs || break; done
// (Santiago and Havana skip local midnight when DST starts; Lord Howe moves
// its clocks by half an hour; Kiritimati and Pago Pago are a day apart;
// London's midnight sits on UTC's in winter and an hour before it in summer;
// Tehran, Moscow, São Paulo and Mexico City have since dropped offsets they
// used to have — together they catch a week or a day counted in milliseconds
// instead of calendar days, whichever side of the anchor the offset moved.)
// The last block re-runs every one of these zones in-process as well, so a
// single run in any zone — UTC included — covers them all.
import {
  ANCHOR_MONDAY, DEFAULT_ORDER, effectiveLanguage, languageForWeek, normaliseOrder,
  overrideApplies, overrideFor, settleOverride, weekKey, weekStartMonday, weeksAhead, weeksSinceAnchor
} from '../src/modules/vocab/weeks.js';

let failures = 0;
let passes = 0;
function check(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) { passes++; return; }
  failures++;
  console.error(`FAIL  ${name}\n      expected ${e}\n      got      ${a}`);
}
function ok(name, cond) { check(name, !!cond, true); }

// Local wall-clock instants. Everything below is built from calendar parts, so
// "Sunday 23:59" is Sunday 23:59 wherever the test runs.
const at = (y, m, d, hh = 12, mi = 0, ss = 0, ms = 0) => new Date(y, m - 1, d, hh, mi, ss, ms);
const keyOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const plusDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes());

// --- an independent reference ------------------------------------------------
// Days from the civil date (Howard Hinnant's algorithm), with no Date object at
// all, so the reference cannot share a time-zone bug with the code under test.
function daysFromCivil(y, m, d) {
  y -= m <= 2 ? 1 : 0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}
const isoDow = (y, m, d) => { const w = ((daysFromCivil(y, m, d) + 3) % 7 + 7) % 7; return w + 1; }; // Mon = 1
const ANCHOR_DAYS = daysFromCivil(2026, 10, 12);
function refLang(y, m, d, order = DEFAULT_ORDER, anchorDays = ANCHOR_DAYS) {
  const monday = daysFromCivil(y, m, d) - (isoDow(y, m, d) - 1);
  const n = Math.floor((monday - anchorDays) / 7);
  return order[((n % order.length) + order.length) % order.length];
}
// Anchors on both sides of every DST change: northern winter (a southern
// summer) and northern summer (a southern winter). Counting weeks in
// milliseconds is off by one exactly when the anchor's UTC offset is lower than
// the date's — so with only a summer anchor it would never be caught.
const ANCHORS = [['2027-01-04', daysFromCivil(2027, 1, 4)], ['2027-07-05', daysFromCivil(2027, 7, 5)]];
function refWeekKey(y, m, d) {
  const days = daysFromCivil(y, m, d);
  const thursday = days - (isoDow(y, m, d) - 1) + 3;
  // the ISO year is the civil year of that Thursday
  let yr = y + 1;
  while (daysFromCivil(yr, 1, 1) > thursday) yr--;
  const week = Math.floor((thursday - daysFromCivil(yr, 1, 1)) / 7) + 1;
  return `${yr}-W${String(week).padStart(2, '0')}`;
}

// --- the anchor --------------------------------------------------------------
check('the anchor is a calendar day', ANCHOR_MONDAY, '2026-10-12');
check('and it is a Monday', isoDow(2026, 10, 12), 1);
check('in ISO week 2026-W42', weekKey(ANCHOR_MONDAY), '2026-W42');
check('the default rotation', DEFAULT_ORDER, ['it', 'de', 'en', 'fr']);
check('the anchor week is position 0: Italian', languageForWeek(at(2026, 10, 12)), 'it');

// --- weekStartMonday ---------------------------------------------------------
{
  for (let i = 0; i < 7; i++) {
    const m = weekStartMonday(at(2026, 10, 12 + i, 15, 30));
    check(`Oct ${12 + i}: its Monday is the 12th`, keyOf(m), '2026-10-12');
  }
  check('Sunday 23:59 belongs to the week before Monday', keyOf(weekStartMonday(at(2026, 10, 18, 23, 59, 59, 999))), '2026-10-12');
  check('Monday 00:00 opens a new one', keyOf(weekStartMonday(at(2026, 10, 19, 0, 0))), '2026-10-19');
  check('a key works as well as a Date', keyOf(weekStartMonday('2026-10-17')), '2026-10-12');
  check('across a month boundary', keyOf(weekStartMonday(at(2026, 11, 1))), '2026-10-26');
  check('across a year boundary', keyOf(weekStartMonday(at(2027, 1, 2))), '2026-12-28');
  const m = weekStartMonday(at(2026, 10, 25, 2, 30));           // Europe's DST end, a Sunday
  check('a DST Sunday still finds its Monday', keyOf(m), '2026-10-19');
  check('which is a Monday', m.getDay(), 1);
  // local midnight — or, where a zone skips midnight on that day, the first
  // instant of it; never the day before
  ok('at the start of the day', m.getHours() <= 1 && m.getMinutes() === 0);
  const input = at(2026, 10, 14, 9);
  const before = input.getTime();
  weekStartMonday(input);
  check('the input Date is not mutated', input.getTime(), before);
}

// --- the rotation: twelve weeks, every day of each -----------------------------
{
  const expect = ['it', 'de', 'en', 'fr', 'it', 'de', 'en', 'fr', 'it', 'de', 'en', 'fr'];
  const seen = [];
  for (let w = 0; w < expect.length; w++) {
    for (let d = 0; d < 7; d++) {
      for (const [hh, mi] of [[0, 0], [12, 0], [23, 59]]) {
        const day = new Date(2026, 9, 12 + 7 * w + d, hh, mi);
        check(`week +${w}, ${keyOf(day)} ${hh}:${mi}`, languageForWeek(day), expect[w]);
      }
    }
    seen.push(languageForWeek(new Date(2026, 9, 12 + 7 * w + 3)));
    check(`weeksSinceAnchor counts week +${w}`, weeksSinceAnchor(new Date(2026, 9, 12 + 7 * w + 3)), w);
  }
  check('all four languages within one cycle', [...new Set(seen.slice(0, 4))].sort(), ['de', 'en', 'fr', 'it']);
  check('and the cycle repeats', seen.slice(4, 8), seen.slice(0, 4));
}

// --- the Monday boundary --------------------------------------------------------
{
  // Every Sunday→Monday for two years — through every DST change in the zone.
  let flips = 0;
  for (let w = -52; w < 52; w++) {
    const sun = new Date(2026, 9, 18 + 7 * w, 23, 59, 59, 999);
    const mon = new Date(2026, 9, 19 + 7 * w, 0, 0, 0, 0);
    const a = languageForWeek(sun);
    const b = languageForWeek(mon);
    const i = DEFAULT_ORDER.indexOf(a);
    if (b !== DEFAULT_ORDER[(i + 1) % 4]) {
      check(`Sunday ${keyOf(sun)} 23:59 → Monday ${keyOf(mon)} 00:00 moves one on`, b, DEFAULT_ORDER[(i + 1) % 4]);
    } else flips++;
    // and never inside the week: Monday 00:00 through Sunday 23:59 agree
    const tue = new Date(2026, 9, 20 + 7 * w, 0, 0);
    if (languageForWeek(tue) !== b) check(`Monday and Tuesday of ${keyOf(mon)} agree`, languageForWeek(tue), b);
  }
  check('104 Monday boundaries, each one step', flips, 104);
  check('Sunday 18 Oct 2026, 23:59:59.999 — still Italian', languageForWeek(at(2026, 10, 18, 23, 59, 59, 999)), 'it');
  check('Monday 19 Oct 2026, 00:00 — German', languageForWeek(at(2026, 10, 19, 0, 0)), 'de');
  check('the DST-end week in Europe (25 Oct) is English', languageForWeek(at(2026, 10, 26, 0, 0)), 'en');
  check('…and its Sunday, after the extra hour, still German', languageForWeek(at(2026, 10, 25, 23, 59)), 'de');
}

// --- other orders ---------------------------------------------------------------
{
  const orders = [
    ['fr', 'en', 'de', 'it'],
    ['de', 'it', 'fr', 'en'],
    ['en', 'fr', 'it', 'de'],
    ['it', 'de', 'en', 'fr']
  ];
  for (const order of orders) {
    for (let w = -9; w < 9; w++) {
      const day = new Date(2026, 9, 14 + 7 * w);
      check(`order ${order.join('')}: week ${w}`, languageForWeek(day, order), order[((w % 4) + 4) % 4]);
    }
    check(`order ${order.join('')}: the anchor week opens on its first language`, languageForWeek(at(2026, 10, 12), order), order[0]);
  }
  check('a two-language rotation cycles at two', [0, 1, 2, 3].map(w => languageForWeek(new Date(2026, 9, 13 + 7 * w), ['de', 'fr'])), ['de', 'fr', 'de', 'fr']);
  // lengths that don't divide four: a modulo taken over the 4-week cycle
  // instead of the list's own length shows here and nowhere above
  const three = ['it', 'de', 'en'];
  const five = ['it', 'de', 'en', 'fr', 'es'];
  for (let w = -11; w < 12; w++) {
    const day = new Date(2026, 9, 15 + 7 * w);
    check(`a three-language rotation, week ${w}`, languageForWeek(day, three), three[((w % 3) + 3) % 3]);
    check(`a five-language rotation, week ${w}`, languageForWeek(day, five), five[((w % 5) + 5) % 5]);
  }
  check('a one-language rotation never moves', [0, 1, 5].map(w => languageForWeek(new Date(2026, 9, 13 + 7 * w), ['en'])), ['en', 'en', 'en']);
  check('an empty order falls back to the default', languageForWeek(at(2026, 10, 20), []), 'de');
  check('a missing one too', languageForWeek(at(2026, 10, 20), null), 'de');
  check('a non-Monday anchor counts from its Monday', languageForWeek(at(2026, 10, 20), DEFAULT_ORDER, '2026-10-15'), 'de');
  check('a Date anchor works like a key', languageForWeek(at(2026, 10, 20), DEFAULT_ORDER, at(2026, 10, 12, 18)), 'de');
  check('a different anchor shifts the cycle', languageForWeek(at(2026, 10, 12), DEFAULT_ORDER, '2026-10-19'), 'fr');
  // an anchor in (northern) winter, a date in summer — and the other way round
  check('winter anchor, summer date: 26 weeks on', weeksSinceAnchor(at(2026, 7, 8), '2026-01-05'), 26);
  check('…so English', languageForWeek(at(2026, 7, 8), DEFAULT_ORDER, '2026-01-05'), 'en');
  check('…and on its Monday at midnight', languageForWeek(at(2026, 7, 6, 0, 0), DEFAULT_ORDER, '2026-01-05'), 'en');
  check('…and the Sunday before at 23:59', languageForWeek(at(2026, 7, 5, 23, 59, 59, 999), DEFAULT_ORDER, '2026-01-05'), 'de');
  check('summer anchor, winter date: 26 weeks back', weeksSinceAnchor(at(2026, 1, 7), '2026-07-06'), -26);
  check('…so English', languageForWeek(at(2026, 1, 7), DEFAULT_ORDER, '2026-07-06'), 'en');
  // anchors that are not dates fall back to the fixed one instead of shifting everything
  for (const bad of [null, '', 'soon', NaN, 'not-a-date', new Date(NaN)]) {
    check(`an unusable anchor (${String(bad)}) means the fixed one`, languageForWeek(at(2026, 10, 20), DEFAULT_ORDER, bad), 'de');
  }
  check('an ISO datetime anchor counts from its calendar day', languageForWeek(at(2026, 10, 20), DEFAULT_ORDER, '2026-10-12T10:00:00.000Z'), 'de');
  check('holes in an order are skipped, never returned', [0, 1, 2].map(w => languageForWeek(new Date(2026, 9, 13 + 7 * w), ['it', null, 'de', undefined, 7])), ['it', 'de', 'it']);
}

// --- before the anchor: the modulo must not go negative ---------------------------
{
  const back = ['fr', 'en', 'de', 'it', 'fr', 'en', 'de', 'it', 'fr'];
  for (let w = 1; w <= back.length; w++) {
    const day = new Date(2026, 9, 12 - 7 * w + 2);
    check(`${w} week${w > 1 ? 's' : ''} before the anchor (${keyOf(day)})`, languageForWeek(day), back[w - 1]);
    check(`weeksSinceAnchor is -${w}`, weeksSinceAnchor(day), -w);
  }
  check('Sunday before the anchor, 23:59 — French', languageForWeek(at(2026, 10, 11, 23, 59, 59, 999)), 'fr');
  check('years before: 1 Jan 2024', languageForWeek(at(2024, 1, 1)), refLang(2024, 1, 1));
  check('decades before: 1 Mar 1990', languageForWeek(at(1990, 3, 1)), refLang(1990, 3, 1));
  check('and after: 1 Jan 2040', languageForWeek(at(2040, 1, 1)), refLang(2040, 1, 1));
}

// --- every day for seventy years against the reference ---------------------------
{
  let bad = 0;
  let days = 0;
  for (let d = new Date(1990, 0, 1, 12); d.getFullYear() < 2060; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 12)) {
    const y = d.getFullYear(), m = d.getMonth() + 1, dd = d.getDate();
    days++;
    for (const t of [new Date(y, m - 1, dd, 0, 0), new Date(y, m - 1, dd, 23, 59, 59, 999)]) {
      // The reference is asked about the day the Date READS as, which is the
      // contract. Nearly always that is the day it was built for; where the
      // engine resolves a local midnight into the evening before (V8 does, in
      // Asia/Gaza's predicted future DST windows), it is that evening's day.
      const [ty, tm, td] = [t.getFullYear(), t.getMonth() + 1, t.getDate()];
      if (languageForWeek(t) !== refLang(ty, tm, td)) { if (bad++ < 3) check(`reference language ${ty}-${tm}-${td}`, languageForWeek(t), refLang(ty, tm, td)); }
      if (languageForWeek(t, ['en', 'it', 'fr', 'de']) !== refLang(ty, tm, td, ['en', 'it', 'fr', 'de'])) { if (bad++ < 3) check(`reference language (other order) ${ty}-${tm}-${td}`, 1, 0); }
      for (const [key, anchorDays] of ANCHORS) {
        if (languageForWeek(t, DEFAULT_ORDER, key) !== refLang(ty, tm, td, DEFAULT_ORDER, anchorDays)) { if (bad++ < 3) check(`reference language (anchor ${key}) ${ty}-${tm}-${td} ${t.getHours()}:${t.getMinutes()}`, languageForWeek(t, DEFAULT_ORDER, key), refLang(ty, tm, td, DEFAULT_ORDER, anchorDays)); }
      }
    }
    if (weekKey(d) !== refWeekKey(y, m, dd)) { if (bad++ < 3) check(`reference ISO week ${y}-${m}-${dd}`, weekKey(d), refWeekKey(y, m, dd)); }
  }
  check(`${days} days, 1990–2059, match the reference`, bad, 0);
}

// --- weekKey ----------------------------------------------------------------------
{
  const cases = [
    [[2026, 10, 17], '2026-W42'], [[2026, 10, 12], '2026-W42'], [[2026, 10, 18], '2026-W42'],
    [[2026, 10, 11], '2026-W41'], [[2026, 10, 19], '2026-W43'],
    [[2026, 1, 1], '2026-W01'], [[2025, 12, 29], '2026-W01'], [[2025, 12, 28], '2025-W52'],
    [[2026, 12, 31], '2026-W53'], [[2027, 1, 3], '2026-W53'], [[2027, 1, 4], '2027-W01'],
    [[2024, 12, 30], '2025-W01'], [[2021, 1, 3], '2020-W53'], [[2020, 12, 31], '2020-W53'],
    [[2027, 12, 31], '2027-W52'], [[2028, 1, 2], '2027-W52'], [[2028, 1, 3], '2028-W01']
  ];
  for (const [[y, m, d], k] of cases) {
    check(`weekKey ${y}-${m}-${d}`, weekKey(at(y, m, d, 0, 0)), k);
    check(`weekKey ${y}-${m}-${d} 23:59`, weekKey(at(y, m, d, 23, 59, 59, 999)), k);
  }
  check('weekKey of a date key', weekKey('2026-10-17'), '2026-W42');
  check('weekKey of an ISO datetime: its calendar day', weekKey('2026-10-18T23:30:00.000Z'), '2026-W42');
  check('…the date as written, whatever instant the offset makes it', weekKey('2026-10-18T23:30:00-05:00'), '2026-W42');
  check('weekKey of a timestamp', weekKey(at(2026, 10, 19, 8).getTime()), '2026-W43');
  check('weekKey of a non-date is empty', [weekKey(new Date(NaN)), weekKey('nonsense')], ['', '']);
  check('a non-date gets the rotation’s first language', languageForWeek(new Date(NaN), ['fr', 'de']), 'fr');
  ok('and an invalid Monday', Number.isNaN(weekStartMonday('nonsense').getTime()));
  check('Sunday 23:59 and Monday 00:00 are different weeks',
    [weekKey(at(2026, 10, 18, 23, 59, 59, 999)), weekKey(at(2026, 10, 19, 0, 0))], ['2026-W42', '2026-W43']);
}

// --- the override -----------------------------------------------------------------
{
  const thisWeek = { weekKey: '2026-W42', lang: 'fr' };
  for (let d = 12; d <= 18; d++) {
    check(`the override holds on Oct ${d}`, effectiveLanguage(at(2026, 10, d), DEFAULT_ORDER, ANCHOR_MONDAY, thisWeek), 'fr');
  }
  check('…to the last millisecond of Sunday', effectiveLanguage(at(2026, 10, 18, 23, 59, 59, 999), DEFAULT_ORDER, ANCHOR_MONDAY, thisWeek), 'fr');
  check('…and from the first of Monday', effectiveLanguage(at(2026, 10, 12, 0, 0), DEFAULT_ORDER, ANCHOR_MONDAY, thisWeek), 'fr');
  check('the next Monday it has run out', effectiveLanguage(at(2026, 10, 19, 0, 0), DEFAULT_ORDER, ANCHOR_MONDAY, thisWeek), 'de');
  check('…and every week after', [26, 2].map((d, i) => effectiveLanguage(at(2026, 10 + i, d), DEFAULT_ORDER, ANCHOR_MONDAY, thisWeek)), ['en', 'fr']);
  check('nor did it reach back to the week before', effectiveLanguage(at(2026, 10, 11, 23, 59), DEFAULT_ORDER, ANCHOR_MONDAY, thisWeek), 'fr');
  check('the week before is the rotation’s own French, not the override', effectiveLanguage(at(2026, 10, 5), DEFAULT_ORDER, ANCHOR_MONDAY, { weekKey: '2026-W42', lang: 'de' }), 'fr');
  check('the rotation itself is untouched by it', languageForWeek(at(2026, 10, 14)), 'it');
  check('four weeks on — the same position — it is still ignored', effectiveLanguage(at(2026, 11, 11), DEFAULT_ORDER, ANCHOR_MONDAY, thisWeek), 'it');
  check('same week number, another year: ignored', effectiveLanguage(at(2027, 10, 13), DEFAULT_ORDER, ANCHOR_MONDAY, thisWeek), languageForWeek(at(2027, 10, 13)));

  ok('overrideApplies: its week', overrideApplies(thisWeek, at(2026, 10, 15)));
  ok('overrideApplies: not the next', !overrideApplies(thisWeek, at(2026, 10, 19)));
  for (const bad of [null, undefined, 'fr', 42, {}, { weekKey: '2026-W42' }, { lang: 'fr' },
    { weekKey: '2026-W42', lang: 'es' }, { weekKey: '2026-w42', lang: 'fr' }, { weekKey: 2026, lang: 'fr' }]) {
    check(`a malformed override is ignored: ${JSON.stringify(bad)}`, effectiveLanguage(at(2026, 10, 14), DEFAULT_ORDER, ANCHOR_MONDAY, bad), 'it');
  }
  check('an override never matches a non-date', effectiveLanguage(new Date(NaN), DEFAULT_ORDER, ANCHOR_MONDAY, { weekKey: '', lang: 'fr' }), 'it');
  check('an override for a language the order lacks is ignored',
    effectiveLanguage(at(2026, 10, 14), ['it', 'de'], ANCHOR_MONDAY, thisWeek), 'it');
  check('it follows the order it is given', effectiveLanguage(at(2026, 10, 14), ['en', 'fr', 'it', 'de'], ANCHOR_MONDAY, null), 'en');
  check('and an override still beats a different order', effectiveLanguage(at(2026, 10, 14), ['en', 'fr', 'it', 'de'], ANCHOR_MONDAY, thisWeek), 'fr');

  // what gets stored
  check('overrideFor: another language → this week’s record', overrideFor('en', at(2026, 10, 17)), { weekKey: '2026-W42', lang: 'en' });
  check('overrideFor: the rotation’s own language → nothing to store', overrideFor('it', at(2026, 10, 17)), null);
  check('overrideFor: an unknown language → nothing', overrideFor('es', at(2026, 10, 17)), null);
  check('overrideFor: on Sunday night it is for the week ending', overrideFor('fr', at(2026, 10, 18, 23, 59)), { weekKey: '2026-W42', lang: 'fr' });
  check('overrideFor: Monday is already the next week', overrideFor('fr', at(2026, 10, 19, 0, 0)), { weekKey: '2026-W43', lang: 'fr' });
  check('overrideFor: under another order', overrideFor('it', at(2026, 10, 17), ['de', 'it', 'en', 'fr']), { weekKey: '2026-W42', lang: 'it' });
  const made = overrideFor('en', at(2026, 10, 13, 8));
  check('a stored override round-trips through JSON', effectiveLanguage(at(2026, 10, 16), DEFAULT_ORDER, ANCHOR_MONDAY, JSON.parse(JSON.stringify(made))), 'en');
  check('…and runs out with its week', effectiveLanguage(at(2026, 10, 19), DEFAULT_ORDER, ANCHOR_MONDAY, made), 'de');

  // settleOverride: what a reorder (or the clock) leaves of a stored override
  const pin = { weekKey: '2026-W42', lang: 'de' };
  check('settle: still applies and still differs → kept', settleOverride(pin, at(2026, 10, 17)), pin);
  check('settle: a reorder that gives this week German makes it redundant → dropped',
    settleOverride(pin, at(2026, 10, 17), ['de', 'it', 'en', 'fr']), null);
  check('settle: so the next reorder moves the week again',
    effectiveLanguage(at(2026, 10, 17), ['en', 'de', 'it', 'fr'], ANCHOR_MONDAY, settleOverride(pin, at(2026, 10, 17), ['de', 'it', 'en', 'fr'])), 'en');
  check('settle: a lapsed one → dropped', settleOverride(pin, at(2026, 10, 19)), null);
  check('settle: a malformed one → dropped', settleOverride({ lang: 'de' }, at(2026, 10, 17)), null);
  check('settle: none → none', settleOverride(null, at(2026, 10, 17)), null);
}

// --- determinism ------------------------------------------------------------------
{
  const inputs = [at(2026, 10, 17, 9), at(2019, 2, 28, 23, 59), at(2031, 7, 7, 0, 0)];
  for (const d of inputs) {
    const a = [languageForWeek(d), weekKey(d), effectiveLanguage(d, ['fr', 'de', 'it', 'en'], ANCHOR_MONDAY, { weekKey: weekKey(d), lang: 'de' })];
    const b = [languageForWeek(new Date(d.getTime())), weekKey(new Date(d.getTime())), effectiveLanguage(new Date(d.getTime()), ['fr', 'de', 'it', 'en'], ANCHOR_MONDAY, { weekKey: weekKey(d), lang: 'de' })];
    check(`the same input twice, the same answer (${keyOf(d)})`, a, b);
  }
  // nothing reads the clock when a date is given: swap in a Date that throws
  // on an argless construction or Date.now() (V8's `new Date()` does not go
  // through Date.now, so stubbing that alone would prove nothing)
  const RealDate = globalThis.Date;
  class NoClock extends RealDate {
    constructor(...args) { if (!args.length) throw new Error('clock read'); super(...args); }
    static now() { throw new Error('clock read'); }
  }
  globalThis.Date = NoClock;
  let read = null;
  let got;
  try {
    const d = new RealDate(2026, 9, 20, 9);
    got = [languageForWeek(d), weekKey(d), keyOf(weekStartMonday(d)), weeksSinceAnchor(d),
      effectiveLanguage(d, ['fr', 'de', 'it', 'en'], ANCHOR_MONDAY, { weekKey: '2026-W43', lang: 'en' }),
      overrideFor('fr', d), settleOverride({ weekKey: '2026-W43', lang: 'fr' }, d),
      weeksAhead(d, DEFAULT_ORDER, ANCHOR_MONDAY, null, 2).map(r => r.lang)];
  } catch (e) { read = e.message; } finally { globalThis.Date = RealDate; }
  check('given a date, nothing reads the clock', read, null);
  check('…and the answers are the usual ones', got, ['de', '2026-W43', '2026-10-19', 1, 'en', { weekKey: '2026-W43', lang: 'fr' }, { weekKey: '2026-W43', lang: 'fr' }, ['de', 'en']]);
}

// --- normaliseOrder ------------------------------------------------------------------
{
  check('a full order is kept as given', normaliseOrder(['fr', 'en', 'de', 'it']), ['fr', 'en', 'de', 'it']);
  check('garbage yields the default', normaliseOrder('it,de'), DEFAULT_ORDER);
  check('nothing yields the default', normaliseOrder(undefined), DEFAULT_ORDER);
  check('unknown languages are dropped', normaliseOrder(['es', 'fr', 'xx', 'de', 'it', 'en']), ['fr', 'de', 'it', 'en']);
  check('duplicates are dropped', normaliseOrder(['de', 'de', 'fr', 'it', 'en']), ['de', 'fr', 'it', 'en']);
  check('missing ones are appended in default order', normaliseOrder(['en']), ['en', 'it', 'de', 'fr']);
  check('against a wider language list', normaliseOrder(['es'], ['it', 'de', 'en', 'fr', 'es']), ['es', 'it', 'de', 'en', 'fr']);
  const given = ['fr', 'en'];
  normaliseOrder(given);
  check('the input is not mutated', given, ['fr', 'en']);
}

// --- weeksAhead -------------------------------------------------------------------------
{
  const rows = weeksAhead(at(2026, 10, 17), DEFAULT_ORDER, ANCHOR_MONDAY, null, 5);
  check('five weeks from this one', rows.map(r => r.key), ['2026-W42', '2026-W43', '2026-W44', '2026-W45', '2026-W46']);
  check('Mondays', rows.map(r => keyOf(r.monday)), ['2026-10-12', '2026-10-19', '2026-10-26', '2026-11-02', '2026-11-09']);
  check('Sundays', rows.map(r => keyOf(r.sunday)), ['2026-10-18', '2026-10-25', '2026-11-01', '2026-11-08', '2026-11-15']);
  check('the rotation through them', rows.map(r => r.lang), ['it', 'de', 'en', 'fr', 'it']);
  ok('nothing overridden', rows.every(r => !r.overridden && r.lang === r.scheduled));
  const over = weeksAhead(at(2026, 10, 17), DEFAULT_ORDER, ANCHOR_MONDAY, { weekKey: '2026-W42', lang: 'en' }, 3);
  check('an override shows on its own week only', over.map(r => [r.lang, r.scheduled, r.overridden]), [['en', 'it', true], ['de', 'de', false], ['en', 'en', false]]);
  check('zero rows when asked for none', weeksAhead(at(2026, 10, 17), DEFAULT_ORDER, ANCHOR_MONDAY, null, 0), []);
}

// --- the local calendar day decides, in any zone -------------------------------------------
{
  // One instant, two devices: 21:30 UTC on Sunday 18 October 2026 is Sunday
  // evening in Zurich and Monday morning in Auckland. Each shows the language
  // of its own calendar day — the same rule the day's words follow.
  const instant = Date.UTC(2026, 9, 18, 21, 30);
  const saved = process.env.TZ;
  const read = tz => { process.env.TZ = tz; const d = new Date(instant); return [keyOf(d), languageForWeek(d), weekKey(d)]; };
  check('Zurich: still Sunday, still Italian', read('Europe/Zurich'), ['2026-10-18', 'it', '2026-W42']);
  check('Auckland: already Monday, German', read('Pacific/Auckland'), ['2026-10-19', 'de', '2026-W43']);
  // the same CALENDAR day is the same language, Monday and week key
  // everywhere: every fifth day from 1990 to 2059, at 00:00, 12:00 and
  // 23:59:59.999, under the fixed anchor and both seasonal ones — one zone at a
  // time, then compared day by day
  const zones = ['UTC', 'Europe/London', 'Europe/Zurich', 'America/New_York', 'Pacific/Auckland', 'America/Nuuk',
    'Asia/Kathmandu', 'America/St_Johns', 'Pacific/Kiritimati', 'Pacific/Pago_Pago', 'America/Santiago',
    'America/Havana', 'Australia/Lord_Howe', 'Asia/Tehran', 'Europe/Moscow', 'America/Sao_Paulo', 'America/Mexico_City'];
  const byZone = [];
  for (const tz of zones) {
    process.env.TZ = tz;
    const answers = [];
    for (let i = 0; i < 70 * 365; i += 5) {
      for (const [hh, mi, ss, ms] of [[0, 0, 0, 0], [12, 0, 0, 0], [23, 59, 59, 999]]) {
        const d = new Date(1990, 0, 1 + i, hh, mi, ss, ms);
        answers.push(`${keyOf(d)}|${languageForWeek(d)}|${languageForWeek(d, DEFAULT_ORDER, ANCHORS[0][0])}|`
          + `${languageForWeek(d, DEFAULT_ORDER, ANCHORS[1][0])}|${weekKey(d)}|${keyOf(weekStartMonday(d))}`);
      }
    }
    byZone.push(answers);
  }
  // grouped by the calendar day each zone actually landed on: a day a zone
  // never had (Kiritimati skipped 31 December 1994 crossing the date line)
  // simply has one witness fewer
  let bad = 0;
  const byDay = new Map();
  for (const answers of byZone) for (const a of answers) {
    const day = a.slice(0, 10);
    if (!byDay.has(day)) byDay.set(day, new Set());
    byDay.get(day).add(a);
  }
  for (const [day, set] of byDay) {
    if (set.size !== 1 && bad++ < 3) check(`${day} agrees in every zone`, [...set], ['one answer']);
  }
  // and each zone's answer matches the reference for its calendar day
  for (const [z, answers] of byZone.entries()) {
    let wrong = 0;
    for (const a of answers) {
      const [key, l0, l1, l2, wk] = a.split('|');
      const [y, m, d] = key.split('-').map(Number);
      if (l0 !== refLang(y, m, d) || l1 !== refLang(y, m, d, DEFAULT_ORDER, ANCHORS[0][1])
        || l2 !== refLang(y, m, d, DEFAULT_ORDER, ANCHORS[1][1]) || wk !== refWeekKey(y, m, d)) wrong++;
    }
    if (wrong) { bad++; check(`${zones[z]} matches the reference`, wrong, 0); }
  }
  check(`70 years, three times a day, ${zones.length} zones: one right answer per calendar day`, bad, 0);
  if (saved === undefined) delete process.env.TZ; else process.env.TZ = saved;
}

console.log(failures ? `\n${failures} FAILED, ${passes} passed` : `\nall ${passes} passed (TZ=${Intl.DateTimeFormat().resolvedOptions().timeZone})`);
process.exit(failures ? 1 : 0);
