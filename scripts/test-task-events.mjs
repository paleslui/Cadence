#!/usr/bin/env node
// Unit test for the task events model (src/modules/taskEvents/model.js):
// recurrence, the run lifecycle with its time-true end, and the sync merge.
//
// Run:  node scripts/test-task-events.mjs
// The model is dependency-free ESM, so plain node is enough. Recurrence is
// local wall-clock arithmetic, so run it in more than one zone — the expected
// values below are built in local time and mean the same thing in every one:
//   for tz in Europe/Zurich America/New_York Pacific/Auckland UTC; do
//     TZ=$tz node scripts/test-task-events.mjs || break; done
import {
  addDuration, dayKeyIn, deriveRun, dueAnnouncements, editProblem, editRun, endProblem, endRun, expectedNextAt, extendRun,
  factsOf, firstDayOf, joinFacts, mergeEvent, mergeEvents, mergeRun, mergeRuns, newEvent, newRun,
  nextOccurrence, normalizeDuration, runIdFor, settleRun, skipRun, startRun, statusOf,
  canEvaluate, draftChanges, draftOf, draftProblem, eventPatchOf, scheduleOfDraft, startsOnOf, upcomingOf, reconcile, scheduleLabel, durationLabel, supersedeRun, tombstoneEvent, tombstoneRun, updateEvent
} from '../src/modules/taskEvents/model.js';
import { announceAlarm, checkBook, desiredAlarms, endAlarm, planAlarms, signature } from '../src/modules/taskEvents/alarms.js';
import { END_WORDS, runCounts, runsIndex, runsOnDay } from '../src/modules/taskEvents/history.js';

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
function throws(name, fn, code) {
  try { fn(); } catch (e) {
    if (code && e.message !== code) check(`${name} (code)`, e.message, code);
    else passes++;
    return;
  }
  failures++;
  console.error(`FAIL  ${name}\n      expected a throw${code ? ` (${code})` : ''}, got none`);
}

// Canonical JSON (sorted keys) — what "the same record" means for a merge.
const stable = x => Array.isArray(x)
  ? '[' + x.map(stable).join(',') + ']'
  : x && typeof x === 'object'
    ? '{' + Object.keys(x).sort().map(k => JSON.stringify(k) + ':' + stable(x[k])).join(',') + '}'
    : JSON.stringify(x === undefined ? null : x);
const same = (name, a, b) => check(name, stable(a), stable(b));

// A local wall-clock instant as ISO: L(2026, 10, 5, 9) = 5 Oct 2026, 09:00 here.
const L = (y, mo, d, h = 9, mi = 0) => new Date(y, mo - 1, d, h, mi).toISOString();
const rec = (every, n, anchor, time, startsOn) => ({ kind: 'recurring', every, n, anchor, time, startsOn });

// --- calendar sanity: the fixture days are the weekdays these tests assume ---
check('2026-10-05 is a Monday', new Date(2026, 9, 5).getDay(), 1);
check('2026-12-28 is a Monday', new Date(2026, 11, 28).getDay(), 1);

// --- nextOccurrence: once ---------------------------------------------------
{
  const at = L(2026, 10, 10, 14, 30);
  const once = { kind: 'once', at };
  check('once: in the future → that time', nextOccurrence(once, L(2026, 10, 5)), at);
  check('once: in the past → null', nextOccurrence(once, L(2026, 10, 11)), null);
  check('once: exactly now → null (strictly after)', nextOccurrence(once, at), null);
  check('once: garbage time → null', nextOccurrence({ kind: 'once', at: 'soon' }, L(2026, 10, 5)), null);
  check('once: accepts a Date as from', nextOccurrence(once, new Date(L(2026, 10, 5))), at);
  check('once: accepts epoch ms as from', nextOccurrence(once, Date.parse(L(2026, 10, 5))), at);
}

// --- nextOccurrence: monthly ------------------------------------------------
{
  const m1s = rec('month', 1, 'start', '09:00', '2026-10-05');
  check('month/1/start: from 5 Oct → 1 Nov', nextOccurrence(m1s, L(2026, 10, 5, 10)), L(2026, 11, 1));
  check('month/1/start: from 31 Oct → 1 Nov', nextOccurrence(m1s, L(2026, 10, 31, 23, 59)), L(2026, 11, 1));
  check('month/1/start: from 1 Nov 08:00 → 1 Nov 09:00', nextOccurrence(m1s, L(2026, 11, 1, 8)), L(2026, 11, 1));
  check('month/1/start: from 1 Nov 09:00 → 1 Dec (strict)', nextOccurrence(m1s, L(2026, 11, 1, 9)), L(2026, 12, 1));
  check('month/1/start: December rolls into January', nextOccurrence(m1s, L(2026, 12, 2)), L(2027, 1, 1));

  // startsOn on a 1st: that month's 1st counts (it is on/after the day began)
  check('month/1/start: startsOn on the 1st includes it',
    nextOccurrence(rec('month', 1, 'start', '09:00', '2026-11-01'), L(2026, 10, 5)), L(2026, 11, 1));
  // startsOn is a lower bound: nothing before it, even on a 1st that is earlier
  check('month/1/start: never before startsOn',
    nextOccurrence(rec('month', 1, 'start', '09:00', '2026-11-15'), L(2026, 10, 5)), L(2026, 12, 1));

  const m1e = rec('month', 1, 'end', '18:00', '2026-01-01');
  // Every month's last day across a year, then a leap February.
  const lastDays = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let from = L(2026, 1, 1, 0, 0);
  for (let m = 1; m <= 12; m++) {
    const got = nextOccurrence(m1e, from);
    check(`month/1/end: 2026-${m} ends on the ${lastDays[m - 1]}th`, got, L(2026, m, lastDays[m - 1], 18));
    const d = new Date(got);
    check(`month/1/end: 2026-${m} — the day after is a 1st`, new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getDate(), 1);
    from = got;
  }
  check('month/1/end: Dec → next year Jan 31', nextOccurrence(m1e, L(2026, 12, 31, 18)), L(2027, 1, 31, 18));
  check('month/1/end: leap February → 29th',
    nextOccurrence(rec('month', 1, 'end', '18:00', '2028-01-01'), L(2028, 2, 1)), L(2028, 2, 29, 18));
  check('month/1/end: non-leap February → 28th',
    nextOccurrence(rec('month', 1, 'end', '18:00', '2027-01-01'), L(2027, 2, 1)), L(2027, 2, 28, 18));
  check('month/1/end: the 30-day month → 30th',
    nextOccurrence(m1e, L(2026, 4, 1)), L(2026, 4, 30, 18));
  check('month/1/end: from the last day after the time → next month',
    nextOccurrence(m1e, L(2026, 4, 30, 18, 1)), L(2026, 5, 31, 18));
  check('month/1/end: from the last day before the time → that day',
    nextOccurrence(m1e, L(2026, 4, 30, 17, 59)), L(2026, 4, 30, 18));

  // n = 2: the phase is fixed by startsOn.
  const m2s = rec('month', 2, 'start', '09:00', '2026-10-05');
  check('month/2/start: first is 1 Nov (Oct\'s 1st was before startsOn)', nextOccurrence(m2s, L(2026, 10, 5, 10)), L(2026, 11, 1));
  check('month/2/start: then 1 Jan', nextOccurrence(m2s, L(2026, 11, 1, 9)), L(2027, 1, 1));
  check('month/2/start: from mid-December → 1 Jan', nextOccurrence(m2s, L(2026, 12, 15)), L(2027, 1, 1));
  check('month/2/start: from 1 Jan 09:00 → 1 Mar', nextOccurrence(m2s, L(2027, 1, 1, 9)), L(2027, 3, 1));
  check('month/2/start: from February (off-series) → 1 Mar', nextOccurrence(m2s, L(2027, 2, 10)), L(2027, 3, 1));

  const m2e = rec('month', 2, 'end', '09:00', '2026-10-05');
  const series = [];
  let f = L(2026, 10, 5);
  for (let i = 0; i < 4; i++) { f = nextOccurrence(m2e, f); series.push(f); }
  check('month/2/end: 31 Oct, 31 Dec, 28 Feb, 30 Apr', series,
    [L(2026, 10, 31), L(2026, 12, 31), L(2027, 2, 28), L(2027, 4, 30)]);

  const m3e = rec('month', 1, 'end', '09:00', '2026-01-31');
  check('month/1/end: startsOn on a last day includes it', nextOccurrence(m3e, L(2026, 1, 1)), L(2026, 1, 31));
}

// --- nextOccurrence: weekly (Monday-first) ---------------------------------
{
  const w1s = rec('week', 1, 'start', '09:00', '2026-10-05');
  check('week/1/start: from Wed → next Monday', nextOccurrence(w1s, L(2026, 10, 7, 10)), L(2026, 10, 12));
  check('week/1/start: Monday 08:00 → that Monday', nextOccurrence(w1s, L(2026, 10, 5, 8)), L(2026, 10, 5));
  check('week/1/start: Monday 09:00 → next Monday', nextOccurrence(w1s, L(2026, 10, 5, 9)), L(2026, 10, 12));
  check('week/1/start: Sunday night → the Monday after', nextOccurrence(w1s, L(2026, 10, 11, 23, 30)), L(2026, 10, 12));
  check('week/1/start: across the new year',
    nextOccurrence(rec('week', 1, 'start', '09:00', '2026-12-28'), L(2026, 12, 28, 9)), L(2027, 1, 4));
  ok('week/1/start: lands on a Monday', new Date(nextOccurrence(w1s, L(2026, 11, 19))).getDay() === 1);

  const w1e = rec('week', 1, 'end', '20:00', '2026-10-05');
  check('week/1/end: from Wed → that Sunday', nextOccurrence(w1e, L(2026, 10, 7)), L(2026, 10, 11, 20));
  check('week/1/end: Sunday 20:00 → next Sunday (strict)', nextOccurrence(w1e, L(2026, 10, 11, 20)), L(2026, 10, 18, 20));
  check('week/1/end: Monday morning → that week\'s Sunday', nextOccurrence(w1e, L(2026, 10, 12, 0, 5)), L(2026, 10, 18, 20));
  ok('week/1/end: lands on a Sunday', new Date(nextOccurrence(w1e, L(2026, 11, 19))).getDay() === 0);

  // n = 2 from a Wednesday: the first Monday on/after it starts the series
  const w2s = rec('week', 2, 'start', '09:00', '2026-10-07');
  check('week/2/start: first is the Monday after startsOn', nextOccurrence(w2s, L(2026, 10, 7)), L(2026, 10, 12));
  check('week/2/start: then two weeks on', nextOccurrence(w2s, L(2026, 10, 12, 9)), L(2026, 10, 26));
  check('week/2/start: from the off week → the on week', nextOccurrence(w2s, L(2026, 10, 20)), L(2026, 10, 26));

  // n = 2, end-anchored, from a Wednesday: that week's Sunday is on/after it
  const w2e = rec('week', 2, 'end', '09:00', '2026-10-07');
  check('week/2/end: 11 Oct, 25 Oct, 8 Nov',
    [nextOccurrence(w2e, L(2026, 10, 7)), nextOccurrence(w2e, L(2026, 10, 11, 9)), nextOccurrence(w2e, L(2026, 10, 25, 9))],
    [L(2026, 10, 11), L(2026, 10, 25), L(2026, 11, 8)]);
}

// --- nextOccurrence: daily ----------------------------------------------------
{
  const d1 = rec('day', 1, 'start', '09:00', '2026-10-05');
  check('day/1: before the time → today', nextOccurrence(d1, L(2026, 10, 5, 8)), L(2026, 10, 5));
  check('day/1: at the time → tomorrow', nextOccurrence(d1, L(2026, 10, 5, 9)), L(2026, 10, 6));
  check('day/1: across a month end', nextOccurrence(d1, L(2026, 10, 31, 10)), L(2026, 11, 1));

  const d3 = rec('day', 3, 'start', '09:00', '2026-10-05');
  check('day/3: 5 Oct after 9 → 8 Oct', nextOccurrence(d3, L(2026, 10, 5, 10)), L(2026, 10, 8));
  check('day/3: from 6 Oct → 8 Oct', nextOccurrence(d3, L(2026, 10, 6)), L(2026, 10, 8));
  check('day/3: from 8 Oct 09:00 → 11 Oct', nextOccurrence(d3, L(2026, 10, 8, 9)), L(2026, 10, 11));
  check('day/3: anchor is ignored for days',
    nextOccurrence(rec('day', 3, 'end', '09:00', '2026-10-05'), L(2026, 10, 6)), L(2026, 10, 8));

  // DST: Europe ends summer time on 25 Oct 2026 and starts it on 28 Mar 2027;
  // the US on 1 Nov 2026 / 14 Mar 2027. Wall time must hold across all of them.
  for (const [y, m, d] of [[2026, 10, 25], [2027, 3, 28], [2026, 11, 1], [2027, 3, 14], [2027, 4, 4], [2026, 9, 27]]) {
    const daily = rec('day', 1, 'start', '09:00', '2026-01-01');
    const got = new Date(nextOccurrence(daily, L(y, m, d - 1, 10)));
    check(`day/1: 09:00 holds on ${y}-${m}-${d}`, [got.getDate(), got.getHours(), got.getMinutes()], [d, 9, 0]);
  }
  const weeklyDst = new Date(nextOccurrence(rec('week', 1, 'end', '09:00', '2026-10-05'), L(2026, 10, 19)));
  check('week/1/end: across the DST Sunday', [weeklyDst.getDate(), weeklyDst.getHours()], [25, 9]);
  // a day count must stay exact when the day in between is 23 or 25 hours long
  const d2 = rec('day', 2, 'start', '09:00', '2026-10-24');
  check('day/2: phase survives the DST night', nextOccurrence(d2, L(2026, 10, 24, 9)), L(2026, 10, 26));
}

