#!/usr/bin/env node
// Unit test for the calendar entries' reminder policy (src/modules/calendar/
// entryAlarms.js) and the day's pure arithmetic beside it (month.js:
// cellMarks, dayOrder): which reminders are queued (only ones still ahead),
// what an edit, a move, a rename and a delete do to them, what a fired one is
// left as, and how a day orders and marks its three kinds of thing.
//
// Run:  node scripts/test-calendar-entry-alarms.mjs
// Dependency-free ESM, so plain node is enough; local wall time, so run it in
// more than one zone:
//   for tz in Europe/Zurich America/New_York Pacific/Auckland UTC; do
//     TZ=$tz node scripts/test-calendar-entry-alarms.mjs || break; done
import { editEntry, newEntry, reminderAt, tombstone } from '../src/modules/calendar/entries.js';
import {
  HORIZON_DAYS, MAX_QUEUED, checkEntryBook, desiredEntryAlarms, planEntryAlarms, reminderAlarm, signature
} from '../src/modules/calendar/entryAlarms.js';
import { cellMarks, dayOrder } from '../src/modules/calendar/month.js';

let failures = 0;
let passes = 0;
function check(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) { passes++; return; }
  failures++;
  console.error(`FAIL  ${name}\n      expected ${e}\n      got      ${a}`);
}
const ok = (name, cond) => check(name, !!cond, true);

const L = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi);
const MADE = L(2026, 11, 1, 8);
const NOW = L(2026, 12, 3, 9);                       // Thu 3 Dec, 09:00 local
const mk = (id, p) => newEntry({ id, title: id, date: '2026-12-03', ...p }, MADE);

// A book as the store keeps it, for what `desired` asks for.
const bookOf = (desired, start = 100) => Object.fromEntries(desired.map((a, i) => [a.key, { id: start + i, entryId: a.entryId, at: a.at, sig: signature(a) }]));

// --- what is wanted ------------------------------------------------------------------
{
  const list = [
    mk('dentist', { time: '14:00', endTime: '15:00', reminderMinutes: 15, location: 'Meier' }),
    mk('past', { time: '08:00', reminderMinutes: 15 }),                       // its reminder passed at 07:45
    mk('soon', { time: '09:30', reminderMinutes: 60 }),                       // 08:30 — passed already
    mk('none', { time: '16:00' }),                                            // no reminder
    mk('allday', { allDay: true }),
    mk('note', { kind: 'note' }),
    tombstone(mk('dead', { time: '18:00', reminderMinutes: 5 }), MADE),
    newEntry({ id: 'tomorrow', title: 'Train', date: '2026-12-04', time: '10:10', reminderMinutes: 1440 }, MADE),
    newEntry({ id: 'early', title: 'Early train', date: '2026-12-04', time: '07:10', reminderMinutes: 1440 }, MADE),   // a day before: 07:10 today, gone
    newEntry({ id: 'lastyear', title: 'Old', date: '2025-12-03', time: '14:00', reminderMinutes: 15 }, MADE),
    newEntry({ id: 'faraway', title: 'Far', date: '2027-06-01', time: '10:00', reminderMinutes: 15 }, MADE)
  ];
  const want = desiredEntryAlarms(list, NOW);
  check('desired: only reminders still ahead, of live timed entries, inside the window — soonest first',
    want.map(a => a.entryId), ['tomorrow', 'dentist']);
  check('desired: at the start minus the reminder', want[1].at, L(2026, 12, 3, 13, 45).toISOString());
  check('desired: a day before', want[0].at, L(2026, 12, 3, 10, 10).toISOString());
  ok('desired: a day-before reminder that fell this morning is gone, though its event is tomorrow', !want.some(a => a.entryId === 'early'));
  ok('desired: a reminder whose moment passed is not scheduled, even though the event is still ahead', !want.some(a => a.entryId === 'soon'));
  ok('desired: nothing for entries on past days', !want.some(a => a.entryId === 'lastyear' || a.entryId === 'past'));
  ok('desired: nothing past the window — the window tops up later', !want.some(a => a.entryId === 'faraway'));
  check('desired: …which reaches it once it is inside', desiredEntryAlarms(list, L(2027, 5, 1, 9)).map(a => a.entryId), ['faraway']);
  check('desired: deterministic', JSON.stringify(desiredEntryAlarms([...list].reverse(), NOW)), JSON.stringify(want));
  const many = Array.from({ length: MAX_QUEUED + 10 }, (_, i) => newEntry({ id: 'm' + String(i).padStart(3, '0'), title: 'M', date: '2026-12-10', time: '10:00', reminderMinutes: i }, MADE));
  check('desired: at most MAX_QUEUED, the soonest', [desiredEntryAlarms(many, NOW).length, desiredEntryAlarms(many, NOW)[0].entryId], [MAX_QUEUED, 'm073']);
  ok('desired: the window is two months', HORIZON_DAYS >= 60);
}

