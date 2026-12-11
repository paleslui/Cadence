#!/usr/bin/env node
// Unit test for the calendar's own entries (src/modules/calendar/entries.js):
// creating and editing every field (past days included), the checks, the
// per-unit merge under fuzzing, a day's order, reminders, and the editor's
// draft.
//
// Run:  node scripts/test-calendar-entries.mjs
// The model is dependency-free ESM, so plain node is enough. Times are local
// wall time, so run it in more than one zone (one check is Zurich-only: the
// spring-forward night):
//   for tz in Europe/Zurich America/New_York Pacific/Auckland UTC America/Nuuk; do
//     TZ=$tz node scripts/test-calendar-entries.mjs || break; done
import {
  ENTRY_FIELDS, REMINDERS, REMINDER_MAX, UNITS, addDaysKey, compareEntries, dayKeyOf, draftOfEntry,
  editEntry, endAt, entriesByDay, entriesForDay, entriesInRange, entryDraftChanges, entryDraftProblem,
  entryPatchOf, entryProblem, isLive, isPastDay, isTimed, liveEntries, mergeEntries, mergeEntry, newEntry,
  parseKey, reminderAt, reminderLabel, startAt, timeLabel, tombstone
} from '../src/modules/calendar/entries.js';
import { purgeTombstones } from '../src/services/merge.js';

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
// Canonical JSON — what "the same record" means for a merge.
const stable = x => Array.isArray(x)
  ? '[' + x.map(stable).join(',') + ']'
  : x && typeof x === 'object'
    ? '{' + Object.keys(x).sort().map(k => JSON.stringify(k) + ':' + stable(x[k])).join(',') + '}'
    : JSON.stringify(x === undefined ? null : x);