// --- nextOccurrence: refusals and determinism -------------------------------
{
  check('n = 0 → null', nextOccurrence(rec('day', 0, 'start', '09:00', '2026-10-05'), L(2026, 10, 5)), null);
  check('n = 1.5 → null', nextOccurrence(rec('day', 1.5, 'start', '09:00', '2026-10-05'), L(2026, 10, 5)), null);
  check('time 25:00 → null', nextOccurrence(rec('day', 1, 'start', '25:00', '2026-10-05'), L(2026, 10, 5)), null);
  check('time "9" → null', nextOccurrence(rec('day', 1, 'start', '9', '2026-10-05'), L(2026, 10, 5)), null);
  check('every "year" → null', nextOccurrence(rec('year', 1, 'start', '09:00', '2026-10-05'), L(2026, 10, 5)), null);
  check('no schedule → null', nextOccurrence(null, L(2026, 10, 5)), null);
  check('bad from → null', nextOccurrence(rec('day', 1, 'start', '09:00', '2026-10-05'), 'whenever'), null);
  check('n as a numeric string still works',
    nextOccurrence(rec('day', '3', 'start', '09:00', '2026-10-05'), L(2026, 10, 6)), L(2026, 10, 8));
  check('an impossible startsOn falls back to the asked day',
    nextOccurrence(rec('day', 1, 'start', '09:00', '2026-02-31'), L(2026, 10, 5, 10)), L(2026, 10, 6));
  check('a missing startsOn falls back to the asked day',
    nextOccurrence({ kind: 'recurring', every: 'month', n: 1, anchor: 'end', time: '09:00' }, L(2026, 10, 5)), L(2026, 10, 31));
  const s = rec('month', 2, 'end', '07:15', '2026-03-17');
  const a = nextOccurrence(s, L(2026, 10, 5));
  check('deterministic: the same question twice, the same answer', nextOccurrence(s, L(2026, 10, 5)), a);
  check('deterministic: the schedule is not mutated', s, rec('month', 2, 'end', '07:15', '2026-03-17'));
  // walking a long chain never returns a time at or before the last one
  let prev = L(2026, 1, 1);
  let monotone = true;
  for (const sched of [rec('month', 3, 'end', '23:59', '2026-01-15'), rec('week', 5, 'start', '00:00', '2026-02-11'), rec('day', 7, 'start', '12:30', '2026-01-01')]) {
    prev = L(2026, 1, 1);
    for (let i = 0; i < 60; i++) {
      const next = nextOccurrence(sched, prev);
      if (!next || Date.parse(next) <= Date.parse(prev)) { monotone = false; break; }
      prev = next;
    }
  }
  ok('chains are strictly increasing (60 steps × 3 schedules)', monotone);
}

// --- nextOccurrence: which week a Sunday belongs to ---------------------------
{
  const sundayEnd = rec('week', 1, 'end', '20:00', '2026-10-05');
  check('week/1/end: Sunday before the time → that Sunday', nextOccurrence(sundayEnd, L(2026, 10, 11, 10)), L(2026, 10, 11, 20));
  check('week/1/end: startsOn on a Sunday includes that Sunday',
    nextOccurrence(rec('week', 1, 'end', '20:00', '2026-10-11'), L(2026, 10, 10)), L(2026, 10, 11, 20));
  check('week/1/start: Sunday 23:59 → the next day',
    nextOccurrence(rec('week', 1, 'start', '00:00', '2026-10-05'), L(2026, 10, 11, 23, 59)), L(2026, 10, 12, 0, 0));
  check('week/2/start: startsOn on a Sunday → the Monday after it',
    nextOccurrence(rec('week', 2, 'start', '09:00', '2026-10-11'), L(2026, 10, 10)), L(2026, 10, 12));
}

// --- schedules live in their own zone ---------------------------------------------
//
// The same schedule must give the same instant on every device, whatever zone
// the device is in — run ids are derived from it.
{
  const utc = (y, mo, d, h, mi = 0) => new Date(Date.UTC(y, mo - 1, d, h, mi)).toISOString();
  const ny = { ...rec('day', 1, 'start', '09:00', '2026-10-01'), tz: 'America/New_York' };
  check('zone: 09:00 New York in summer time = 13:00Z', nextOccurrence(ny, utc(2026, 10, 6, 0)), utc(2026, 10, 6, 13));
  check('zone: 09:00 New York in winter time = 14:00Z', nextOccurrence(ny, utc(2026, 11, 2, 0)), utc(2026, 11, 2, 14));
  const akl = { ...rec('month', 1, 'end', '18:00', '2026-10-01'), tz: 'Pacific/Auckland' };
  check('zone: last day of October 18:00 Auckland = 05:00Z', nextOccurrence(akl, utc(2026, 10, 5, 0)), utc(2026, 10, 31, 5));
  const zrh = { ...rec('week', 1, 'start', '09:00', '2026-10-05'), tz: 'Europe/Zurich' };
  check('zone: Monday 09:00 Zurich = 07:00Z', nextOccurrence(zrh, utc(2026, 10, 6, 0)), utc(2026, 10, 12, 7));
  // the month and week a zone's wall date falls in, not the device's: Sunday
  // 23:30 in Auckland is still Sunday there while it is Sunday morning in UTC
  const aklSun = { ...rec('week', 1, 'end', '23:30', '2026-10-05'), tz: 'Pacific/Auckland' };
  check('zone: a week-end in Auckland', nextOccurrence(aklSun, utc(2026, 10, 10, 0)), utc(2026, 10, 11, 10, 30));
  check('zone: dayKeyIn reads the zone\'s calendar', [dayKeyIn('Pacific/Auckland', utc(2026, 10, 10, 12)), dayKeyIn('America/New_York', utc(2026, 10, 10, 2))], ['2026-10-11', '2026-10-09']);
  // the autumn hour that happens twice: the first one, as a local Date picks
  check('zone: 02:30 on the repeated night is the first 02:30',
    nextOccurrence({ ...rec('day', 1, 'start', '02:30', '2026-10-01'), tz: 'Europe/Zurich' }, utc(2026, 10, 24, 12)), utc(2026, 10, 25, 0, 30));
  // the spring gap: 02:30 doesn't exist, so 03:30 summer time
  check('zone: 02:30 in the spring gap moves past it',
    nextOccurrence({ ...rec('day', 1, 'start', '02:30', '2027-03-01'), tz: 'Europe/Zurich' }, utc(2027, 3, 27, 12)), utc(2027, 3, 28, 1, 30));
  // Greenland springs forward at 23:00 → 00:00: Saturday's 23:30 is pushed
  // into Sunday, and must not be skipped when asked about from Sunday 00:10
  const nuuk = { ...rec('day', 1, 'start', '23:30', '2026-03-01'), tz: 'America/Nuuk' };
  check('zone: an occurrence pushed past midnight by a DST gap is not skipped',
    nextOccurrence(nuuk, '2026-03-29T01:10:00.000Z'), '2026-03-29T01:30:00.000Z');
  // Samoa skipped 30 Dec 2011 entirely
  const apia = { ...rec('day', 2, 'start', '09:00', '2011-12-26'), tz: 'Pacific/Apia' };
  // the 30th's occurrence lands on the 31st, 09:00 local (+14) = 30 Dec 19:00Z;
  // asked from the 31st 08:00 local, it is still to come
  check('zone: a series across a skipped day',
    [nextOccurrence(apia, '2011-12-29T20:00:00.000Z'), nextOccurrence(apia, '2011-12-30T18:00:00.000Z'), nextOccurrence(apia, '2011-12-30T19:00:00.000Z')],
    ['2011-12-30T19:00:00.000Z', '2011-12-30T19:00:00.000Z', '2011-12-31T19:00:00.000Z']);
  check('zone: an unknown zone falls back to this device',
    nextOccurrence({ ...rec('day', 1, 'start', '09:00', '2026-10-05'), tz: 'Not/AZone' }, L(2026, 10, 5, 8)), L(2026, 10, 5));

  // Two devices in different zones — one process, its TZ switched between them.
  const saved = process.env.TZ;
  const asked = utc(2026, 10, 1, 7);
  const sched = { ...rec('month', 1, 'start', '09:00', '2026-10-01'), tz: 'Europe/Berlin' };
  process.env.TZ = 'America/New_York';
  const onPhone = nextOccurrence(sched, asked);
  process.env.TZ = 'Asia/Tokyo';
  const onLaptop = nextOccurrence(sched, asked);
  if (saved === undefined) delete process.env.TZ; else process.env.TZ = saved;
  check('zone: two devices in different zones agree on the instant', onPhone, onLaptop);
  check('zone: …which is Berlin\'s 09:00 on 1 Nov', onPhone, utc(2026, 11, 1, 8));
}

// --- the phase a schedule starts with ------------------------------------------
{
  const tz = 'Europe/Berlin';
  const utc = (y, mo, d, h, mi = 0) => new Date(Date.UTC(y, mo - 1, d, h, mi)).toISOString();
  // set up on the 1st at 10:00, "every 12 months on the 1st at 09:00"
  const yearly = { kind: 'recurring', every: 'month', n: 12, anchor: 'start', time: '09:00', tz };
  check('phase: an occurrence already past today doesn\'t phase the series', firstDayOf(yearly, utc(2026, 10, 1, 8)), '2026-11-01');
  check('phase: one still ahead today does', firstDayOf(yearly, utc(2026, 10, 1, 6)), '2026-10-01');
  const ev = newEvent({ title: 'Yearly', schedule: yearly }, utc(2026, 10, 1, 8));
  check('phase: newEvent fills in startsOn for a caller\'s schedule', ev.schedule.startsOn, '2026-11-01');
  check('phase: …and the first announcement is next month, not next year', nextOccurrence(ev.schedule, utc(2026, 10, 1, 8)), utc(2026, 11, 1, 8));
  // every-n stays on its series whichever moment it is asked from
  const bi = newEvent({ schedule: { kind: 'recurring', every: 'month', n: 2, anchor: 'start', time: '09:00', tz } }, utc(2026, 10, 5, 10));
  check('phase: every 2 months — Nov, Jan, Mar…',
    [nextOccurrence(bi.schedule, utc(2026, 10, 5, 10)), nextOccurrence(bi.schedule, utc(2026, 11, 20, 9)), nextOccurrence(bi.schedule, utc(2026, 12, 2, 9))],
    [utc(2026, 11, 1, 8), utc(2027, 1, 1, 8), utc(2027, 1, 1, 8)]);
  // changing only the time keeps the phase (and the zone)
  const moved = updateEvent(bi, { schedule: { kind: 'recurring', every: 'month', n: 2, anchor: 'start', time: '10:30' } }, utc(2026, 12, 15, 9));
  check('phase: an edit without startsOn keeps the old one', [moved.schedule.startsOn, moved.schedule.tz], [bi.schedule.startsOn, tz]);
  check('phase: …so the series stays Jan/Mar', nextOccurrence(moved.schedule, utc(2026, 12, 15, 9)), utc(2027, 1, 1, 9, 30));
  ok('phase: an untouched schedule is not an edit', updateEvent(bi, { schedule: { ...bi.schedule } }, utc(2026, 12, 15, 9)) === bi);
}

// --- the next announcement: one rule for every device ---------------------------------
{
  const TWO_H = { value: 2, unit: 'hours' };
  const created = L(2026, 9, 1, 8);
  const ev = newEvent({ title: 'Walk', schedule: rec('day', 1, 'start', '09:00', '2026-09-01'), defaultDuration: { value: 1, unit: 'days' } }, created);
  check('next: a fresh definition announces its first occurrence after it was set up', expectedNextAt(ev, []), L(2026, 9, 1, 9));
  const run = startRun(newRun(ev.id, L(2026, 10, 5, 9), { title: 'Walk' }, L(2026, 10, 5, 9)), L(2026, 10, 5, 9), ev.defaultDuration);
  const byHand = endRun(run, L(2026, 10, 5, 20), 'manual', L(2026, 10, 5, 20));
  const byClock = settleRun(run, L(2026, 10, 7));
  check('next: ended by hand on one device, auto-ended on the other — the same successor',
    runIdFor(ev.id, expectedNextAt(ev, [byHand])), runIdFor(ev.id, expectedNextAt(ev, [byClock])));
  check('next: …which is the day after the start', expectedNextAt(ev, [byHand]), L(2026, 10, 6, 9));
  // started late: no backlog of the days missed
  const late = endRun(startRun(newRun(ev.id, L(2026, 10, 1, 9), {}, L(2026, 10, 1, 9)), L(2026, 10, 5, 14), ev.defaultDuration), L(2026, 10, 5, 15), 'manual', L(2026, 10, 5, 15));
  check('next: started days late → the next one after the start', expectedNextAt(ev, [late]), L(2026, 10, 6, 9));
  // started early: its own occurrence is not announced again
  const early = endRun(startRun(newRun(ev.id, L(2026, 10, 8, 9), {}, L(2026, 10, 7, 9)), L(2026, 10, 7, 20), ev.defaultDuration), L(2026, 10, 7, 21), 'manual', L(2026, 10, 7, 21));
  check('next: started the evening before → the day after its own', expectedNextAt(ev, [early]), L(2026, 10, 9, 9));
  const skipped = skipRun(newRun(ev.id, L(2026, 10, 2, 9), {}, L(2026, 10, 2, 9)), L(2026, 10, 4, 12));
  check('next: skipped days later → the next one after the skip', expectedNextAt(ev, [skipped]), L(2026, 10, 5, 9));
  // a schedule edited later starts from the edit
  const edited = updateEvent(ev, { schedule: rec('day', 1, 'start', '18:00', '2026-09-01') }, L(2026, 10, 10, 12));
  check('next: after a schedule edit, from the edit', expectedNextAt(edited, [byHand]), L(2026, 10, 10, 18));
  const once = newEvent({ schedule: { kind: 'once', at: L(2026, 10, 5, 9) } }, created);
  check('next: a one-off announces its one time', expectedNextAt(once, []), L(2026, 10, 5, 9));
  const onceDone = endRun(startRun(newRun(once.id, L(2026, 10, 5, 9), {}, created), L(2026, 10, 5, 9), TWO_H), L(2026, 10, 5, 10), 'manual', L(2026, 10, 5, 10));
  check('next: a one-off after its run is over → nothing', expectedNextAt(once, [onceDone]), null);
  check('next: other definitions\' runs don\'t count', expectedNextAt(once, [{ ...onceDone, eventId: 'tev_other' }]), L(2026, 10, 5, 9));
  check('next: a deleted definition → nothing', expectedNextAt(tombstoneEvent(ev, L(2026, 10, 5)), []), null);
}