// --- what a reminder says ---------------------------------------------------------------
{
  const e = mk('dentist', { title: 'Dentist', time: '14:00', endTime: '15:00', reminderMinutes: 15, location: 'Meier', note: 'Bring the card\nand the form' });
  const a = reminderAlarm(e);
  check('alarm: keyed by entry and moment', a.key, `dentist@${L(2026, 12, 3, 13, 45).toISOString()}`);
  check('alarm: the collapsed line carries the title', a.body, 'Dentist at 14:00');
  check('alarm: opened, its span, place and note', a.largeBody, 'Dentist at 14:00.\n14:00–15:00 · Meier\nBring the card\nand the form');
  check('alarm: the line under it', a.summaryText, 'Calendar · 15 min before');
  check('alarm: the day before says tomorrow', reminderAlarm(editEntry(e, { reminderMinutes: 1440 }, MADE)).body, 'Dentist tomorrow at 14:00');
  check('alarm: further ahead says how far', reminderAlarm(editEntry(e, { reminderMinutes: 3 * 1440 }, MADE)).body, 'Dentist in 3 days, at 14:00');
  check('alarm: at the start', reminderAlarm(editEntry(e, { reminderMinutes: 0 }, MADE)).body, 'Dentist starts now');
  check('alarm: a long note is cut', reminderAlarm(editEntry(e, { note: 'x'.repeat(400) }, MADE)).largeBody.split('\n')[2].length, 280);
}

// --- the plan: keep, set, cancel, forget ----------------------------------------------------
{
  const e = mk('dentist', { time: '14:00', reminderMinutes: 15 });
  const first = desiredEntryAlarms([e], NOW);
  const empty = planEntryAlarms({}, first, NOW);
  check('plan: a new reminder is set', [empty.schedule.map(a => a.entryId), empty.cancel, empty.keep], [['dentist'], [], {}]);

  const book = bookOf(first);
  const same = planEntryAlarms(book, desiredEntryAlarms([e], NOW), NOW);
  check('plan: nothing changed, nothing to do', [same.schedule.length, same.cancel.length, Object.keys(same.keep)], [0, 0, Object.keys(book)]);

  const moved = editEntry(e, { time: '16:00' }, NOW);
  const mv = planEntryAlarms(book, desiredEntryAlarms([moved], NOW), NOW);
  check('plan: moving the event cancels the pending reminder and sets the new one',
    [mv.cancel.map(c => c.id), mv.schedule.map(a => a.at)], [[100], [L(2026, 12, 3, 15, 45).toISOString()]]);

  const renamed = editEntry(e, { title: 'Dentist (Meier)' }, NOW);
  const rn = planEntryAlarms(book, desiredEntryAlarms([renamed], NOW), NOW);
  check('plan: a rename re-sets a pending reminder with the new words', [rn.cancel.map(c => c.id), rn.schedule.map(a => a.body)], [[100], ['Dentist (Meier) at 14:00']]);

  const sooner = editEntry(e, { reminderMinutes: 60 }, NOW);
  const sn = planEntryAlarms(book, desiredEntryAlarms([sooner], NOW), NOW);
  check('plan: a different reminder is a different alarm', [sn.cancel.map(c => c.id), sn.schedule.map(a => a.at)], [[100], [L(2026, 12, 3, 13).toISOString()]]);

  const off = editEntry(e, { reminderMinutes: null }, NOW);
  check('plan: taking the reminder off cancels it', planEntryAlarms(book, desiredEntryAlarms([off], NOW), NOW).cancel.map(c => c.id), [100]);
  check('plan: deleting the entry cancels it', planEntryAlarms(book, desiredEntryAlarms([tombstone(e, NOW)], NOW), NOW).cancel.map(c => c.id), [100]);
  check('plan: …and so does making it all day', planEntryAlarms(book, desiredEntryAlarms([editEntry(e, { allDay: true }, NOW)], NOW), NOW).cancel.map(c => c.id), [100]);

  // after it fired: 13:50, the reminder went at 13:45
  const later = L(2026, 12, 3, 13, 50);
  const fired = planEntryAlarms(book, desiredEntryAlarms([e], later), later);
  check('plan: a fired reminder is forgotten, never cancelled (it may be in the tray)', [fired.cancel, fired.schedule, fired.keep], [[], [], {}]);
  const firedThenMoved = planEntryAlarms(book, desiredEntryAlarms([editEntry(e, { time: '17:00' }, later)], later), later);
  check('plan: moved after its reminder fired: the new one is set, the old one left alone',
    [firedThenMoved.cancel, firedThenMoved.schedule.map(a => a.at)], [[], [L(2026, 12, 3, 16, 45).toISOString()]]);
  const firedThenDeleted = planEntryAlarms(book, desiredEntryAlarms([tombstone(e, later)], later), later);
  check('plan: deleted after its reminder fired: nothing to cancel', firedThenDeleted.cancel, []);
  const tooLate = planEntryAlarms({}, desiredEntryAlarms([editEntry(e, { time: '14:00', reminderMinutes: 600 }, NOW)], NOW), NOW);
  check('plan: a reminder already behind is never set', tooLate.schedule, []);
  check('plan: nothing is ever set for a moment that has passed, whatever desired says', planEntryAlarms({}, [{ ...first[0], at: L(2026, 12, 3, 8).toISOString() }], NOW).schedule, []);
  check('plan: a broken book entry is ignored', planEntryAlarms({ x: null, y: 'nonsense' }, [], NOW), { cancel: [], schedule: [], keep: {} });
}