const byId = list => [...list].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
// mulberry32: a seeded PRNG whose arithmetic stays inside 32 bits (a plain LCG
// in doubles loses precision past 2^53 and falls into a short cycle)
const rng = seed => () => {
  seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const T0 = '2026-11-20T08:00:00.000Z';
const at = min => new Date(Date.parse(T0) + min * 60000).toISOString();

// --- the checks -----------------------------------------------------------------------
{
  const good = { kind: 'event', title: 'Dentist', date: '2026-12-03', time: '14:00', endTime: '15:00', allDay: false, location: '', note: '', reminderMinutes: 15 };
  check('problem: a good event', entryProblem(good), null);
  check('problem: a good note', entryProblem({ ...good, kind: 'note', time: null, endTime: null, reminderMinutes: null }), null);
  check('problem: kind', entryProblem({ ...good, kind: 'task' }), 'kind');
  check('problem: title', entryProblem({ ...good, title: '   ' }), 'title');
  check('problem: no date', entryProblem({ ...good, date: null }), 'date');
  check('problem: a day that does not exist', entryProblem({ ...good, date: '2026-02-31' }), 'date');
  check('problem: 29 Feb in a leap year exists', entryProblem({ ...good, date: '2028-02-29' }), null);
  check('problem: start malformed', entryProblem({ ...good, time: '25:00' }), 'time');
  check('problem: start unpadded is not stored form', entryProblem({ ...good, time: '9:00' }), 'time');
  check('problem: end malformed', entryProblem({ ...good, endTime: '15:60' }), 'end-time');
  check('problem: end before start', entryProblem({ ...good, endTime: '13:59' }), 'end-before-start');
  check('problem: end equal to start is a moment', entryProblem({ ...good, endTime: '14:00' }), null);
  check('problem: end without a start', entryProblem({ ...good, time: null }), 'end-without-time');
  check('problem: a note with a clock', entryProblem({ ...good, kind: 'note' }), 'note-time');
  check('problem: a note all day', entryProblem({ ...good, kind: 'note', time: null, endTime: null, allDay: true }), 'note-time');
  check('problem: all day at a time', entryProblem({ ...good, allDay: true }), 'all-day-time');
  check('problem: reminder negative', entryProblem({ ...good, reminderMinutes: -5 }), 'reminder');
  check('problem: reminder fractional', entryProblem({ ...good, reminderMinutes: 1.5 }), 'reminder');
  check('problem: reminder past four weeks', entryProblem({ ...good, reminderMinutes: REMINDER_MAX + 1 }), 'reminder');
  check('problem: reminder of four weeks', entryProblem({ ...good, reminderMinutes: REMINDER_MAX }), null);
  check('problem: reminder 0 is "at the start"', entryProblem({ ...good, reminderMinutes: 0 }), null);
  check('problem: location must be text', entryProblem({ ...good, location: 3 }), 'text');
}

// --- creating ------------------------------------------------------------------------------
{
  const e = newEntry({
    id: 'cal_a', title: '  Dentist  ', date: '2026-12-03', time: '9:05', endTime: '10:00',
    location: ' Bahnhofstrasse 3 ', note: 'Bring the card', reminderMinutes: '15'
  }, T0, 'dev_phone');
  check('new: every field, in stored form', [e.id, e.kind, e.title, e.date, e.time, e.endTime, e.allDay, e.location, e.note, e.reminderMinutes],
    ['cal_a', 'event', 'Dentist', '2026-12-03', '09:05', '10:00', false, 'Bahnhofstrasse 3', 'Bring the card', 15]);
  check('new: stamped', [e.createdAt, e.updatedAt, e.updatedBy, e.deleted, e.deletedAt], [T0, T0, 'dev_phone', false, null]);
  check('new: every unit stamped with its creation', e.fieldAt, Object.fromEntries(Object.keys(UNITS).sort().map(u => [u, T0])));
  check('new: keys come back sorted (canonical)', Object.keys(e), [...Object.keys(e)].sort());
  ok('new: a random id when none is given', /^cal_[a-z0-9]+$/.test(newEntry({ title: 'x', date: '2026-12-03' }, T0).id));
  check('new: deterministic given id and now', stable(newEntry({ id: 'cal_d', title: 'x', date: '2026-12-03' }, T0)),
    stable(newEntry({ id: 'cal_d', title: 'x', date: '2026-12-03' }, new Date(T0))));

  const note = newEntry({ id: 'cal_n', kind: 'note', title: 'Bins out', date: '2026-12-03' }, T0);
  check('new: a note has no clock', [note.kind, note.time, note.endTime, note.allDay, note.reminderMinutes], ['note', null, null, false, null]);
  const allDay = newEntry({ id: 'cal_ad', title: 'Mum’s birthday', date: '2026-12-03', allDay: true }, T0);
  check('new: all day', [allDay.allDay, allDay.time, allDay.endTime], [true, null, null]);
  const untimed = newEntry({ id: 'cal_u', title: 'Somewhen', date: '2026-12-03' }, T0);
  check('new: an event without a time is allowed (on the day, no time given)', [untimed.time, untimed.allDay, isTimed(untimed)], [null, false, false]);
  const past = newEntry({ id: 'cal_p', title: 'Long ago', date: '2019-03-04', time: '08:00' }, T0);
  check('new: on a day long past', past.date, '2019-03-04');

  throws('new: refused without a title', () => newEntry({ date: '2026-12-03' }, T0), 'title');
  throws('new: refused without a day', () => newEntry({ title: 'x' }, T0), 'date');
  throws('new: refused on a day that does not exist', () => newEntry({ title: 'x', date: '2026-02-30' }, T0), 'date');
  throws('new: refused ending before it starts', () => newEntry({ title: 'x', date: '2026-12-03', time: '10:00', endTime: '09:00' }, T0), 'end-before-start');
  throws('new: refused with an end and no start', () => newEntry({ title: 'x', date: '2026-12-03', endTime: '09:00' }, T0), 'end-without-time');
  throws('new: a note given a time, contradicting itself', () => newEntry({ kind: 'note', title: 'x', date: '2026-12-03', time: '09:00' }, T0), 'note-time');
  throws('new: all day given a time, contradicting itself', () => newEntry({ title: 'x', date: '2026-12-03', allDay: true, time: '09:00' }, T0), 'all-day-time');
  throws('new: a negative reminder', () => newEntry({ title: 'x', date: '2026-12-03', time: '09:00', reminderMinutes: -1 }, T0), 'reminder');
  throws('new: a bad clock', () => newEntry({ title: 'x', date: '2026-12-03' }, 'not a time'), 'bad-now');
  throws('new: an unknown kind', () => newEntry({ kind: 'appointment-schedule', title: 'x', date: '2026-12-03' }, T0), 'kind');
}

// --- editing -------------------------------------------------------------------------------
{
  const e = newEntry({ id: 'cal_e', title: 'Dentist', date: '2026-12-03', time: '14:00', endTime: '15:00', reminderMinutes: 15 }, T0, 'phone');
  const edits = [
    ['title', { title: 'Dentist (check-up)' }, x => x.title, 'Dentist (check-up)', 'title'],
    ['date', { date: '2026-12-10' }, x => [x.date, x.time, x.endTime], ['2026-12-10', '14:00', '15:00'], 'date'],
    ['time', { time: '13:30' }, x => [x.time, x.endTime], ['13:30', '15:00'], 'when'],
    ['endTime', { endTime: '16:45' }, x => x.endTime, '16:45', 'when'],
    ['allDay', { allDay: true }, x => [x.allDay, x.time, x.endTime, x.reminderMinutes], [true, null, null, null], 'when'],
    ['kind', { kind: 'note' }, x => [x.kind, x.time, x.endTime, x.allDay, x.reminderMinutes], ['note', null, null, false, null], 'when'],
    ['location', { location: 'Zahnarzt Meier' }, x => x.location, 'Zahnarzt Meier', 'location'],
    ['note', { note: 'Ask about the crown' }, x => x.note, 'Ask about the crown', 'note'],
    ['reminderMinutes', { reminderMinutes: 60 }, x => x.reminderMinutes, 60, 'reminder'],
    ['fullscreen', { fullscreen: true }, x => x.fullscreen, true, 'reminder'],
    ['endRemind', { endRemind: true }, x => x.endRemind, true, 'endReminder'],
    ['image', { image: 'bg.jpg' }, x => x.image, 'bg.jpg', 'image'],
    ['area', { area: 'business' }, x => x.area, 'business', 'area'],
    ['sub', { area: 'business', sub: 'p4rk' }, x => x.sub, 'p4rk', 'area']
  ];
  for (const [field, patch, read, want, unit] of edits) {
    const x = editEntry(e, patch, at(10), 'laptop');
    check(`edit: ${field}`, read(x), want);
    check(`edit: ${field} stamps its unit (${unit})`, x.fieldAt[unit], at(10));
    check(`edit: ${field} leaves the other units' stamps`, Object.entries(x.fieldAt).filter(([u]) => u !== unit && !(unit === 'when' && u === 'reminder')).every(([, s]) => s === T0), true);
    check(`edit: ${field} stamps the row`, [x.updatedAt, x.updatedBy], [at(10), 'laptop']);
  }
  ok('edit: every field of the record can be edited', ENTRY_FIELDS.every(f => edits.some(([name]) => name === f)));

  // a past day — and moving to one, and editing everything there
  const past = newEntry({ id: 'cal_old', title: 'Workshop', date: '2025-01-15', time: '10:00' }, T0);
  const moved = editEntry(past, { title: 'Workshop (moved)', date: '2024-12-02', time: '11:00', endTime: '12:30', location: 'Room 4', note: 'it was cancelled after all', reminderMinutes: 5 }, at(5));
  check('edit: on a past day, every field', [moved.title, moved.date, moved.time, moved.endTime, moved.location, moved.note, moved.reminderMinutes],
    ['Workshop (moved)', '2024-12-02', '11:00', '12:30', 'Room 4', 'it was cancelled after all', 5]);
  ok('edit: …the day being past is no reason to refuse', isPastDay(moved.date, at(5)));
  const backToEvent = editEntry(editEntry(past, { kind: 'note' }, at(1)), { kind: 'event', time: '09:00' }, at(2));
  check('edit: a note made an event again, at a time', [backToEvent.kind, backToEvent.time, isTimed(backToEvent)], ['event', '09:00', true]);
  const untimedEvent = editEntry(editEntry(past, { kind: 'note' }, at(1)), { kind: 'event' }, at(2));
  check('edit: …or with no time given', [untimedEvent.time, untimedEvent.allDay], [null, false]);
  const noStart = editEntry(editEntry(past, { endTime: '11:00' }, at(1)), { time: null }, at(2));
  check('edit: losing the start loses the end', [noStart.time, noStart.endTime], [null, null]);
  const stillRemind = editEntry(e, { date: '2026-12-11' }, at(1));
  check('edit: moving the day keeps the reminder', stillRemind.reminderMinutes, 15);

  check('edit: nothing changed returns the very same entry', editEntry(e, { title: 'Dentist', time: '14:00' }, at(10)) === e, true);
  check('edit: an empty patch returns it too', editEntry(e, {}, at(10)) === e, true);
  check('edit: identity and stamps can\'t be patched', [editEntry(e, { id: 'other', createdAt: at(99), title: 'x' }, at(10)).id, editEntry(e, { id: 'other', createdAt: at(99), title: 'x' }, at(10)).createdAt], ['cal_e', T0]);
  throws('edit: refused ending before it starts', () => editEntry(e, { endTime: '13:00' }, at(10)), 'end-before-start');
  throws('edit: refused moving the start past the end', () => editEntry(e, { time: '15:30' }, at(10)), 'end-before-start');
  throws('edit: refused to a day that does not exist', () => editEntry(e, { date: '2026-13-01' }, at(10)), 'date');
  throws('edit: refused an empty title', () => editEntry(e, { title: '  ' }, at(10)), 'title');
  throws('edit: refused a reminder below zero', () => editEntry(e, { reminderMinutes: -10 }, at(10)), 'reminder');
  throws('edit: a note given a time without becoming an event', () => editEntry(editEntry(e, { kind: 'note' }, at(1)), { time: '10:00' }, at(2)), 'note-time');
  throws('edit: a deleted entry', () => editEntry(tombstone(e, at(1)), { title: 'x' }, at(2)), 'no-entry');
  throws('edit: a missing entry', () => editEntry(null, { title: 'x' }, at(2)), 'no-entry');

  // a clock behind the one that wrote the field: the edit still wins over what
  // this device had seen
  const ahead = editEntry(e, { title: 'From the fast clock' }, at(60), 'fast');
  const slow = editEntry(ahead, { title: 'From the slow clock' }, at(30), 'slow');
  ok('edit: on a slow clock, stamped just past what it edited', slow.fieldAt.title > ahead.fieldAt.title);
  check('edit: …so it survives merging with what it was edited from', mergeEntry(ahead, slow).title, 'From the slow clock');
  ok('edit: …and the row is newer too', slow.updatedAt > ahead.updatedAt);
}

// --- deleting --------------------------------------------------------------------------------
{
  const e = newEntry({ id: 'cal_t', title: 'Gone soon', date: '2026-12-03' }, T0);
  const dead = tombstone(e, at(3), 'phone');
  check('tombstone: marked, stamped', [dead.deleted, dead.deletedAt, dead.updatedAt, dead.updatedBy], [true, at(3), at(3), 'phone']);
  check('tombstone: again changes nothing', tombstone(dead, at(9)) === dead, true);
  check('live: a tombstone is not live', [isLive(e), isLive(dead), isLive(null)], [true, false, false]);
  check('live: liveEntries drops it', liveEntries([e, dead, null]).map(x => x.id), ['cal_t']);
  const pastDead = tombstone(newEntry({ id: 'cal_tp', title: 'Last year', date: '2025-06-01' }, T0), at(1));
  check('tombstone: a past entry can be deleted too', pastDead.deleted, true);
}

// --- merging: the cases that matter ------------------------------------------------------------
{
  const base = newEntry({ id: 'cal_m', title: 'Dinner', date: '2026-12-05', time: '19:00', endTime: '21:00', reminderMinutes: 30 }, T0, 'phone');
  const phone = editEntry(base, { title: 'Dinner at Anna’s' }, at(10), 'phone');
  const laptop = editEntry(base, { date: '2026-12-06', location: 'Kreis 4' }, at(20), 'laptop');
  const m1 = mergeEntry(phone, laptop);
  const m2 = mergeEntry(laptop, phone);
  check('merge: both directions give the same record', stable(m1), stable(m2));
  check('merge: edits to different fields both survive', [m1.title, m1.date, m1.location, m1.time], ['Dinner at Anna’s', '2026-12-06', 'Kreis 4', '19:00']);
  check('merge: …with the stamps of the edits that won', [m1.fieldAt.title, m1.fieldAt.date, m1.fieldAt.location, m1.fieldAt.when], [at(10), at(20), at(20), T0]);
  check('merge: idempotent', stable(mergeEntry(m1, m1)), stable(m1));
  check('merge: merging an input again changes nothing', [stable(mergeEntry(m1, phone)), stable(mergeEntry(laptop, m1))], [stable(m1), stable(m1)]);
  check('merge: the row is the newer one', [m1.updatedAt, m1.updatedBy, m1.createdAt], [at(20), 'laptop', T0]);

  const older = editEntry(base, { title: 'Dinner (old idea)' }, at(5), 'laptop');
  const newer = editEntry(base, { title: 'Dinner (final)' }, at(15), 'phone');
  check('merge: a later edit of the same field wins', [mergeEntry(older, newer).title, mergeEntry(newer, older).title], ['Dinner (final)', 'Dinner (final)']);
  check('merge: an edited entry wins against the unedited one', [mergeEntry(base, newer).title, mergeEntry(newer, base).title], ['Dinner (final)', 'Dinner (final)']);

  // an exact tie of stamps: settled by the unit's canonical value, the same
  // answer on both devices
  const tieA = editEntry(base, { title: 'Alpha' }, at(9), 'phone');
  const tieB = editEntry(base, { title: 'Beta' }, at(9), 'laptop');
  check('merge: a tie of stamps is settled the same way in both directions', [mergeEntry(tieA, tieB).title, mergeEntry(tieB, tieA).title], ['Beta', 'Beta']);

  // start and end are one unit: never one device's start with the other's end
  const early = editEntry(base, { time: '17:00', endTime: '18:00' }, at(10), 'phone');
  const late = editEntry(base, { time: '22:00', endTime: '23:00' }, at(11), 'laptop');
  const both = mergeEntry(early, late);
  check('merge: start and end travel together', [both.time, both.endTime], ['22:00', '23:00']);
  check('merge: …and the result is a valid entry', entryProblem(both), null);
  const endOnly = editEntry(base, { endTime: '19:30' }, at(12), 'phone');
  const startOnly = editEntry(base, { time: '20:00' }, at(11), 'laptop');   // valid with 21:00 end
  const mixed = mergeEntry(endOnly, startOnly);
  check('merge: an end and a start edited apart don\'t make an event that ends before it starts', [mixed.time, mixed.endTime, entryProblem(mixed)], ['19:00', '19:30', null]);
  const toNote = editEntry(base, { kind: 'note' }, at(12), 'phone');
  const retimed = editEntry(base, { time: '18:00' }, at(11), 'laptop');
  const nm = mergeEntry(retimed, toNote);
  check('merge: a note stays a note, without the clock edited elsewhere', [nm.kind, nm.time, nm.endTime, entryProblem(nm)], ['note', null, null, null]);
  const remindLater = editEntry(base, { reminderMinutes: 5 }, at(13), 'laptop');
  const dormant = mergeEntry(toNote, remindLater);
  check('merge: a reminder set elsewhere on what became a note is dormant, not a broken record', [dormant.kind, dormant.reminderMinutes, entryProblem(dormant), reminderAt(dormant)], ['note', 5, null, null]);
  check('merge: …and the next edit of when clears it', editEntry(dormant, { kind: 'event', allDay: true }, at(20)).reminderMinutes, null);
  check('merge: …while a rename leaves it be', editEntry(dormant, { title: 'Dinner?' }, at(20)).reminderMinutes, 5);

  // tombstones: final, in either order, against any edit
  const dead = tombstone(base, at(10), 'phone');
  const editedAfter = editEntry(base, { title: 'Still on!' }, at(30), 'laptop');
  for (const [name, m] of [['dead ← edit', mergeEntry(dead, editedAfter)], ['edit ← dead', mergeEntry(editedAfter, dead)]]) {
    check(`merge: a delete is final (${name})`, [m.deleted, m.deletedAt], [true, at(10)]);
  }
  check('merge: …through any number of later merges', mergeEntry(mergeEntry(mergeEntry(editedAfter, dead), editedAfter), editEntry(editedAfter, { note: 'x' }, at(40))).deleted, true);
  check('merge: two deletes keep the later stamp', mergeEntry(tombstone(base, at(3)), tombstone(base, at(7))).deletedAt, at(7));

  // unknown fields and missing ones
  const fromNewer = { ...editEntry(base, { title: 'Dinner' }, at(1)), colour: 'green', fieldAt: { ...base.fieldAt, colour: at(25) } };
  const plain = editEntry(base, { location: 'Kreis 5' }, at(26));
  const um = mergeEntry(plain, fromNewer);
  check('merge: a field from a newer version is kept', [um.colour, um.location, um.fieldAt.colour], ['green', 'Kreis 5', at(25)]);
  check('merge: …in either direction', stable(mergeEntry(fromNewer, plain)), stable(um));
  const { note: _drop, ...lacking } = editEntry(base, { title: 'From an old build' }, at(50));
  const noted = editEntry(base, { note: 'Bring wine' }, at(2));
  check('merge: a side that lacks a field makes no claim to it', mergeEntry(lacking, noted).note, 'Bring wine');

  // collections
  const other = newEntry({ id: 'cal_o', kind: 'note', title: 'Anna away', date: '2026-12-07' }, T0);
  const listA = [phone, other];
  const listB = [laptop];
  const ab = mergeEntries(listA, listB);
  const ba = mergeEntries(listB, listA);
  check('mergeEntries: both directions, the same set', stable(byId(ab)), stable(byId(ba)));
  check('mergeEntries: one record per id', ab.length, 2);
  check('mergeEntries: a duplicate inside one list is folded, not dropped', stable(mergeEntries([phone, laptop], [])[0]), stable(m1));
  // a delete stamps past what it deletes (tombstone bumps beyond updatedAt),
  // so an ancient tombstone needs an ancient entry
  const ancient = tombstone(newEntry({ id: 'cal_ancient', title: 'Old', date: '2019-12-01' }, '2019-11-01T00:00:00.000Z'), '2020-01-01T00:00:00.000Z');
  check('tombstone: dated when it was made', ancient.deletedAt, '2020-01-01T00:00:00.000Z');
  check('purgeTombstones: an ancient tombstone goes once both have seen it', purgeTombstones(mergeEntries([ancient], [phone])).map(x => x.id), ['cal_m']);
  const fresh = tombstone(other, new Date().toISOString());
  check('purgeTombstones: a fresh one stays, or the delete would come back', purgeTombstones(mergeEntries([fresh], [other])).map(x => [x.id, x.deleted]), [['cal_o', true]]);
}

// --- merging: fuzzed ---------------------------------------------------------------------------
//
// Three devices start from the same entry, each makes a run of random edits
// (some refused, as a real editor's would be), now and then two of them sync,
// one may delete it. Then: every order and grouping of the final merge gives
// byte-identical JSON; merging again changes nothing; the result is a valid
// entry; each unit holds the value of whichever device stamped it last; a
// delete anywhere is a delete everywhere.
{
  const rnd = rng(20261127);
  const one = xs => xs[Math.floor(rnd() * xs.length)];
  const PATCHES = [
    () => ({ title: one(['Dinner', 'Lunch', 'Call Anna', 'Dentist', 'Ünïcödé ✓']) }),
    () => ({ date: one(['2026-12-01', '2026-12-05', '2025-03-30', '2027-01-01']) }),
    () => ({ kind: 'note' }),
    () => ({ kind: 'event', allDay: true }),
    () => ({ kind: 'event', allDay: false, time: one(['08:00', '12:30', '19:00']), endTime: one([null, '20:00', '23:59']) }),
    () => ({ time: one(['07:15', '13:00', '21:00']) }),
    () => ({ endTime: one([null, '13:30', '22:00']) }),
    () => ({ location: one(['', 'Kreis 4', 'Online']) }),
    () => ({ note: one(['', 'bring wine', 'line one\nline two']) }),
    () => ({ reminderMinutes: one([null, 0, 15, 60, 1440]) })
  ];
  let bad = 0;
  const report = (what, x) => { if (bad++ < 5) console.error(`FAIL  fuzz: ${what}\n      ${JSON.stringify(x).slice(0, 600)}`); };
  const ROUNDS = 3000;
  for (let round = 0; round < ROUNDS; round++) {
    const base = newEntry({ id: 'cal_f', title: 'Start', date: '2026-12-03', time: '10:00', endTime: '11:00', reminderMinutes: 15 }, T0, 'base');
    const dev = [base, base, base];
    const names = ['phone', 'laptop', 'tablet'];
    let clock = 0;
    for (let step = 0; step < 12; step++) {
      const i = Math.floor(rnd() * 3);
      clock += 1 + Math.floor(rnd() * 5);
      // a device whose clock is off by up to ten minutes either way
      const t = at(clock + Math.floor(rnd() * 21) - 10);
      const r = rnd();
      if (r < 0.04) { if (!dev[i].deleted) dev[i] = tombstone(dev[i], t, names[i]); continue; }
      if (r < 0.22) { const j = (i + 1 + Math.floor(rnd() * 2)) % 3; const m = mergeEntry(dev[i], dev[j]); dev[i] = m; dev[j] = m; continue; }
      if (dev[i].deleted) continue;
      try { dev[i] = editEntry(dev[i], one(PATCHES)(), t, names[i]); } catch { /* refused, as the editor would */ }
    }
    const [a, b, c] = dev;
    const outs = [
      mergeEntry(mergeEntry(a, b), c), mergeEntry(a, mergeEntry(b, c)), mergeEntry(mergeEntry(c, a), b),
      mergeEntry(b, mergeEntry(c, a)), mergeEntry(mergeEntry(b, a), c), mergeEntry(c, mergeEntry(b, a))
    ].map(stable);
    if (new Set(outs).size !== 1) { report('order or grouping changed the result', { a, b, c }); continue; }
    const m = JSON.parse(outs[0]);
    for (const x of dev) if (stable(mergeEntry(m, x)) !== outs[0] || stable(mergeEntry(x, m)) !== outs[0]) report('merging again changed it', { m, x });
    if (stable(mergeEntry(m, m)) !== outs[0]) report('not idempotent', m);
    if (m.deleted !== dev.some(x => x.deleted)) report('a delete was lost or invented', { m, dev });
    if (entryProblem(m)) report(`the merged record is invalid (${entryProblem(m)})`, m);
    // the oracle: each unit from the device that stamped it last — on an
    // exact tie, the canonically larger value (the unit as one object, keys
    // sorted: the merge's own tie rule, which any device can apply alone)
    const unitOf = (x, fields) => stable(Object.fromEntries(fields.map(f => [f, x[f]])));
    for (const [u, fields] of Object.entries(UNITS)) {
      const best = dev.map(x => ({ s: (x.fieldAt && x.fieldAt[u]) || x.updatedAt, v: unitOf(x, fields) }))
        .sort((p, q) => (p.s < q.s ? -1 : p.s > q.s ? 1 : p.v < q.v ? -1 : p.v > q.v ? 1 : 0)).pop();
      if (unitOf(m, fields) !== best.v) report(`unit ${u} lost the latest edit`, { m, dev });
    }
  }
  check(`fuzz: ${ROUNDS} rounds of three devices — commutative, associative, idempotent, valid, nothing lost`, bad, 0);
}

// --- two devices syncing as the app does -----------------------------------------------------
{
  // A collection-level run: both devices create, edit and delete entries
  // between syncs; every sync is a full merge both ways (mergeEntries, then
  // purgeTombstones, as COLLECTIONS will do). At the end both hold the same.
  const rnd = rng(7);
  let bad = 0;
  for (let round = 0; round < 300; round++) {
    let A = [];
    let B = [];
    let n = 0;
    for (let step = 0; step < 30; step++) {
      const t = at(step * 3 + Math.floor(rnd() * 3));
      const side = rnd() < 0.5 ? 'A' : 'B';
      const list = side === 'A' ? A : B;
      const live = liveEntries(list);
      const r = rnd();
      let next = list;
      if (r < 0.3 || !live.length) {
        next = [...list, newEntry({ id: `cal_${side}${n++}`, title: 'E' + n, date: addDaysKey('2026-12-01', Math.floor(rnd() * 10)), time: rnd() < 0.5 ? '10:00' : null }, t, side)];
      } else if (r < 0.8) {
        const e = live[Math.floor(rnd() * live.length)];
        let patch = rnd() < 0.5 ? { title: 'T' + step } : { date: addDaysKey(e.date, 1) };
        if (rnd() < 0.3) patch = { note: 'n' + step };
        next = list.map(x => (x.id === e.id ? editEntry(x, patch, t, side) : x));
      } else if (r < 0.9) {
        const e = live[Math.floor(rnd() * live.length)];
        next = list.map(x => (x.id === e.id ? tombstone(x, t, side) : x));
      } else {
        const m = purgeTombstones(mergeEntries(A, B));
        A = m; B = purgeTombstones(mergeEntries(B, m));
        continue;
      }
      if (side === 'A') A = next; else B = next;
    }
    const finalA = purgeTombstones(mergeEntries(A, B));
    const finalB = purgeTombstones(mergeEntries(B, A));
    if (stable(byId(finalA)) !== stable(byId(finalB))) { if (bad++ < 3) console.error('FAIL  two devices diverged', round); }
    const ids = new Set([...A, ...B].map(x => x.id));
    if (finalA.length !== ids.size) { if (bad++ < 3) console.error('FAIL  an entry went missing', round); }
  }
  check('sync: 300 runs of two devices creating, editing, deleting between syncs converge, losing nothing', bad, 0);
}

// --- a day's order, and ranges -------------------------------------------------------------------
{
  const mk = (id, p, min = 0) => newEntry({ id, date: '2026-12-03', title: id, ...p }, at(min));
  const list = [
    mk('t1600', { time: '16:00' }, 1),
    mk('note2', { kind: 'note' }, 5),
    mk('t0900span', { time: '09:00', endTime: '10:00' }, 2),
    mk('allday', { allDay: true }, 7),
    mk('t0900', { time: '09:00' }, 3),
    mk('note1', { kind: 'note' }, 4),
    mk('untimed', {}, 6),
    tombstone(mk('dead', { time: '08:00' }), at(9)),
    newEntry({ id: 'other-day', date: '2026-12-04', title: 'x', time: '07:00' }, T0)
  ];
  check('day: no clock first (all-day and untimed events, then notes), then by start; a moment before a span; the deleted and other days left out',
    entriesForDay(list, '2026-12-03').map(e => e.id),
    ['untimed', 'allday', 'note1', 'note2', 't0900', 't0900span', 't1600']);
  check('day: …the same however the list is ordered', entriesForDay([...list].reverse(), '2026-12-03').map(e => e.id),
    entriesForDay(list, '2026-12-03').map(e => e.id));
  check('day: an empty day', entriesForDay(list, '2026-12-05'), []);
  check('range: by day, then each day\'s order', entriesInRange(list, '2026-12-01', '2026-12-31').map(e => e.id),
    ['untimed', 'allday', 'note1', 'note2', 't0900', 't0900span', 't1600', 'other-day']);
  check('range: inclusive at both ends', entriesInRange(list, '2026-12-04', '2026-12-04').map(e => e.id), ['other-day']);
  check('range: outside it, nothing', entriesInRange(list, '2026-11-01', '2026-11-30'), []);
  const idx = entriesByDay(list, '2026-12-01', '2026-12-31');
  check('index: a Map of day → that day\'s entries', [...idx.keys()], ['2026-12-03', '2026-12-04']);
  check('index: …in the day\'s order', idx.get('2026-12-03').map(e => e.id), entriesForDay(list, '2026-12-03').map(e => e.id));
  check('compare: total and antisymmetric', list.every(a => list.every(b => Math.sign(compareEntries(a, b)) === -Math.sign(compareEntries(b, a)))), true);
}

// --- reminders, as instants ---------------------------------------------------------------------
{
  const e = newEntry({ id: 'cal_r', title: 'Train', date: '2026-12-03', time: '14:00', endTime: '15:30', reminderMinutes: 15 }, T0);
  const start = new Date(2026, 11, 3, 14, 0).getTime();
  check('when: the start, on this device\'s clock', startAt(e), start);
  check('when: the end', endAt(e), new Date(2026, 11, 3, 15, 30).getTime());
  check('reminder: fifteen minutes before', reminderAt(e), start - 15 * 60000);
  check('reminder: at the start', reminderAt(editEntry(e, { reminderMinutes: 0 }, at(1))), start);
  check('reminder: a day before', reminderAt(editEntry(e, { reminderMinutes: 1440 }, at(1))), start - 1440 * 60000);
  check('reminder: none set', reminderAt(editEntry(e, { reminderMinutes: null }, at(1))), null);
  check('reminder: an all-day event has none to give', reminderAt(editEntry(e, { allDay: true, reminderMinutes: 15 }, at(1))), null);
  check('reminder: a deleted entry has none', reminderAt(tombstone(e, at(1))), null);
  check('reminder: an untimed one has none', [startAt(newEntry({ title: 'x', date: '2026-12-03' }, T0)), reminderAt(newEntry({ title: 'x', date: '2026-12-03' }, T0))], [NaN, null]);
  if (process.env.TZ === 'Europe/Zurich') {
    // the spring-forward night: 03:30 CEST is 01:30 UTC; an hour before is
    // 00:30 UTC (01:30 CET) — real minutes, not wall-clock ones
    const spring = newEntry({ title: 'Early train', date: '2026-03-29', time: '03:30', reminderMinutes: 60 }, T0);
    check('reminder: across the spring-forward night, real minutes (Zurich)', new Date(reminderAt(spring)).toISOString(), '2026-03-29T00:30:00.000Z');
  }
}

// --- labels ---------------------------------------------------------------------------------------
{
  const e = newEntry({ title: 'x', date: '2026-12-03', time: '14:00', endTime: '15:30' }, T0);
  check('label: a span', timeLabel(e), '14:00–15:30');
  check('label: a moment', timeLabel(editEntry(e, { endTime: null }, at(1))), '14:00');
  check('label: an end equal to its start reads as the moment', timeLabel(editEntry(e, { endTime: '14:00' }, at(1))), '14:00');
  check('label: all day', timeLabel(editEntry(e, { allDay: true }, at(1))), 'All day');
  check('label: a note', timeLabel(editEntry(e, { kind: 'note' }, at(1))), '');
  check('reminder labels', REMINDERS.map(reminderLabel),
    ['No reminder', 'At the start', '5 min before', '10 min before', '15 min before', '30 min before', '1 h before', '2 h before', '1 day before', '3 days before', '7 days before', '14 days before']);
  check('reminder labels: odd ones', [reminderLabel(90), reminderLabel(2880), reminderLabel(-1)], ['1 h 30 min before', '2 days before', '']);
}

// --- the editor's draft -------------------------------------------------------------------------------
{
  const now = new Date(2026, 10, 27, 10, 20);   // local, a Friday morning
  const today = dayKeyOf(now);
  const fresh = draftOfEntry(null, { date: today, now });
  check('draft: new, on the tapped day, at the next full hour today', [fresh.kind, fresh.date, fresh.allDay, fresh.time, fresh.endTime, fresh.reminder], ['event', today, false, '11:00', '', '']);
  check('draft: new on another day starts at 09:00', draftOfEntry(null, { date: '2026-12-24', now }).time, '09:00');
  check('draft: late in the evening, 09:00 rather than midnight', draftOfEntry(null, { date: today, now: new Date(2026, 10, 27, 23, 10) }).time, '09:00');
  check('draft: a new note', draftOfEntry(null, { date: today, kind: 'note', now }).kind, 'note');
  check('draft: a fresh draft is ready to save once it has a title', [entryDraftProblem(fresh), entryDraftProblem({ ...fresh, title: 'Call' })], ['title', null]);

  const e = newEntry({ id: 'cal_dr', title: 'Dentist', date: '2026-12-03', time: '14:00', endTime: '15:00', location: 'Meier', note: 'card', reminderMinutes: 15 }, T0);
  const d = draftOfEntry(e);
  check('draft: of an entry, every field as the form holds it', d, { kind: 'event', title: 'Dentist', date: '2026-12-03', allDay: false, time: '14:00', endTime: '15:00', location: 'Meier', note: 'card', reminder: '15', fullscreen: false, endRemind: false, image: null, area: null, sub: null });
  check('draft: back to the same values', entryPatchOf(d), { kind: 'event', title: 'Dentist', date: '2026-12-03', allDay: false, time: '14:00', endTime: '15:00', location: 'Meier', note: 'card', reminderMinutes: 15, fullscreen: false, endRemind: false, image: null, area: null, sub: null });
  check('draft: untouched, nothing to send', entryDraftChanges(d, d), {});
  check('draft: a rename sends the title alone', entryDraftChanges(d, { ...d, title: 'Dentist!' }), { title: 'Dentist!' });
  check('draft: a new end sends its whole unit', entryDraftChanges(d, { ...d, endTime: '15:30' }), { kind: 'event', allDay: false, time: '14:00', endTime: '15:30' });
  check('draft: all day sends when, and clears the reminder it can no longer have', entryDraftChanges(d, { ...d, allDay: true }),
    { kind: 'event', allDay: true, time: null, endTime: null, reminderMinutes: null, fullscreen: false });
  check('draft: to a note — no clock, no place, no reminder', entryDraftChanges(d, { ...d, kind: 'note' }),
    { kind: 'note', allDay: false, time: null, endTime: null, location: '', reminderMinutes: null, fullscreen: false });
  check('draft: new — everything', Object.keys(entryDraftChanges(null, d)).sort(), [...ENTRY_FIELDS].sort());
  check('draft: problems', [
    entryDraftProblem({ ...d, title: ' ' }),
    entryDraftProblem({ ...d, date: '' }),
    entryDraftProblem({ ...d, time: '' }),
    entryDraftProblem({ ...d, time: '' , allDay: true }),
    entryDraftProblem({ ...d, endTime: '13:00' }),
    entryDraftProblem({ ...d, time: '9:5' }),
    entryDraftProblem({ ...d, kind: 'note', time: '' })
  ], ['title', 'date', 'time-needed', null, 'end-before-start', 'time', null]);
  // the whole path: draft → changes → edit, on a day that has passed
  const old = newEntry({ id: 'cal_past', title: 'Old meeting', date: '2025-05-05', time: '10:00' }, T0);
  const base = draftOfEntry(old);
  const saved = editEntry(old, entryDraftChanges(base, { ...base, title: 'Old meeting (notes added)', note: 'went fine', endTime: '11:15' }), at(30));
  check('draft: an edit of a past entry, through the editor\'s path', [saved.title, saved.note, saved.endTime, saved.date], ['Old meeting (notes added)', 'went fine', '11:15', '2025-05-05']);
  check('draft: …stamping only what changed', [saved.fieldAt.title, saved.fieldAt.note, saved.fieldAt.when, saved.fieldAt.date], [at(30), at(30), at(30), T0]);
}

// --- small helpers ---------------------------------------------------------------------------------------
{
  check('keys: parse', [parseKey('2026-12-03'), parseKey('2026-12-32'), parseKey('nope')], [{ y: 2026, m: 11, d: 3 }, null, null]);
  check('keys: add days across a month and a year', [addDaysKey('2026-12-31', 1), addDaysKey('2026-03-01', -1), addDaysKey('2028-02-28', 1)], ['2027-01-01', '2026-02-28', '2028-02-29']);
  check('keys: past', [isPastDay('2026-11-26', new Date(2026, 10, 27, 1)), isPastDay('2026-11-27', new Date(2026, 10, 27, 23)), isPastDay('2026-11-28', new Date(2026, 10, 27))], [true, false, false]);
}

console.log(failures ? `\n${failures} FAILED, ${passes} passed` : `all ${passes} passed`);
process.exit(failures ? 1 : 0);