// --- durations ---------------------------------------------------------------
{
  check('duration: hours are exact', addDuration(L(2026, 10, 5, 9), { value: 2, unit: 'hours' }), Date.parse(L(2026, 10, 5, 11)));
  check('duration: half an hour', addDuration(L(2026, 10, 5, 9), { value: 0.5, unit: 'hours' }), Date.parse(L(2026, 10, 5, 9, 30)));
  check('duration: days are calendar days (across DST)', addDuration(L(2026, 10, 24, 18), { value: 2, unit: 'days' }), Date.parse(L(2026, 10, 26, 18)));
  check('duration: invalid → null', normalizeDuration({ value: 0, unit: 'hours' }), null);
  check('duration: unknown unit → null', normalizeDuration({ value: 1, unit: 'weeks' }), null);
  check('duration: absurdly long → null', normalizeDuration({ value: 1e9, unit: 'days' }), null);
  check('duration: absurdly short → null', normalizeDuration({ value: 1e-9, unit: 'hours' }), null);
  check('duration: a minute is fine', normalizeDuration({ value: 1 / 60, unit: 'hours' }) !== null, true);
  // A fractional day started in the repeated autumn hour: no calendar step,
  // so no jump back to the first pass of that hour (Zurich, Berlin, …).
  const second = '2026-10-25T01:30:00.000Z';
  check('duration: half a day from the repeated hour is 12 h', addDuration(second, { value: 0.5, unit: 'days' }) - Date.parse(second), 12 * 3600000);
  check('duration: a sliver of a day stays positive', addDuration(second, { value: 0.02, unit: 'days' }) - Date.parse(second), Math.round(0.02 * 86400000));
  throws('duration: startRun refuses one it can\'t represent', () => startRun(newRun('e', L(2026, 10, 5), {}, L(2026, 10, 5)), L(2026, 10, 5), { value: 1e9, unit: 'days' }), 'bad-duration');
}

// --- the run lifecycle ------------------------------------------------------------
const TWO_H = { value: 2, unit: 'hours' };
{
  const ann = L(2026, 10, 5, 9);
  const r0 = newRun('tev_a', ann, { title: 'Bookkeeping' }, ann);
  check('newRun: id is derived from event and announcement', r0.id, runIdFor('tev_a', ann));
  check('newRun: announced', statusOf(r0, L(2026, 10, 5, 10)), 'announced');
  check('newRun: carries the title', r0.title, 'Bookkeeping');

  const start = L(2026, 10, 5, 9, 12);
  const r1 = startRun(r0, start, TWO_H);
  check('start: startedAt = now (the real start)', r1.startedAt, start);
  check('start: plannedEnd = start + duration', r1.plannedEnd, L(2026, 10, 5, 11, 12));
  check('start: running', statusOf(r1, L(2026, 10, 5, 10)), 'running');
  check('start: running reads ended once plannedEnd has passed', statusOf(r1, L(2026, 10, 5, 11, 12)), 'ended');
  check('start: days use calendar days', startRun(r0, start, { value: 3, unit: 'days' }).plannedEnd, L(2026, 10, 8, 9, 12));
  throws('start: twice is refused', () => startRun(r1, L(2026, 10, 5, 10), TWO_H), 'not-announced');
  throws('start: a bad duration is refused', () => startRun(r0, start, { value: -1, unit: 'hours' }), 'bad-duration');

  // Auto-end is dated to plannedEnd, however late the app looks.
  const daysLater = L(2026, 10, 9, 17, 3);
  const auto = settleRun(r1, daysLater);
  check('auto-end: endedAt = plannedEnd, not now', auto.endedAt, r1.plannedEnd);
  check('auto-end: reason auto', auto.endReason, 'auto');
  ok('auto-end: the run is not stretched to when the app looked', Date.parse(auto.endedAt) < Date.parse(daysLater));
  check('auto-end: updatedAt is when it was written down', auto.updatedAt, daysLater);
  check('settle: before plannedEnd changes nothing', settleRun(r1, L(2026, 10, 5, 11)), r1);
  check('settle: exactly at plannedEnd ends it', settleRun(r1, r1.plannedEnd).endedAt, r1.plannedEnd);
  check('settle: an ended run is left alone', settleRun(auto, L(2027, 1, 1)), auto);
  check('auto via endRun ignores `when`', endRun(r1, L(2030, 1, 1), 'auto', daysLater).endedAt, r1.plannedEnd);
  throws('auto before plannedEnd is refused', () => endRun(r1, null, 'auto', L(2026, 10, 5, 10)), 'too-early');

  // Manual, early.
  const early = endRun(r1, L(2026, 10, 5, 10, 40), 'manual', L(2026, 10, 5, 10, 40));
  check('manual end: endedAt = the moment', early.endedAt, L(2026, 10, 5, 10, 40));
  check('manual end: reason manual', early.endReason, 'manual');
  check('manual end: plannedEnd is kept as history', early.plannedEnd, r1.plannedEnd);
  check('manual end: ended', statusOf(early, L(2026, 10, 5, 10, 41)), 'ended');
  throws('manual end before the start is refused', () => endRun(r1, L(2026, 10, 5, 9), 'manual', L(2026, 10, 5, 10)), 'before-start');
  throws('manual end at/after plannedEnd is refused (that was an auto-end)',
    () => endRun(r1, r1.plannedEnd, 'manual', L(2026, 10, 5, 12)), 'not-running');
  // Past the plan the run has ended, written down or not: the answer must not
  // depend on whether reconcile got there first.
  check('past the plan: a backdated manual end is refused before settle',
    endProblem(r1, L(2026, 10, 5, 10, 30), 'manual', L(2026, 10, 5, 12)), 'not-running');
  check('past the plan: …and after settle',
    endProblem(settleRun(r1, L(2026, 10, 5, 12)), L(2026, 10, 5, 10, 30), 'manual', L(2026, 10, 5, 12)), 'not-running');
  check('a bad now is named, not thrown', endProblem(r1, L(2026, 10, 5, 10), 'manual', 'garbage'), 'bad-now');
  check('a null now is named too', endProblem(r1, L(2026, 10, 5, 10), 'manual', null), 'bad-now');
  throws('endRun with a bad now throws that code', () => endRun(r1, L(2026, 10, 5, 10), 'manual', null), 'bad-now');
  throws('startRun with a bad now is refused', () => startRun(r0, 'garbage', TWO_H), 'bad-now');
  check('settle with a bad now changes nothing', settleRun(r1, 'garbage'), r1);
  throws('manual end in the future is refused', () => endRun(r1, L(2026, 10, 5, 11), 'manual', L(2026, 10, 5, 10)), 'in-future');
  throws('ending twice is refused', () => endRun(early, L(2026, 10, 5, 10, 50), 'manual', L(2026, 10, 5, 10, 50)), 'not-running');
  throws('ending an unstarted run is refused', () => endRun(r0, L(2026, 10, 5, 10), 'manual', L(2026, 10, 5, 10)), 'not-running');
  throws('extended-manual on a run never extended is refused',
    () => endRun(r1, L(2026, 10, 5, 10), 'extended-manual', L(2026, 10, 5, 10)), 'not-extended');
  throws('an unknown reason is refused', () => endRun(r1, L(2026, 10, 5, 10), 'whatever', L(2026, 10, 5, 10)), 'bad-reason');

  // Extend: the planned end goes away, and only a typed time can end it.
  const ext = extendRun(r1, L(2026, 10, 5, 11));
  check('extend: plannedEnd removed', ext.plannedEnd, null);
  check('extend: flagged', [ext.extended, ext.extendedAt], [true, L(2026, 10, 5, 11)]);
  check('extend: still running days later', statusOf(ext, L(2026, 10, 12)), 'running');
  check('extend: settle never auto-ends it', settleRun(ext, L(2027, 1, 1)), ext);
  check('extend: twice is a no-op', extendRun(ext, L(2026, 10, 5, 12)), ext);
  throws('extend: after plannedEnd is refused (it already ended)', () => extendRun(r1, r1.plannedEnd), 'not-running');
  throws('extend: an announced run is refused', () => extendRun(r0, L(2026, 10, 5, 10)), 'not-running');
  throws('extended: manual (no plan) is refused', () => endRun(ext, L(2026, 10, 5, 12), 'manual', L(2026, 10, 5, 12)), 'extended');
  throws('extended: auto is refused', () => endRun(ext, null, 'auto', L(2026, 10, 6)), 'extended');

  const now = L(2026, 10, 6, 8);
  const typed = L(2026, 10, 5, 13, 25);                  // in the past, after the start
  const done = endRun(ext, typed, 'extended-manual', now);
  check('extended-manual: accepts a past time ≥ startedAt', done.endedAt, typed);
  check('extended-manual: reason', done.endReason, 'extended-manual');
  check('extended-manual: exactly startedAt is accepted', endRun(ext, ext.startedAt, 'extended-manual', now).endedAt, ext.startedAt);
  throws('extended-manual: before startedAt is refused', () => endRun(ext, L(2026, 10, 5, 9, 11), 'extended-manual', now), 'before-start');
  throws('extended-manual: in the future is refused', () => endRun(ext, L(2026, 10, 6, 9), 'extended-manual', now), 'in-future');
  throws('extended-manual: garbage is refused', () => endRun(ext, 'yesterday-ish', 'extended-manual', now), 'bad-time');
  check('endProblem: explains without throwing', endProblem(ext, L(2026, 10, 5, 9), 'extended-manual', now), 'before-start');
  check('endProblem: null when fine', endProblem(ext, typed, 'extended-manual', now), null);

  // Skip: an answer to an announcement that is not a fake run.
  const skipped = skipRun(r0, L(2026, 10, 5, 12));
  check('skip: ended, never started', [statusOf(skipped, L(2026, 10, 6)), skipped.startedAt, skipped.endReason], ['ended', null, 'skipped']);
  throws('skip: a started run is refused', () => skipRun(r1, L(2026, 10, 5, 10)), 'not-announced');
  throws('start: a skipped run is refused', () => startRun(skipped, L(2026, 10, 5, 13), TWO_H), 'not-announced');

  // Tombstones: announcements yes, history no.
  const gone = tombstoneRun(r0, L(2026, 10, 5, 12));
  check('tombstone: an announcement', [gone.deleted, gone.deletedAt], [true, L(2026, 10, 5, 12)]);
  throws('tombstone: a started run is history', () => tombstoneRun(r1, L(2026, 10, 5, 12)), 'started-runs-are-history');
  throws('tombstone: no run is named', () => tombstoneRun(null, L(2026, 10, 5, 12)), 'no-run');
  ok('tombstone: twice is a no-op', tombstoneRun(gone, L(2026, 10, 6)) === gone);

  // Due announcements: due, unanswered, live.
  const later = newRun('tev_b', L(2026, 10, 7, 9), {}, ann);
  const runs = [r0, r1, later, gone, skipped, newRun('tev_c', L(2026, 10, 4, 9), {}, ann)];
  check('due: announced and ≤ now, oldest first', dueAnnouncements(runs, L(2026, 10, 5, 10)).map(r => r.eventId), ['tev_c', 'tev_a']);
  check('due: exactly at announcedAt counts', dueAnnouncements([r0], ann).length, 1);
  check('due: not before announcedAt', dueAnnouncements([r0], L(2026, 10, 5, 8, 59)).length, 0);
  check('due: running/ended/deleted never', dueAnnouncements([r1, skipped, gone], L(2026, 10, 9)).length, 0);
}