// --- the book against the OS queue -----------------------------------------------------------
{
  const e = mk('dentist', { time: '14:00', reminderMinutes: 15 });
  const want = desiredEntryAlarms([e], NOW);
  const book = bookOf(want);
  const queued = [{ id: 100, extra: { module: 'calendar', calendarEntry: 'dentist' } }];
  check('book: trusted when the queue can\'t be read', checkEntryBook(book, null, NOW), { book, cancel: [] });
  check('book: an alarm the OS still holds stays', checkEntryBook(book, queued, NOW), { book, cancel: [] });
  const lost = checkEntryBook(book, [], NOW);
  check('book: one the OS lost (restore, exact alarms off) is dropped — so it is set again', [lost.book, lost.cancel.map(c => c.id)], [{}, [100]]);
  check('book: …and the plan sets it', planEntryAlarms(lost.book, want, NOW).schedule.length, 1);
  const stray = checkEntryBook({}, [{ id: 7, extra: { calendarEntry: 'gone' } }, { id: 8, extra: { taskEvent: 'announce' } }, { id: 9, extra: { module: 'planner' } }], NOW);
  check('book: a queued reminder the book doesn\'t know is cancelled — and nobody else\'s', stray.cancel.map(c => c.id), [7]);
  const firedBook = checkEntryBook(book, [], L(2026, 12, 3, 14));
  check('book: a fired one isn\'t "lost" for not being queued', firedBook.cancel, []);
}

// --- a day cell's marks --------------------------------------------------------------------------
{
  const hex = n => Array.from({ length: n }, (_, i) => '#' + String(i).repeat(6));
  check('marks: tasks only — four dots, then +n', cellMarks({ dots: hex(4), dotTotal: 6 }), { squares: 0, dots: hex(4), rings: 0, more: 2 });
  check('marks: five tasks and two runs — three dots, a ring, +3 (as before entries)', cellMarks({ dots: hex(4), dotTotal: 5, rings: 2 }),
    { squares: 0, dots: hex(3), rings: 1, more: 3 });
  check('marks: all three kinds each keep a mark', cellMarks({ dots: hex(4), dotTotal: 5, squares: 2, rings: 2 }),
    { squares: 2, dots: hex(1), rings: 1, more: 5 });
  check('marks: entries only', cellMarks({ squares: 6 }), { squares: 4, dots: [], rings: 0, more: 2 });
  check('marks: one of each', cellMarks({ dots: hex(1), squares: 1, rings: 1 }), { squares: 1, dots: hex(1), rings: 1, more: 0 });
  check('marks: nothing', cellMarks({}), { squares: 0, dots: [], rings: 0, more: 0 });
  check('marks: never more than four', [0, 1, 3, 9].every(s => [0, 2, 7].every(d => [0, 1, 5].every(r => {
    const m = cellMarks({ dots: hex(Math.min(d, 4)), dotTotal: d, squares: s, rings: r });
    return m.squares + m.dots.length + m.rings <= 4 && m.squares + m.dots.length + m.rings + m.more === s + d + r;
  }))), true);
}

// --- a day as one timeline -------------------------------------------------------------------------
{
  const allDay = mk('allday', { allDay: true });
  const note = mk('note', { kind: 'note' });
  const ev9 = mk('ev9', { time: '09:00' });
  const ev13 = mk('ev13', { time: '13:00' });
  const task13 = { id: 'task13', start: '13:00' };
  const task16 = { id: 'task16', start: '16:00' };
  const untimedTask = { id: 'task-any', start: null };
  const run = (id, h, extra = {}) => ({ run: { id }, from: L(2026, 12, 3, h).getTime(), ...extra });
  const order = dayOrder({
    entries: [allDay, note, ev9, ev13],
    tasks: [task13, task16, untimedTask],
    runs: [run('carried', 0, { carried: true }), run('run13', 13), run('run10', 10)]
  });
  check('day: no-clock entries first, then a run carried in, then by the clock (entry, task, run at the same minute), untimed tasks last',
    order.map(x => x.type + ':' + (x.value.id || x.value.run.id)),
    ['entry:allday', 'entry:note', 'run:carried', 'entry:ev9', 'run:run10', 'entry:ev13', 'task:task13', 'run:run13', 'task:task16', 'task:task-any']);
  check('day: nothing', dayOrder({}), []);
  check('day: it hands back the very records', dayOrder({ entries: [ev9] })[0].value === ev9, true);
}

// --- sanity: reminderAt and the alarm agree -----------------------------------------------------
{
  const e = mk('x', { time: '14:00', reminderMinutes: 30 });
  check('alarm: due when reminderAt says', reminderAlarm(e).at, new Date(reminderAt(e)).toISOString());
}

console.log(failures ? `\n${failures} FAILED, ${passes} passed` : `all ${passes} passed`);
process.exit(failures ? 1 : 0);