// --- definitions: edits and merge ------------------------------------------------
{
  const t0 = L(2026, 10, 1);
  const ev = newEvent({ title: 'Bookkeeping' }, t0);
  ok('newEvent: an id', /^tev_/.test(ev.id));
  // Thursday 1 Oct, 09:00: the default "Mondays at 09:00" first falls on Monday 5 Oct.
  check('newEvent: the default schedule starts on its first occurrence', ev.schedule.startsOn, '2026-10-05');
  ok('newEvent: a recurring schedule carries a zone', typeof ev.schedule.tz === 'string' && ev.schedule.tz.length > 0);
  check('newEvent: every field stamped', ev.fieldAt, { title: t0, schedule: t0, defaultDuration: t0, fullscreen: t0, image: t0 });

  const same0 = updateEvent(ev, { title: 'Bookkeeping', schedule: { ...ev.schedule } }, L(2026, 10, 2));
  ok('updateEvent: an unchanged save returns the event itself', same0 === ev);

  // Phone renames at 10:00; laptop reschedules at 11:00 without having seen it.
  const phone = updateEvent(ev, { title: 'Monthly books' }, L(2026, 10, 2, 10), 'dev_phone');
  const laptop = updateEvent(ev, { schedule: rec('month', 1, 'end', '17:00', '2026-10-01') }, L(2026, 10, 2, 11), 'dev_mac');
  const m1 = mergeEvent(phone, laptop);
  const m2 = mergeEvent(laptop, phone);
  same('mergeEvent: order-independent', m1, m2);
  check('mergeEvent: keeps the rename', m1.title, 'Monthly books');
  check('mergeEvent: keeps the reschedule', m1.schedule.anchor, 'end');
  check('mergeEvent: stamps follow the winners', [m1.fieldAt.title, m1.fieldAt.schedule], [L(2026, 10, 2, 10), L(2026, 10, 2, 11)]);
  same('mergeEvent: idempotent', mergeEvent(m1, phone), m1);
  same('mergeEvent: idempotent (twice)', mergeEvent(m1, m1), m1);

  // Same field on both: the later edit wins, in either order.
  const a = updateEvent(ev, { title: 'A' }, L(2026, 10, 3, 9));
  const b = updateEvent(ev, { title: 'B' }, L(2026, 10, 3, 8));
  check('mergeEvent: same field — later wins', [mergeEvent(a, b).title, mergeEvent(b, a).title], ['A', 'A']);

  // A tombstone is final, even against a newer edit.
  const dead = tombstoneEvent(ev, L(2026, 10, 2, 9));
  const edited = updateEvent(ev, { title: 'Still here?' }, L(2026, 10, 4));
  check('mergeEvent: delete beats a later edit', [mergeEvent(dead, edited).deleted, mergeEvent(edited, dead).deleted], [true, true]);
  ok('mergeEvent: and keeps its deletedAt', mergeEvent(edited, dead).deletedAt === L(2026, 10, 2, 9));

  // Fields this version doesn't know survive, from either side.
  const future = { ...updateEvent(ev, { title: 'x' }, L(2026, 10, 5)), colour: 'rose' };
  const other = { ...ev, legacyNote: 'kept' };
  const mf = mergeEvent(future, other);
  check('mergeEvent: unknown fields survive (newer side)', mf.colour, 'rose');
  check('mergeEvent: unknown fields survive (older side)', mf.legacyNote, 'kept');
  // …and a field a future version stamps is merged per field too
  const fa = { ...ev, colour: 'sage', fieldAt: { ...ev.fieldAt, colour: L(2026, 10, 9) }, updatedAt: L(2026, 10, 2) };
  const fb = { ...ev, colour: 'rose', fieldAt: { ...ev.fieldAt, colour: L(2026, 10, 3) }, updatedAt: L(2026, 10, 8) };
  check('mergeEvent: a future stamped field merges per field', [mergeEvent(fa, fb).colour, mergeEvent(fb, fa).colour], ['sage', 'sage']);

  const listA = [phone, newEvent({ id: 'tev_only_a', title: 'A' }, t0)];
  const listB = [laptop, newEvent({ id: 'tev_only_b', title: 'B' }, t0)];
  const byId = l => [...l].sort((x, y) => (x.id < y.id ? -1 : 1));
  same('mergeEvents: converges in both directions', byId(mergeEvents(listA, listB)), byId(mergeEvents(listB, listA)));
  same('mergeEvents: idempotent', byId(mergeEvents(mergeEvents(listA, listB), listB)), byId(mergeEvents(listA, listB)));
}

// --- runs: merge cases ----------------------------------------------------------
{
  const ann = L(2026, 10, 5, 9);
  const base = newRun('tev_a', ann, { title: 'T' }, ann);
  const running = startRun(base, L(2026, 10, 5, 9, 5), TWO_H, 'dev_a');            // plannedEnd 11:05
  const manual = endRun(running, L(2026, 10, 5, 10), 'manual', L(2026, 10, 5, 10), 'dev_a');
  const both = (name, x, y, fn) => {
    const m1 = mergeRun(x, y);
    const m2 = mergeRun(y, x);
    same(`${name} — order-independent`, m1, m2);
    same(`${name} — idempotent`, mergeRun(m1, x), m1);
    same(`${name} — idempotent (other side)`, mergeRun(m1, y), m1);
    fn(m1);
  };

  both('ended vs an OLDER running copy', manual, running, m =>
    check('…stays ended (no resurrection)', [m.endedAt, m.endReason], [L(2026, 10, 5, 10), 'manual']));
  both('ended vs an OLDER announced copy', manual, base, m =>
    check('…stays ended, start kept', [m.startedAt, m.endedAt], [running.startedAt, L(2026, 10, 5, 10)]));
  // A stale device extends AFTER the run was ended elsewhere: the end stands.
  const lateExtend = extendRun(running, L(2026, 10, 5, 10, 30), 'dev_b');
  both('manual end vs a NEWER stale extension', manual, lateExtend, m =>
    check('…an end is final, and the late extension never happened', [m.endedAt, m.endReason, m.extended, m.plannedEnd],
      [L(2026, 10, 5, 10), 'manual', false, running.plannedEnd]));

  // Auto-end found late on device A, while device B had stopped it by hand earlier.
  const autoA = settleRun(running, L(2026, 10, 8), 'dev_a');
  const manualB = endRun(running, L(2026, 10, 5, 10, 15), 'manual', L(2026, 10, 5, 10, 15), 'dev_b');
  both('manual (earlier) vs auto (written later)', autoA, manualB, m =>
    check('…the earlier real end wins — no stretching', [m.endedAt, m.endReason], [L(2026, 10, 5, 10, 15), 'manual']));

  // Device B extended before the plan ran out; device A, not knowing, auto-ended.
  const extB = extendRun(running, L(2026, 10, 5, 11), 'dev_b');
  both('auto-end vs an extension that came first', autoA, extB, m =>
    check('…the run is still open, extended', [m.endedAt, m.extended, m.plannedEnd], [null, true, null]));
  // …and when B later ends it with a typed time, that is the end.
  const extEndB = endRun(extB, L(2026, 10, 5, 14), 'extended-manual', L(2026, 10, 6), 'dev_b');
  both('auto-end vs extended-manual end', autoA, extEndB, m =>
    check('…the typed time', [m.endedAt, m.endReason], [L(2026, 10, 5, 14), 'extended-manual']));

  // Both devices auto-end: identical facts, one record.
  const autoB = settleRun(running, L(2026, 10, 6), 'dev_b');
  both('auto vs auto', autoA, autoB, m => check('…at plannedEnd', m.endedAt, running.plannedEnd));

  // Two manual ends: the first press.
  const m1 = endRun(running, L(2026, 10, 5, 9, 40), 'manual', L(2026, 10, 5, 9, 40), 'dev_a');
  const m2 = endRun(running, L(2026, 10, 5, 10, 50), 'manual', L(2026, 10, 5, 10, 50), 'dev_b');
  both('two manual ends', m1, m2, m => check('…the earlier', m.endedAt, L(2026, 10, 5, 9, 40)));

  // Start pressed on both devices: the first press, and its plan.
  const sA = startRun(base, L(2026, 10, 5, 9, 1), TWO_H, 'dev_a');
  const sB = startRun(base, L(2026, 10, 5, 9, 30), TWO_H, 'dev_b');
  both('two starts', sA, sB, m => check('…the earlier start and its plan', [m.startedAt, m.plannedEnd], [sA.startedAt, sA.plannedEnd]));
  // B auto-ended from its own (later) start: re-dated to the merged plan.
  const autoFromB = settleRun(sB, L(2026, 10, 7), 'dev_b');
  both('two starts, one auto-end', sA, autoFromB, m =>
    check('…auto-end follows the real start', [m.startedAt, m.endedAt], [sA.startedAt, sA.plannedEnd]));

  // A tombstone never deletes history; it does delete an announcement.
  const tomb = tombstoneRun(base, L(2026, 10, 5, 9, 30), 'dev_b');
  both('started vs tombstone', running, tomb, m => check('…started wins', [m.deleted, m.startedAt], [false, running.startedAt]));
  both('announced vs tombstone', base, tomb, m => check('…deleted', m.deleted, true));

  // A skip loses to a start: somebody is doing it after all.
  const skip = skipRun(base, L(2026, 10, 5, 9, 2), 'dev_b');
  both('skip vs start', skip, running, m => check('…running', [m.endedAt, m.endReason, !!m.startedAt], [null, null, true]));
  both('skip vs announced', skip, base, m => check('…skipped', m.endReason, 'skipped'));

  // Start pressed on BOTH devices with different plans: everything is read
  // against the first start, and no merge may produce an end later than one a
  // device recorded, or one in the future.
  const sA1 = startRun(base, L(2026, 10, 5, 9, 1), { value: 1, unit: 'days' }, 'dev_a');   // plan: tomorrow 09:01
  const sB2 = startRun(base, L(2026, 10, 5, 9, 30), TWO_H, 'dev_b');                      // plan: 11:30
  const autoB2 = settleRun(sB2, L(2026, 10, 5, 12), 'dev_b');
  both('two starts, the later one auto-ended first', sA1, autoB2, m =>
    check('…ends at the end B recorded, not at A\'s plan tomorrow', [m.startedAt, m.endedAt, m.endReason, m.plannedEnd],
      [sA1.startedAt, L(2026, 10, 5, 11, 30), 'auto', L(2026, 10, 5, 11, 30)]));

  const sA2 = startRun(base, L(2026, 10, 5, 9, 1), TWO_H, 'dev_a');                          // plan: 11:01
  const endB2 = endRun(sB2, L(2026, 10, 5, 11, 20), 'manual', L(2026, 10, 5, 11, 20), 'dev_b');
  both('two starts, a hand end after the first start\'s plan', sA2, endB2, m =>
    check('…the first start\'s plan ran out first', [m.endedAt, m.endReason, m.plannedEnd],
      [L(2026, 10, 5, 11, 1), 'auto', L(2026, 10, 5, 11, 1)]));
  const autoA2 = settleRun(sA2, L(2026, 10, 5, 12), 'dev_a');
  both('two starts, the recorded auto-end vs a later hand end', autoA2, endB2, m =>
    check('…the recorded end stands', [m.endedAt, m.endReason], [L(2026, 10, 5, 11, 1), 'auto']));
  const extB2 = extendRun(sB2, L(2026, 10, 5, 11, 10), 'dev_b');
  both('two starts, an extension after the first plan ran out', autoA2, extB2, m =>
    check('…does not reopen the run', [m.endedAt, m.endReason, m.extended], [L(2026, 10, 5, 11, 1), 'auto', false]));
  const extA2 = extendRun(sA2, L(2026, 10, 5, 10), 'dev_a');
  both('two starts, an extension within the first plan', extA2, autoB2, m =>
    check('…keeps it open (B\'s auto-end came after the extension)', [m.endedAt, m.extended, m.plannedEnd], [null, true, null]));

  // A record without facts (written by hand, or by anything older) still merges.
  const bare = { ...manual };
  delete bare.facts;
  both('a record without facts', bare, running, m =>
    check('…reads its facts back from its fields', [m.endedAt, m.endReason, m.facts.handEnd.at], [L(2026, 10, 5, 10), 'manual', L(2026, 10, 5, 10)]));

  // Unknown fields are not lost.
  const extra = { ...manual, futureField: 42 };
  both('unknown fields', extra, running, m => check('…kept', m.futureField, 42));

  // Collections converge both ways.
  const A = [manual, newRun('tev_x', ann, {}, ann)];
  const B = [running, newRun('tev_y', ann, {}, ann)];
  const byId = l => [...l].sort((x, y) => (x.id < y.id ? -1 : 1));
  same('mergeRuns: converges in both directions', byId(mergeRuns(A, B)), byId(mergeRuns(B, A)));
  same('mergeRuns: idempotent', byId(mergeRuns(mergeRuns(A, B), B)), byId(mergeRuns(A, B)));
}

// --- one event, one open run: what the merge can't fix, reconcile can ------------
//
// A merge can reopen a run whose successor the other device already made:
// the phone extended R1 (offline), the laptop auto-ended it, announced R2 and
// started it the next morning. The extension stands — and R1 is closed where
// R2 began ('superseded').
{
  const ev = newEvent({ title: 'Daily', schedule: rec('day', 1, 'start', '09:00', '2026-10-01') }, L(2026, 9, 30));
  const R1 = startRun(newRun(ev.id, L(2026, 10, 5, 9), { title: 'Daily' }, L(2026, 10, 5, 9)), L(2026, 10, 5, 9, 5), TWO_H, 'both');
  const phoneR1 = extendRun(R1, L(2026, 10, 5, 10, 30), 'phone');
  const laptopR1 = settleRun(R1, L(2026, 10, 5, 11, 10), 'laptop');
  const nextAt = expectedNextAt(ev, [laptopR1]);
  check('two open: the laptop announces the next morning', nextAt, L(2026, 10, 6, 9));
  const R2 = startRun(newRun(ev.id, nextAt, { title: 'Daily' }, L(2026, 10, 5, 11, 10)), L(2026, 10, 6, 9, 2), TWO_H, 'laptop');
  const merged = mergeRuns([laptopR1, R2], [phoneR1]);
  const r1 = merged.find(r => r.id === R1.id);
  check('two open: the merge reopens R1 (the extension came first)', [r1.endedAt, r1.extended], [null, true]);
  const fixed = supersedeRun(r1, R2.startedAt, L(2026, 10, 6, 9, 3), 'reconcile');
  check('two open: superseded at the next run\'s start', [fixed.endedAt, fixed.endReason], [R2.startedAt, 'superseded']);
  check('two open: the supersede merges back the same on the phone', mergeRun(fixed, phoneR1).endedAt, R2.startedAt);
  check('two open: a typed end before it still wins', mergeRun(fixed, endRun(phoneR1, L(2026, 10, 5, 15), 'extended-manual', L(2026, 10, 6), 'phone')).endedAt, L(2026, 10, 5, 15));
  check('two open: superseding never goes before the start', supersedeRun(phoneR1, L(2026, 10, 5, 8), L(2026, 10, 6)).endedAt, R1.startedAt);
  ok('two open: an ended run is left alone', supersedeRun(laptopR1, L(2026, 10, 6, 9), L(2026, 10, 6, 10)) === laptopR1);
  ok('two open: so is one whose plan ran out, written down or not', supersedeRun(R1, L(2026, 10, 6, 9), L(2026, 10, 6, 10)) === R1);
  check('two open: never at a time still ahead', supersedeRun(phoneR1, L(2026, 10, 7), L(2026, 10, 6, 10)).endedAt, L(2026, 10, 6, 10));
  // and the successor rule stays defined while something runs
  check('two open: expectedNextAt with a run going is after its start', expectedNextAt(ev, [R1]), L(2026, 10, 6, 9));
}

// --- events: a side without a field makes no claim to it --------------------------
{
  const utc = (h, mi = 0) => new Date(Date.UTC(2026, 9, 5, h, mi)).toISOString();
  const base = { ...newEvent({ id: 'tev_c', title: 'C' }, utc(6)), id: 'tev_c' };
  // the phone (a newer version) has a stamped `colour`; the laptop doesn't know it
  const phone1 = { ...base, colour: 'sage', fieldAt: { ...base.fieldAt, colour: utc(8) }, updatedAt: utc(8) };
  const laptop = updateEvent(base, { title: 'Renamed' }, utc(10));
  const phone2 = { ...phone1, colour: 'mint', fieldAt: { ...phone1.fieldAt, colour: utc(9) }, updatedAt: utc(9) };
  const server1 = mergeEvent(phone1, laptop);        // phone syncs, then the laptop
  const final = mergeEvent(server1, phone2);         // then the phone again
  check('events: a later edit of a field the other side lacks survives', [final.colour, final.title], ['mint', 'Renamed']);
  check('events: …in any grouping', stable(mergeEvent(phone1, mergeEvent(laptop, phone2))), stable(final));

  let seed = 99;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pick = xs => xs[Math.floor(rnd() * xs.length)];
  let bad = 0;
  for (let i = 0; i < 4000; i++) {
    const mk = (dev, off) => {
      let e = { ...base, updatedAt: utc(6), updatedBy: null };
      for (let k = 0; k < 3; k++) {
        const at = new Date(Date.parse(utc(7)) + (k * 20 + Math.floor(rnd() * 15)) * 60000 + off).toISOString();
        const op = pick(['title', 'dur', 'colour', 'stampedColour', 'note', 'tomb', 'noop']);
        if (op === 'title') e = updateEvent(e, { title: 't' + Math.floor(rnd() * 4) }, at, dev);
        if (op === 'dur') e = updateEvent(e, { defaultDuration: { value: 1 + Math.floor(rnd() * 3), unit: 'hours' } }, at, dev);
        if (op === 'colour') e = { ...e, colour: pick(['a', 'b', 'c']), updatedAt: at, updatedBy: dev };
        if (op === 'stampedColour') e = { ...e, colour: pick(['a', 'b', 'c']), fieldAt: { ...e.fieldAt, colour: at }, updatedAt: at, updatedBy: dev };
        if (op === 'note') e = updateEvent(e, { note: pick(['x', 'y', null]) }, at, dev);
        if (op === 'tomb') e = tombstoneEvent(e, at, dev);
      }
      return e;
    };
    const a = mk('dev_a', 0), b = mk('dev_b', 1), c = mk('dev_c', 2);
    const outs = [
      mergeEvent(mergeEvent(a, b), c), mergeEvent(a, mergeEvent(b, c)), mergeEvent(mergeEvent(c, a), b),
      mergeEvent(c, mergeEvent(b, a)), mergeEvent(mergeEvent(b, c), a), mergeEvent(mergeEvent(a, c), b)
    ].map(stable);
    if (new Set(outs).size !== 1) { if (bad++ < 3) console.error('FAIL  events fuzz: grouping changed the result', stable({ a, b, c })); continue; }
    const m = mergeEvent(mergeEvent(a, b), c);
    for (const x of [a, b, c]) if (stable(mergeEvent(m, x)) !== stable(m)) { if (bad++ < 3) console.error('FAIL  events fuzz: merging again changed it'); }
    if (m.deleted !== (a.deleted || b.deleted || c.deleted)) { if (bad++ < 3) console.error('FAIL  events fuzz: tombstone not sticky'); }
    for (const k of ['colour', 'note']) {
      if ([a, b, c].some(x => x[k] !== undefined) && m[k] === undefined) { if (bad++ < 3) console.error(`FAIL  events fuzz: ${k} lost`); }
    }
  }
  if (bad) failures += bad; else passes++;
}

// --- duplicates inside one list are merged, not overwritten ------------------------
{
  const ann = L(2026, 10, 6, 9);
  const fresh = newRun('tev_d', ann, {}, L(2026, 10, 5, 11));
  const started = startRun(fresh, L(2026, 10, 6, 9, 2), TWO_H, 'dev');
  const ended = endRun(started, L(2026, 10, 6, 10), 'manual', L(2026, 10, 6, 10), 'dev');
  for (const [name, local] of [['started then fresh', [started, fresh]], ['ended then fresh', [ended, fresh]], ['fresh then started', [fresh, started]]]) {
    const one = mergeRuns(local, []);
    const two = mergeRuns([], local);
    check(`duplicates (${name}): one record`, [one.length, two.length], [1, 1]);
    check(`duplicates (${name}): the start survives either way`, [one[0].startedAt, two[0].startedAt], [started.startedAt, started.startedAt]);
    same(`duplicates (${name}): either side gives the same record`, one[0], two[0]);
  }
  const ev = newEvent({ id: 'tev_dup', title: 'A' }, L(2026, 10, 1));
  const renamed = updateEvent(ev, { title: 'B' }, L(2026, 10, 2));
  check('duplicates: events fold too', [mergeEvents([renamed, ev], []).map(e => e.title), mergeEvents([ev, renamed], []).map(e => e.title)], [['B'], ['B']]);
}

// --- runs: merge algebra under random histories -------------------------------
//
// Three devices each apply a random valid history to the same announcement,
// then every merge order and grouping must give the same record, merging again
// must change nothing, and the record must satisfy the invariants.
{
  let seed = 20261005;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pick = xs => xs[Math.floor(rnd() * xs.length)];
  const ann = Date.parse(L(2026, 10, 5, 9));
  const MIN = 60000;

  function history(dev, offset) {
    let r = newRun('tev_f', iso(ann), { title: 'F' }, iso(ann));
    let t = ann - 30 * MIN + offset;          // may act before the announcement (early start)
    for (let step = 0; step < 6; step++) {
      t += Math.floor(rnd() * 90) * MIN + 3;   // distinct per device: offsets are 0/1/2 ms apart mod 3
      const now = iso(t);
      const op = pick(['start', 'start', 'extend', 'end', 'extEnd', 'settle', 'skip', 'tomb', 'supersede', 'noop']);
      try {
        if (op === 'start') r = startRun(r, now, pick([{ value: 1, unit: 'hours' }, { value: 3, unit: 'hours' }, { value: 1, unit: 'days' }]), dev);
        if (op === 'extend') r = extendRun(r, now, dev);
        if (op === 'end') r = endRun(r, now, 'manual', now, dev);
        if (op === 'extEnd') {
          const s = Date.parse(r.startedAt);
          r = endRun(r, iso(s + Math.floor(rnd() * Math.max(1, t - s))), 'extended-manual', now, dev);
        }
        if (op === 'settle') r = settleRun(r, now);
        if (op === 'skip') r = skipRun(r, now, dev);
        if (op === 'tomb') r = tombstoneRun(r, now, dev);
        if (op === 'supersede') r = supersedeRun(r, iso(t - Math.floor(rnd() * 120) * MIN), now, dev);
      } catch { /* an invalid step for this state — the history just skips it */ }
    }
    return r;
  }
  const iso = ms => new Date(ms).toISOString();

  let bad = 0;
  const report = (what, ctx) => { if (bad++ < 5) console.error(`FAIL  fuzz: ${what}\n      ${JSON.stringify(ctx)}`); };
  for (let round = 0; round < 6000; round++) {
    const a = history('dev_a', 0);
    const b = history('dev_b', 1);
    const c = history('dev_c', 2);
    const orders = [
      mergeRun(mergeRun(a, b), c), mergeRun(a, mergeRun(b, c)), mergeRun(mergeRun(c, a), b),
      mergeRun(c, mergeRun(b, a)), mergeRun(mergeRun(b, c), a), mergeRun(mergeRun(a, c), b)
    ].map(stable);
    if (new Set(orders).size !== 1) { report('merge order changed the result', { a, b, c }); continue; }
    const m = mergeRun(mergeRun(a, b), c);
    for (const x of [a, b, c, m]) if (stable(mergeRun(m, x)) !== stable(m)) report('merging again changed it', { m, x });

    // invariants
    if (stable(deriveRun(m.facts)) !== stable(deriveRun(joinFacts(joinFacts(factsOf(a), factsOf(b)), factsOf(c))))) report('facts are not the join of the inputs', m);
    for (const k of ['startedAt', 'plannedEnd', 'extended', 'extendedAt', 'endedAt', 'endReason']) {
      if (stable(m[k]) !== stable(deriveRun(m.facts)[k])) report(`visible ${k} is not derived from the facts`, m);
    }
    if (m.endedAt && m.startedAt && Date.parse(m.endedAt) < Date.parse(m.startedAt)) report('end before start', m);
    if (m.endReason === 'auto' && m.endedAt !== m.plannedEnd) report('auto end not at plannedEnd', m);
    if (m.endReason === 'manual' && !m.extended && Date.parse(m.endedAt) >= Date.parse(m.plannedEnd)) report('a manual end at/after the plan', m);
    if (m.extended && m.plannedEnd) report('extended with a plan', m);
    if (m.deleted && m.startedAt) report('a started run deleted', m);
    if (m.endReason === 'skipped' && m.startedAt) report('skipped but started', m);
    if (m.endReason === 'superseded' && (!m.startedAt || m.endedAt < m.startedAt)) report('superseded before its start', m);
    if (!!m.endedAt !== !!m.endReason) report('end without reason (or reverse)', m);
    const lastWrite = [a, b, c].map(x => x.updatedAt).sort().pop();
    if (m.endedAt && m.endedAt > lastWrite) report('an end in the future of every write', { m, lastWrite });
    // an end by hand on any device survives; no end is later than any end a
    // device recorded (an auto-end counts unless an Extend came before it)
    for (const x of [a, b, c]) {
      if (!x.endedAt || x.endReason === 'skipped') continue;
      const hand = x.endReason === 'manual' || x.endReason === 'extended-manual';
      const voided = !hand && m.facts.extendedAt && Date.parse(m.facts.extendedAt) < Date.parse(x.endedAt);
      if (hand && !m.endedAt) report('a manual end was resurrected', { x, m });
      if (!voided && m.endedAt && Date.parse(m.endedAt) > Date.parse(x.endedAt)) report('the merge stretched a run', { x, m });
    }
    // the earliest start any device saw is the start
    const starts = [a, b, c].filter(x => x.startedAt).map(x => x.startedAt).sort();
    if ((starts[0] || null) !== m.startedAt) report('not the first start', { starts, m });
  }
  if (bad) { failures += bad; } else passes++;
}

// --- reconcile: what the clock has already decided ---------------------------------
var TWO_H_R = { value: 2, unit: 'hours' };
{
  const H = 3600000;
  const at = (d, h = 9, mi = 0) => L(2026, 10, d, h, mi);
  const daily = newEvent({ id: 'tev_r', title: 'Run', defaultDuration: TWO_H_R, schedule: rec('day', 1, 'start', '09:00', '2026-10-01') }, at(1, 8));
  const open = list => list.filter(r => !r.deleted && !r.endedAt);

  // An overdue run, found days later: ended at its plan, next one announced.
  const started = startRun(newRun(daily.id, at(5), { title: 'Run' }, at(5)), at(5, 9, 5), TWO_H_R);
  const r1 = reconcile([daily], [started], at(9, 18));
  const ended = r1.runs.find(r => r.id === started.id);
  check('reconcile: the overdue run ends at its planned end', [ended.endedAt, ended.endReason], [started.plannedEnd, 'auto']);
  ok('reconcile: …not when the app looked', Date.parse(ended.endedAt) < Date.parse(at(9, 18)));
  check('reconcile: one follow-up, the day after the start', open(r1.runs).map(r => r.announcedAt), [at(6)]);
  check('reconcile: its id is derived', open(r1.runs)[0].id, runIdFor(daily.id, at(6)));
  check('reconcile: reports what it did', [r1.changed, r1.ended, r1.created.length], [true, [started.id], 1]);
  check('reconcile: the follow-up is overdue and due at once (no expiry)', dueAnnouncements(r1.runs, at(9, 18)).length, 1);
  const again = reconcile([daily], r1.runs, at(9, 19));
  ok('reconcile: idempotent — the very same array back', again.runs === r1.runs && !again.changed);
  ok('reconcile: a standing announcement survives any wait', reconcile([daily], r1.runs, L(2027, 6, 1)).runs === r1.runs);

  // Two devices, reconciling the same data at different times, agree.
  const a = reconcile([daily], [started], at(5, 12)).runs;
  const b = reconcile([daily], [started], at(8, 7)).runs;
  const ids = l => l.map(r => r.id).sort();
  check('reconcile: two devices make the same records', ids(a), ids(b));
  const both = mergeRuns(a, b);
  check('reconcile: …which sync folds into one open run', open(both).length, 1);
  same('reconcile: …in either direction', [...mergeRuns(a, b)].sort((x, y) => (x.id < y.id ? -1 : 1)), [...mergeRuns(b, a)].sort((x, y) => (x.id < y.id ? -1 : 1)));

  // A fresh definition gets its first announcement.
  const fresh = reconcile([daily], [], at(1, 8, 30));
  check('reconcile: a fresh definition announces its first occurrence', open(fresh.runs).map(r => r.announcedAt), [at(1)]);
  check('reconcile: …titled from the definition', open(fresh.runs)[0].title, 'Run');

  // Running + waiting (a duplicate from elsewhere): the waiting one goes.
  const waitingDup = newRun(daily.id, at(6), {}, at(5));
  const rw = reconcile([daily], [startRun(newRun(daily.id, at(5), {}, at(5)), at(5, 9), { value: 2, unit: 'days' }), waitingDup], at(5, 10));
  check('reconcile: no announcement beside a running run', open(rw.runs).map(r => !!r.startedAt), [true]);
  check('reconcile: …it is tombstoned, not dropped', rw.runs.find(r => r.id === waitingDup.id).deleted, true);

  // Two waiting announcements: the one the schedule calls for stays.
  const w1 = newRun(daily.id, at(6), {}, at(5));
  const w2 = newRun(daily.id, at(7), {}, at(5));
  const done5 = endRun(startRun(newRun(daily.id, at(5), {}, at(5)), at(5, 9), TWO_H_R), at(5, 10), 'manual', at(5, 10));
  const rr = reconcile([daily], [done5, w2, w1], at(5, 11));
  check('reconcile: one waiting run — the scheduled one', open(rr.runs).map(r => r.id), [w1.id]);

  // The schedule moved (here or on the other device): the waiting run follows.
  const moved = updateEvent(daily, { schedule: rec('day', 1, 'start', '18:00', '2026-10-01') }, at(5, 11));
  const rm = reconcile([moved], rr.runs, at(5, 11, 1));
  check('reconcile: an edited schedule replaces the waiting run', open(rm.runs).map(r => r.announcedAt), [at(5, 18)]);
  ok('reconcile: …the old one is a tombstone', rm.runs.find(r => r.id === w1.id).deleted);
  const back = updateEvent(moved, { schedule: rec('day', 1, 'start', '09:00', '2026-10-01') }, at(5, 11, 2));
  const rb = reconcile([back], rm.runs, at(5, 11, 3));
  check('reconcile: moved back, the derived id is taken by a tombstone — a suffix', open(rb.runs).map(r => r.id), [`${runIdFor(daily.id, at(6))}#2`]);
  check('reconcile: …and nothing else changed', rb.runs.filter(r => r.deleted).length, rm.runs.filter(r => r.deleted).length + 1);

  // A deleted definition: its announcement goes, its running run stays.
  const dead = tombstoneEvent(daily, at(5, 12));
  const rd = reconcile([dead], [w1], at(5, 12));
  check('reconcile: a deleted definition announces nothing', open(rd.runs).length, 0);
  const goingOn = startRun(newRun(daily.id, at(5), {}, at(5)), at(5, 9), { value: 1, unit: 'days' });
  const rd2 = reconcile([dead], [goingOn], at(5, 12));
  ok('reconcile: …and leaves a running run alone', rd2.runs === rd2.runs && open(rd2.runs).length === 1 && !rd2.runs[0].deleted);

  // A one-off: announced once, nothing after it ran.
  const once = newEvent({ id: 'tev_o', title: 'Once', schedule: { kind: 'once', at: at(7, 15) } }, at(5, 8));
  const ro = reconcile([once], [], at(5, 9));
  check('reconcile: a one-off is announced at its time', open(ro.runs).map(r => r.announcedAt), [at(7, 15)]);
  const oneDone = endRun(startRun(ro.runs[0], at(7, 15), TWO_H_R), at(7, 16), 'manual', at(7, 16));
  check('reconcile: …and after it ran, nothing more', reconcile([once], [oneDone], at(8)).runs.length, 1);

  // A schedule this device can't read (a newer version's period, a zone its
  // Intl doesn't know) is left alone: the device that can read it decides.
  const broken = { ...daily, schedule: { kind: 'recurring', every: 'fortnight', n: 1, time: '09:00' } };
  ok('reconcile: an unreadable schedule is left exactly as it is', reconcile([broken], [w1], at(5, 11)).runs.length === 1 && !reconcile([broken], [w1], at(5, 11)).changed);
  check('reconcile: …and nothing is invented for it', reconcile([broken], [], at(5, 11)).runs.length, 0);
  const unknownZone = { ...daily, schedule: { ...daily.schedule, tz: 'Mars/Olympus_Mons' } };
  ok('reconcile: an unknown zone is left to a device that knows it', !reconcile([unknownZone], [w1], at(5, 11)).changed);
  check('canEvaluate', [canEvaluate(daily.schedule), canEvaluate(broken.schedule), canEvaluate(unknownZone.schedule),
    canEvaluate({ kind: 'once', at: at(9) }), canEvaluate({ kind: 'once', at: 'soon' }), canEvaluate({ kind: 'yearly' }), canEvaluate(null),
    canEvaluate({ ...daily.schedule, tz: 'Europe/Zurich' }), canEvaluate({ ...daily.schedule, n: 0 })],
    [true, false, false, true, false, false, false, true, false]);
  ok('reconcile: a running run still drops a waiting duplicate, whatever the schedule', open(reconcile([broken], [startRun(newRun(daily.id, at(5), {}, at(5)), at(5, 9), { value: 1, unit: 'days' }), w1], at(5, 11)).runs).length === 1);

  // Two copies of the SAME occurrence, both started (the id suffix path).
  const occ = at(6);
  const copy1 = startRun(newRun(daily.id, occ, {}, at(5)), at(6, 9, 1), TWO_H_R, 'B');
  const copy2 = startRun(newRun(daily.id, occ, { id: runIdFor(daily.id, occ) + '#2' }, at(5)), at(6, 9, 2), TWO_H_R, 'A');
  const rc = reconcile([daily], [copy1, copy2], at(6, 9, 3));
  check('reconcile: two copies of one occurrence — one keeps going', open(rc.runs).map(r => r.id), [copy2.id]);
  check('reconcile: …the first gives way where the second began', [rc.runs[0].endedAt, rc.runs[0].endReason], [copy2.startedAt, 'superseded']);
  ok('reconcile: …same answer whichever order they come in', stable(reconcile([daily], [copy2, copy1], at(6, 9, 3)).runs.slice().sort((x, y) => (x.id < y.id ? -1 : 1))) === stable(rc.runs.slice().sort((x, y) => (x.id < y.id ? -1 : 1))));

  // Answered early under the OLD schedule: says nothing about the new one.
  const monthly = newEvent({ id: 'tev_m', title: 'M', schedule: rec('month', 1, 'end', '18:00', '2026-10-01') }, at(5, 8));
  const m31 = newRun(monthly.id, L(2026, 10, 31, 18), {}, at(5, 8));
  const skippedEarly = skipRun(m31, at(10));
  const weekly = updateEvent(monthly, { schedule: rec('week', 1, 'start', '09:00', '2026-10-05') }, at(12, 8));
  check('next: an early answer under the old schedule doesn\'t swallow the new one', expectedNextAt(weekly, [skippedEarly]), at(12, 9));
  const startedEarly = endRun(startRun(m31, at(10), TWO_H_R), at(10, 10), 'manual', at(10, 10));
  check('next: …started early, the same', expectedNextAt(weekly, [startedEarly]), at(12, 9));
  check('next: …while under the SAME schedule an early answer still counts its occurrence', expectedNextAt(monthly, [skippedEarly]), L(2026, 11, 30, 18));

  // The merge-review scenario: the phone extended R1 offline, the laptop
  // auto-ended it, announced R2 and started it the next morning.
  const R1 = startRun(newRun(daily.id, at(5), { title: 'Run' }, at(5)), at(5, 9, 5), TWO_H_R, 'both');
  const phone = extendRun(R1, at(5, 10, 30), 'phone');
  const laptop = reconcile([daily], [R1], at(5, 11, 10)).runs;
  const R2id = runIdFor(daily.id, at(6));
  const laptop2 = laptop.map(r => (r.id === R2id ? startRun(r, at(6, 9, 2), TWO_H_R, 'laptop') : r));
  const merged = mergeRuns(laptop2, [phone]);
  check('reconcile: the merge leaves two runs going', merged.filter(r => statusOf(r, at(6, 9, 3)) === 'running').length, 2);
  const repaired = reconcile([daily], merged, at(6, 9, 3));
  const r1x = repaired.runs.find(r => r.id === R1.id);
  check('reconcile: the reopened run is closed where the next began', [r1x.endedAt, r1x.endReason], [at(6, 9, 2), 'superseded']);
  check('reconcile: …one run going, nothing waiting', open(repaired.runs).map(r => r.id), [R2id]);
  check('reconcile: …reported', repaired.superseded, [R1.id]);
  ok('reconcile: …and that is stable', reconcile([daily], repaired.runs, at(6, 9, 4)).runs === repaired.runs);
  // The skip variant: the laptop skipped R1 and announced R2; the phone started R1.
  const skipped = reconcile([daily], [skipRun(newRun(daily.id, at(5), {}, at(5)), at(5, 9, 2), 'laptop')], at(5, 9, 2)).runs;
  const phoneStart = startRun(newRun(daily.id, at(5), {}, at(5)), at(5, 9, 5), TWO_H_R, 'phone');
  const mergedSkip = mergeRuns(skipped, [phoneStart]);
  const repairedSkip = reconcile([daily], mergedSkip, at(5, 9, 6));
  check('reconcile: start beats skip, and the successor waits for it', open(repairedSkip.runs).map(r => [r.id, !!r.startedAt]), [[R1.id, true]]);
  check('reconcile: …no announcement due beside it', dueAnnouncements(repairedSkip.runs, at(6, 9, 3)).length, 0);
}

// --- alarms: which ones should exist, and what to do about the ones that do ------
{
  const at = (d, h = 9, mi = 0) => L(2026, 10, d, h, mi);
  const ev = newEvent({ id: 'tev_a', title: 'Books', defaultDuration: { value: 90, unit: 'hours' }, schedule: rec('month', 1, 'start', '09:00', '2026-10-01') }, at(1, 8));
  const waiting = newRun(ev.id, at(10), { title: 'Books' }, at(5));
  const running = startRun(newRun(ev.id, at(5), { title: 'Books' }, at(5)), at(5, 9), { value: 2, unit: 'hours' });
  const extended = extendRun(running, at(5, 10));
  const desired = desiredAlarms([ev], [waiting, running], at(5, 10));
  check('alarms: an announcement and an auto-end', desired.map(a => [a.kind, a.at]), [['announce', at(10)], ['end', running.plannedEnd]]);
  check('alarms: an extended run has no auto-end', desiredAlarms([ev], [extended], at(5, 10)).length, 0);
  check('alarms: an ended run has none', desiredAlarms([ev], [settleRun(running, at(6))], at(6)).length, 0);
  check('alarms: a deleted event\'s announcement has none', desiredAlarms([tombstoneEvent(ev, at(5))], [waiting], at(5, 10)).length, 0);
  check('alarms: a running orphan keeps its auto-end', desiredAlarms([], [running], at(5, 10)).map(a => a.kind), ['end']);

  const ann = announceAlarm(ev, waiting);
  check('alarms: the body names the event (it is the spine label too)', ann.body, 'Books can be started now');
  ok('alarms: the expanded text says how long', ann.largeBody.includes('90 h') && ann.largeBody.includes('Books can be started now.'));
  ok('alarms: …and where it can be skipped', ann.largeBody.includes('skip it under Calendar → Events'));
  check('alarms: the summary line is the schedule', ann.summaryText, 'Monthly · 1st · 09:00');
  const end = endAlarm(ev, running);
  ok('alarms: the auto-end says when, and that it counts as the end', end.body === 'Books — planned end' && end.largeBody.includes('recorded as finished then'));

  // planAlarms
  const sigA = signature(ann);
  const book = { [ann.key]: { id: 11, kind: 'announce', at: ann.at, sig: sigA } };
  const p0 = planAlarms({}, [ann], at(5));
  check('plan: a new alarm is scheduled', [p0.schedule.map(a => a.key), p0.cancel.length], [[ann.key], 0]);
  const p1 = planAlarms(book, [ann], at(5));
  check('plan: an unchanged one is kept', [p1.schedule.length, p1.cancel.length, Object.keys(p1.keep)], [0, 0, [ann.key]]);
  const renamed = announceAlarm({ ...ev, title: 'Bookkeeping' }, waiting);
  const p2 = planAlarms(book, [renamed], at(5));
  check('plan: a pending one whose text changed is set again', [p2.cancel.map(c => c.id), p2.schedule.length], [[11], 1]);
  const p3 = planAlarms(book, [renamed], at(10, 9, 1));
  check('plan: a FIRED one still wanted is left alone (no pulling it from the tray)', [p3.cancel.length, p3.schedule.length], [0, 0]);
  const p4 = planAlarms(book, [], at(5));
  check('plan: a pending one no longer wanted is cancelled', p4.cancel.map(c => c.id), [11]);
  const p5 = planAlarms(book, [], at(10, 10));
  check('plan: a fired announcement that was answered is cleared', p5.cancel.map(c => c.id), [11]);
  const endBook = { [end.key]: { id: 12, kind: 'end', at: end.at, sig: signature(end) } };
  const p6 = planAlarms(endBook, [], at(5, 12));
  check('plan: a fired auto-end is forgotten but NOT cancelled (it stays true)', [p6.cancel.length, Object.keys(p6.keep).length], [0, 0]);
  const p7 = planAlarms(endBook, [], at(5, 10));
  check('plan: an auto-end no longer wanted before it fires is cancelled', p7.cancel.map(c => c.id), [12]);
  const p8 = planAlarms({}, [announceAlarm(ev, newRun(ev.id, at(4), {}, at(4)))], at(5));
  check('plan: nothing is ever scheduled in the past', p8.schedule.length, 0);
  check('plan: junk in the book is ignored', planAlarms({ x: null, y: 'z' }, [], at(5)).cancel.length, 0);

  // the book against the OS queue
  const fullBook = { ...book, ...endBook };            // announce at(10) pending; end at 11:00 on the 5th
  const q = [{ id: 11, at: new Date(at(10)), extra: { taskEvent: 'announce' } }, { id: 12, at: new Date(end.at), extra: { taskEvent: 'end' } }];
  const c0 = checkBook(fullBook, q, at(5, 10));
  check('book: entries the OS holds are kept', [Object.keys(c0.book).length, c0.cancel.length], [2, 0]);
  const c1 = checkBook(fullBook, [], at(5, 10));
  check('book: an upcoming alarm the OS lost is dropped, to be set again', [Object.keys(c1.book), c1.cancel.map(c => c.id)], [[], [11, 12]]);
  const c2 = checkBook(fullBook, [], at(5, 12));
  check('book: …but one already due is kept (delivered, not pending)', Object.keys(c2.book), [end.key]);
  const c3 = checkBook(book, [...q, { id: 99, at: new Date(at(12)), extra: { taskEvent: 'announce' } }, { id: 7, at: new Date(at(12)), extra: { module: 'planner' } }], at(5, 10));
  check('book: an orphan task-event alarm is cancelled, other modules\' are not', c3.cancel.map(c => c.id), [12, 99]);
  check('book: unreadable queue → the book is trusted', checkBook(fullBook, null, at(5, 10)).book, fullBook);
  // the restore case end to end: the book survives, the OS queue doesn't
  const afterRestore = planAlarms(checkBook(book, [], at(5)).book, [ann], at(5));
  check('book: after a restore the announcement is set again', afterRestore.schedule.map(a => a.key), [ann.key]);
}

// --- labels -----------------------------------------------------------------------
{
  check('labels: durations', [durationLabel({ value: 0.75, unit: 'hours' }), durationLabel({ value: 2, unit: 'hours' }), durationLabel({ value: 1.5, unit: 'hours' }), durationLabel({ value: 1, unit: 'days' }), durationLabel({ value: 3, unit: 'days' }), durationLabel({ value: -1, unit: 'days' })],
    ['45 min', '2 h', '1.5 h', '1 day', '3 days', '']);
  check('labels: schedules', [
    scheduleLabel(rec('month', 1, 'start', '09:00')), scheduleLabel(rec('month', 2, 'end', '18:00')),
    scheduleLabel(rec('week', 1, 'end', '20:00')), scheduleLabel(rec('week', 3, 'start', '07:30')),
    scheduleLabel(rec('day', 1, 'end', '07:00')), scheduleLabel(rec('day', 3, 'start', '07:00')),
    scheduleLabel({ kind: 'once', at: L(2026, 10, 5) }), scheduleLabel(rec('year', 1, 'start', '09:00'))
  ], ['Monthly · 1st · 09:00', 'Every 2 months · last day · 18:00', 'Weekly · Sunday · 20:00', 'Every 3 weeks · Monday · 07:30',
    'Daily · 07:00', 'Every 3 days · 07:00', 'One-off', '']);
}

// --- the editor's draft ------------------------------------------------------------
{
  const now = L(2026, 10, 5, 14, 20);
  const fresh = draftOf(null, now);
  check('draft: a new event — weekly, Monday, 09:00, one hour', [fresh.kind, fresh.every, fresh.n, fresh.anchor, fresh.time, fresh.value, fresh.unit, fresh.startsOn],
    ['recurring', 'week', '1', 'start', '09:00', '1', 'hours', '']);
  check('draft: a one-off is offered the next full hour', fresh.at, '2026-10-05T15:00');
  check('draft: nothing to call it yet', draftProblem(fresh, now), 'title');

  const ev = newEvent({ title: 'Books', defaultDuration: { value: 3, unit: 'days' }, schedule: rec('month', 2, 'end', '18:30', '2026-10-31') }, L(2026, 10, 1));
  const d = draftOf(ev, now);
  check('draft: an existing event reads back field by field', [d.title, d.kind, d.every, d.n, d.anchor, d.time, d.startsOn, d.value, d.unit],
    ['Books', 'recurring', 'month', '2', 'end', '18:30', '2026-10-31', '3', 'days']);
  check('draft: …and saves back to the same schedule', scheduleOfDraft(d), ev.schedule);
  check('draft: …and duration', eventPatchOf(d).defaultDuration, { value: 3, unit: 'days' });
  check('draft: a valid draft has no problem', draftProblem(d, now), null);

  // toggles keep both halves: flip to Once and back, the recurring part stands
  const flipped = { ...d, kind: 'once' };
  check('draft: once — a one-off schedule', scheduleOfDraft(flipped).kind, 'once');
  check('draft: …back to recurring, nothing lost', scheduleOfDraft({ ...flipped, kind: 'recurring' }), ev.schedule);
  check('draft: days ignore the anchor', scheduleOfDraft({ ...d, every: 'day', anchor: 'end' }).anchor, 'start');

  const problems = [
    [{ ...d, title: '   ' }, 'title'],
    [{ ...d, kind: 'once', at: '2026-10-05T14:00' }, 'once-at'],
    [{ ...d, kind: 'once', at: '' }, 'once-at'],
    [{ ...d, n: '0' }, 'n'], [{ ...d, n: '1.5' }, 'n'], [{ ...d, n: '100' }, 'n'], [{ ...d, n: '' }, 'n'],
    [{ ...d, time: '' }, 'time'],
    [{ ...d, startsOn: '2026-02-31' }, 'starts-on'],
    [{ ...d, value: '0' }, 'duration'], [{ ...d, value: 'abc' }, 'duration'], [{ ...d, value: '99999', unit: 'days' }, 'duration'],
    [{ ...d, kind: 'once', at: '2026-10-06T09:00' }, null]
  ];
  check('draft: every problem is named', problems.map(([x]) => draftProblem(x, now)), problems.map(([, p]) => p));
  const once = eventPatchOf({ ...d, kind: 'once', at: '2026-10-06T09:00' });
  check('draft: a one-off saves its local time as an instant', once.schedule, { kind: 'once', at: L(2026, 10, 6, 9) });
  check('draft: the title is trimmed', eventPatchOf({ ...d, title: '  Books  ' }).title, 'Books');
  check('draft: the next full LOCAL hour', draftOf(null, L(2026, 10, 5, 14, 59, 30)).at, '2026-10-05T16:00');

  // Only what changed is saved — a field the other device edited meanwhile
  // must not be stamped over by a save that never touched it.
  check('changes: a new event saves everything', Object.keys(draftChanges(null, d)).sort(), ['defaultDuration', 'fullscreen', 'image', 'schedule', 'title']);
  check('changes: an untouched edit saves nothing', draftChanges(d, { ...d }), {});
  check('changes: a rename saves only the title', draftChanges(d, { ...d, title: 'Ledger' }), { title: 'Ledger' });
  check('changes: a new duration only the duration', Object.keys(draftChanges(d, { ...d, value: '5' })), ['defaultDuration']);
  check('changes: a schedule edit only the schedule', Object.keys(draftChanges(d, { ...d, n: '3' })), ['schedule']);

  // A one-off whose time has come can still be renamed.
  const pastOnce = newEvent({ title: 'Dentist', schedule: { kind: 'once', at: L(2026, 10, 2, 10) } }, L(2026, 9, 28));
  const po = draftOf(pastOnce, now);
  check('once: an untouched past time is history, not a problem', draftProblem({ ...po, title: 'Dentist (done)' }, now, po), null);
  check('once: …but moving it into the past is', draftProblem({ ...po, at: '2026-10-03T10:00' }, now, po), 'once-at');
  check('once: …and a new one in the past too', draftProblem({ ...po, title: 'x' }, now, null), 'once-at');
}

// --- the start date the editor shows (and saves) ------------------------------------
{
  const now = L(2026, 10, 5, 14, 20);                    // a Monday afternoon
  const fresh = { ...draftOf(null, now), title: '' };
  check('start: a new weekly event starts on its first Monday — before any title', startsOnOf(null, fresh, false, now), '2026-10-12');
  check('start: …and follows the period while untouched', startsOnOf(null, { ...fresh, every: 'month', anchor: 'end' }, false, now), '2026-10-31');
  check('start: picked by hand, it stands', startsOnOf(null, { ...fresh, startsOn: '2026-11-02' }, true, now), '2026-11-02');
  check('start: cleared by hand, back to the rule', startsOnOf(null, { ...fresh, startsOn: '' }, true, now), '2026-10-12');
  check('start: nothing while the schedule makes no sense', startsOnOf(null, { ...fresh, n: '0' }, false, now), '');
  const ev = newEvent({ title: 'E', schedule: rec('week', 2, 'start', '09:00', '2026-09-28') }, L(2026, 9, 20));
  const base = draftOf(ev, now);
  check('start: an existing event keeps its phase', startsOnOf(base, { ...base, time: '10:30' }, false, now), '2026-09-28');
  check('start: …until its period changes', startsOnOf(base, { ...base, every: 'month', anchor: 'end' }, false, now), '2026-10-31');
  check('start: …or its n', startsOnOf(base, { ...base, n: '3' }, false, now), '2026-10-12');
  check('start: one-offs have none', startsOnOf(null, { ...fresh, kind: 'once' }, false, now), '');
}

// --- what an event is waiting on -------------------------------------------------------
{
  const now = L(2026, 10, 5, 14, 20);
  const ev = newEvent({ id: 'tev_u', title: 'U', schedule: rec('day', 1, 'start', '09:00', '2026-10-01') }, L(2026, 10, 1, 8));
  const view = r => reconcile([ev], r, now).runs;
  check('upcoming: an unanswered announcement waits', [upcomingOf(ev, view([]), now).kind, upcomingOf(ev, view([]), now).since], ['waiting', L(2026, 10, 1, 9)]);
  const going = startRun(newRun(ev.id, L(2026, 10, 5, 9), {}, L(2026, 10, 5, 9)), L(2026, 10, 5, 14), TWO_H_R);
  const u = upcomingOf(ev, view([going]), now);
  check('upcoming: a run going, and what comes after it', [u.kind, u.since, u.next], ['running', L(2026, 10, 5, 14), L(2026, 10, 6, 9)]);
  const done = endRun(going, L(2026, 10, 5, 14, 10), 'manual', L(2026, 10, 5, 14, 10));
  const n = upcomingOf(ev, view([done]), now);
  check('upcoming: after a run, the next announcement', [n.kind, n.at], ['next', L(2026, 10, 6, 9)]);
  const once = newEvent({ id: 'tev_o2', schedule: { kind: 'once', at: L(2026, 10, 5, 9) } }, L(2026, 10, 1));
  const oneDone = endRun(startRun(newRun(once.id, L(2026, 10, 5, 9), {}, L(2026, 10, 5, 9)), L(2026, 10, 5, 9), TWO_H_R), L(2026, 10, 5, 10), 'manual', L(2026, 10, 5, 10));
  check('upcoming: a one-off that ran has nothing ahead', upcomingOf(once, reconcile([once], [oneDone], now).runs, now).kind, 'none');
}

// --- runs as calendar history ------------------------------------------------------
{
  const now = L(2026, 10, 7, 12);
  const mk = (id, ann) => newRun('tev_h', ann, { id, title: 'H' }, ann);
  const ahead = mk('ahead', L(2026, 10, 9, 9));
  const waiting = mk('waiting', L(2026, 10, 7, 9));
  const skipped = skipRun(mk('skipped', L(2026, 10, 6, 9)), L(2026, 10, 6, 11));
  const sameDay = endRun(startRun(mk('same', L(2026, 10, 5, 9)), L(2026, 10, 5, 9, 5), TWO_H_R), L(2026, 10, 5, 10), 'manual', L(2026, 10, 5, 10));
  const threeDays = settleRun(startRun(mk('three', L(2026, 10, 3, 9)), L(2026, 10, 3, 18), { value: 2, unit: 'days' }), L(2026, 10, 7));
  const going = startRun(mk('going', L(2026, 10, 6, 9)), L(2026, 10, 6, 22), { value: 3, unit: 'days' });
  const midnight = endRun(extendRun(startRun(mk('mid', L(2026, 10, 4, 9)), L(2026, 10, 4, 21), TWO_H_R), L(2026, 10, 4, 22)), L(2026, 10, 5, 0, 0), 'extended-manual', L(2026, 10, 6));
  const gone = tombstoneRun(mk('gone', L(2026, 10, 7, 8)), L(2026, 10, 7, 8, 30));
  const all = [ahead, waiting, skipped, sameDay, threeDays, going, midnight, gone];
  const on = key => runsOnDay(all, key, now).map(e => `${e.run.id}:${e.kind}${e.continues ? '<' : ''}${e.goesOn ? '>' : ''}`);
  check('history: a run still ahead, on its day', on('2026-10-09'), ['ahead:ahead']);
  check('history: waiting, on the day it came round', on('2026-10-07').filter(x => x.startsWith('waiting')), ['waiting:waiting']);
  check('history: a skip is history too', on('2026-10-06').filter(x => x.startsWith('skipped')), ['skipped:skipped']);
  check('history: a run on one day', on('2026-10-05').filter(x => x.startsWith('same')), ['same:ended']);
  check('history: a two-day run is on all three days it touches', [on('2026-10-03'), on('2026-10-04').filter(x => x.startsWith('three')), on('2026-10-05').filter(x => x.startsWith('three'))],
    [['three:ended>'], ['three:ended<>'], ['three:ended<']]);
  check('history: a run still going reaches today', [on('2026-10-06').filter(x => x.startsWith('going')), on('2026-10-07').filter(x => x.startsWith('going')), on('2026-10-08')],
    [['going:running>'], ['going:running<>'], []]);
  check('history: ended at midnight is the day before\'s', [on('2026-10-04').filter(x => x.startsWith('mid')), on('2026-10-05').filter(x => x.startsWith('mid'))], [['mid:ended'], []]);
  check('history: tombstoned announcements are not history', on('2026-10-07').some(x => x.startsWith('gone')), false);
  check('history: the day in the order it happened', on('2026-10-07'), ['going:running<>', 'waiting:waiting']);
  // an announcement still waiting from an earlier day is today's business too
  const old = mk('old', L(2026, 10, 2, 9));
  const carried = runsOnDay([old], '2026-10-07', now);
  check('history: waiting since an earlier day — carried onto today', [carried.length, carried[0] && carried[0].carried, carried[0] && carried[0].kind], [1, true, 'waiting']);
  check('history: …and still on its own day, not carried', runsOnDay([old], '2026-10-02', now).map(e => e.carried), [false]);
  check('history: …but not onto other days', runsOnDay([old], '2026-10-05', now).length, 0);
  const idx = runsIndex(all, '2026-10-01', '2026-10-10', now);
  check('history: the index agrees with day-by-day', ['2026-10-03', '2026-10-04', '2026-10-06', '2026-10-07', '2026-10-09'].map(k => (idx.get(k) || []).length),
    ['2026-10-03', '2026-10-04', '2026-10-06', '2026-10-07', '2026-10-09'].map(k => runsOnDay(all, k, now).length));
  check('history: counts per day', runCounts(all, ['2026-10-03', '2026-10-07', '2026-10-10'], now), { '2026-10-03': 1, '2026-10-07': 2, '2026-10-10': 0 });
  const past = runsOnDay([startRun(mk('p', L(2026, 10, 7, 9)), L(2026, 10, 7, 9), TWO_H_R)], '2026-10-07', now)[0];
  check('history: past its plan, not written down — it reads ended at the plan', [past.kind, past.to], ['ended', Date.parse(L(2026, 10, 7, 11))]);
  check('history: a phrase for every way a run ends', Object.keys(END_WORDS).sort(), ['auto', 'edited', 'extended-manual', 'manual', 'skipped', 'superseded']);

  // three years of three daily missions: the month's index stays cheap
  const big = [];
  for (let d = 0; d < 3 * 365; d++) for (const ev of ['a', 'b', 'c']) {
    const ann = new Date(2023, 9, 1 + d, 9).toISOString();
    big.push(endRun(startRun(newRun('tev_' + ev, ann, {}, ann), ann, TWO_H_R), new Date(Date.parse(ann) + 3600000).toISOString(), 'manual', new Date(Date.parse(ann) + 3600000).toISOString()));
  }
  const t0 = Date.now();
  for (let i = 0; i < 20; i++) runsIndex(big, '2026-09-28', '2026-11-08', now);
  const per = (Date.now() - t0) / 20;
  ok(`history: a month over ${big.length} runs indexes in ${per.toFixed(1)} ms`, per < 25);
}

// --- determinism: nothing reads the wall clock ----------------------------------
//
// Replace Date's no-argument forms with a far-off instant and ask the same
// questions: every answer must be the same, because every function takes `now`.
{
  const RealDate = globalThis.Date;
  const ask = () => {
    const ev = { ...newEvent({ id: 'tev_det', title: 'D', schedule: rec('month', 2, 'end', '07:15', '2026-03-17'), defaultDuration: TWO_H_DET }, L(2026, 3, 1)), id: 'tev_det' };
    const r = newRun(ev.id, L(2026, 10, 5, 9), { title: 'D' }, L(2026, 10, 5, 9));
    const s = startRun(r, L(2026, 10, 5, 9, 5), ev.defaultDuration, 'd');
    const e = extendRun(s, L(2026, 10, 5, 10), 'd');
    const done = endRun(e, L(2026, 10, 5, 13), 'extended-manual', L(2026, 10, 6), 'd');
    return stable({
      next: nextOccurrence(ev.schedule, L(2026, 10, 5)), first: firstDayOf(ev.schedule, L(2026, 10, 5)),
      expected: expectedNextAt(ev, [done]), status: [statusOf(s, L(2026, 10, 5, 10)), statusOf(done, L(2026, 10, 7))],
      merged: mergeRun(done, settleRun(s, L(2026, 10, 9), 'x')), due: dueAnnouncements([r], L(2026, 10, 5, 10)).length,
      fieldAt: ev.fieldAt, schedule: ev.schedule
    });
  };
  var TWO_H_DET = { value: 2, unit: 'hours' };
  const real = ask();
  for (const fake of ['2031-03-29T01:30:00Z', '2019-01-01T00:00:00Z']) {
    const pinned = RealDate.parse(fake);
    globalThis.Date = class extends RealDate {
      constructor(...a) { if (a.length) super(...a); else super(pinned); }
      static now() { return pinned; }
    };
    let got;
    try { got = ask(); } finally { globalThis.Date = RealDate; }
    check(`determinism: the same answers with the clock at ${fake}`, got, real);
  }
}

var TWO_H_U = { value: 2, unit: 'hours' };
// --- runs: fields this version doesn't know --------------------------------------
//
// They survive, in any order and any grouping, and merging again changes
// nothing — each is settled per field on when it was written.
{
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const base = newRun('tev_u', L(2026, 10, 5, 9), { title: 'U' }, L(2026, 10, 5, 9));
  let bad = 0;
  for (let i = 0; i < 2000; i++) {
    const mk = (dev, off) => {
      let r = rnd() < 0.5 ? startRun(base, new Date(Date.parse(L(2026, 10, 5, 9)) + off * 60000).toISOString(), TWO_H_U, dev) : { ...base, updatedAt: new Date(Date.parse(base.updatedAt) + off).toISOString(), updatedBy: dev };
      if (rnd() < 0.6) r = { ...r, note: 'n' + Math.floor(rnd() * 5) };
      if (rnd() < 0.3) r = { ...r, facts: { ...r.facts, futureFact: Math.floor(rnd() * 4) } };
      return r;
    };
    const a = mk('dev_a', Math.floor(rnd() * 50));
    const b = mk('dev_b', Math.floor(rnd() * 50) + 1);
    const c = mk('dev_c', Math.floor(rnd() * 50) + 2);
    const groupings = [mergeRun(mergeRun(a, b), c), mergeRun(a, mergeRun(b, c)), mergeRun(mergeRun(c, a), b)].map(stable);
    if (new Set(groupings).size !== 1) { if (bad++ < 3) console.error('FAIL  unknown fields: grouping changed the result', stable({ a, b, c })); continue; }
    const ab = mergeRun(a, b);
    if (stable(ab) !== stable(mergeRun(b, a))) { if (bad++ < 3) console.error('FAIL  unknown fields: order changed the result', stable({ a, b })); continue; }
    if (stable(mergeRun(ab, a)) !== stable(ab) || stable(mergeRun(ab, b)) !== stable(ab)) { if (bad++ < 3) console.error('FAIL  unknown fields: merging again changed it'); }
    if (('note' in a || 'note' in b) && !('note' in ab)) { if (bad++ < 3) console.error('FAIL  unknown field lost'); }
    if ((a.facts && 'futureFact' in a.facts || b.facts && 'futureFact' in b.facts) && !('futureFact' in ab.facts)) { if (bad++ < 3) console.error('FAIL  unknown fact lost'); }
  }
  if (bad) failures += bad; else passes++;
}

// --- editing a finished run (manual correction: editRun / editProblem) ------
// A forgotten or mistimed stop is a wrong record; editRun writes a last-write-
// wins `override` fact that replaces the span and survives sync.
{
  const DUR = { value: 16, unit: 'hours' };
  const started = new Date('2026-03-02T18:00:00.000Z');
  let run = newRun('tev_fast', '2026-03-02T18:00:00.000Z', { title: 'Fast' }, started);
  run = startRun(run, started, DUR);                            // plan ends +16h
  run = settleRun(run, new Date('2026-03-04T00:00:00.000Z'));   // past plan → auto-ended
  check('auto-ended at its plan', [run.endedAt, run.endReason], ['2026-03-03T10:00:00.000Z', 'auto']);

  const NOW = new Date('2026-03-04T09:00:00.000Z');
  // the user actually stopped at 08:30 the day before; correct it
  const edited = editRun(run, { startedAt: '2026-03-02T18:00:00.000Z', endedAt: '2026-03-03T08:30:00.000Z' }, NOW, 'dev_a');
  check('edit moves the end, keeps the start', [edited.startedAt, edited.endedAt, edited.endReason],
    ['2026-03-02T18:00:00.000Z', '2026-03-03T08:30:00.000Z', 'edited']);
  check('edited run still reads as ended', statusOf(edited, NOW), 'ended');
  check('the edit is one override fact', Object.keys(edited.facts.override).sort(), ['at', 'by', 'endReason', 'endedAt', 'startedAt']);

  // refusals — the UI disables Save on these; the store throws the code
  check('end before start refused', editProblem(run, { startedAt: '2026-03-02T18:00:00.000Z', endedAt: '2026-03-02T17:00:00.000Z' }, NOW), 'before-start');
  check('end in the future refused', editProblem(run, { startedAt: '2026-03-02T18:00:00.000Z', endedAt: '2026-03-05T00:00:00.000Z' }, NOW), 'in-future');
  check('a never-started announcement cannot be edited',
    editProblem(newRun('tev_x', '2026-03-02T18:00:00.000Z', {}, started), { startedAt: '2026-03-02T18:00:00.000Z', endedAt: '2026-03-02T19:00:00.000Z' }, NOW), 'not-editable');
  throws('editRun throws the code when refused', () => editRun(run, { startedAt: '2026-03-02T18:00:00.000Z', endedAt: '2026-03-02T00:00:00.000Z' }, NOW), 'before-start');

  // merge: the override is last-write-wins and beats an un-edited copy from the
  // other device, in either order
  check('override beats the un-edited copy', [mergeRun(edited, run).endedAt, mergeRun(run, edited).endedAt],
    ['2026-03-03T08:30:00.000Z', '2026-03-03T08:30:00.000Z']);
  check('that merge is order-independent', stable(mergeRun(edited, run)), stable(mergeRun(run, edited)));

  // a LATER edit supersedes an earlier one, both orders
  const edited2 = editRun(edited, { startedAt: '2026-03-02T18:00:00.000Z', endedAt: '2026-03-03T09:15:00.000Z' }, new Date('2026-03-04T10:00:00.000Z'), 'dev_b');
  check('later edit wins the merge', [mergeRun(edited, edited2).endedAt, mergeRun(edited2, edited).endedAt],
    ['2026-03-03T09:15:00.000Z', '2026-03-03T09:15:00.000Z']);
  check('the phase facts survive beneath the override', [edited.facts.start.at, edited.facts.autoEnd],
    ['2026-03-02T18:00:00.000Z', '2026-03-03T10:00:00.000Z']);
}

console.log(failures ? `\n${failures} FAILED, ${passes} passed` : `\nall ${passes} passed (TZ=${Intl.DateTimeFormat().resolvedOptions().timeZone})`);
process.exit(failures ? 1 : 0);
