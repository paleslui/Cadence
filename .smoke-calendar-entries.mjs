// The calendar's own entries through the skeleton's eyes: the sync
// collection, the store's one write path with its reminder alarms, two devices
// converging, the module's hooks (reconcile / timeline / summary), the
// Calendar rendered to markup with tasks, task-event runs and entries mixed —
// and editing from the calendar: the entry editor in every state (event and
// note, new and filled, today and a past day), the planner's own form framed
// as a planner task, and an edit of a past entry made through the editor's
// own path, persisted.
//
// Run from the repo root (CJS bundle: react-dom/server's dynamic require
// dies in an ESM one; every @capacitor/* plugin aliased to the stub):
//   npx esbuild .smoke-calendar-entries.mjs --bundle --platform=node --format=cjs \
//     --jsx=automatic --loader:.js=jsx --loader:.json=json \
//     --alias:@capacitor/preferences=./.smoke-capacitor.mjs \
//     --alias:@capacitor/local-notifications=./.smoke-capacitor.mjs \
//     --alias:@capacitor/core=./.smoke-capacitor.mjs \
//     --alias:@capacitor/filesystem=./.smoke-capacitor.mjs \
//     --alias:@capacitor/share=./.smoke-capacitor.mjs \
//     --outfile=/tmp/smoke-calendar-entries.cjs && node /tmp/smoke-calendar-entries.cjs
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import calendar from './src/modules/calendar/index.jsx';
import { CalendarView } from './src/modules/calendar/CalendarView.jsx';
import { EntryEditor } from './src/modules/calendar/EntryEditor.jsx';
import { PlannerItemEdit } from './src/modules/calendar/PlannerItemEdit.jsx';
import { COLLECTIONS } from './src/services/sync.js';
import {
  dayKeyOf, addDaysKey, draftOfEntry, editEntry, entryDraftChanges, newEntry, liveEntries, tombstone
} from './src/modules/calendar/entries.js';
import {
  ENTRIES, ENTRY_ALARMS, deleteEntry, reconcileEntryAlarms, saveEntry, transactEntries
} from './src/modules/calendar/entryStore.js';
import { newItem } from './src/modules/planner/model.js';
import { newEvent, newRun, startRun } from './src/modules/taskEvents/model.js';

let failed = 0;
const ok = (cond, name) => { if (!cond) { failed++; console.log('FAIL  ' + name); } else console.log('ok    ' + name); };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), `${name}  (${JSON.stringify(a)} vs ${JSON.stringify(b)})`);
const stable = x => Array.isArray(x)
  ? '[' + x.map(stable).join(',') + ']'
  : x && typeof x === 'object'
    ? '{' + Object.keys(x).sort().map(k => JSON.stringify(k) + ':' + stable(x[k])).join(',') + '}'
    : JSON.stringify(x === undefined ? null : x);
const byId = l => [...l].sort((a, b) => (a.id < b.id ? -1 : 1));
const render = el => renderToStaticMarkup(el).replace(/<!-- -->/g, '');
const has = (html, needle, name) => ok(html.includes(needle), name + (html.includes(needle) ? '' : `  — no "${needle}"`));
const hasNot = (html, needle, name) => ok(!html.includes(needle), name + (html.includes(needle) ? `  — found "${needle}"` : ''));
const count = (html, re) => (html.match(re) || []).length;
const noop = () => {};

// A device: its own storage and its own alarm queue, with a log of what the
// scheduler was asked to do.
function device(name, { permission = 'granted' } = {}) {
  const data = new Map();
  const pending = new Map();
  const log = [];
  const calls = { pending: 0, request: 0 };
  return {
    name, data, pending, log, calls,
    storage: {
      async get(k, d = null) { return data.has(k) ? JSON.parse(data.get(k)) : d; },
      async set(k, v) { data.set(k, JSON.stringify(v)); }
    },
    scheduler: {
      async permission() { return permission; },
      async requestPermission() { calls.request++; return true; },
      async schedule(t) { pending.set(t.id, t); log.push(['schedule', t.id, t]); return t.id; },
      async cancel(id) { pending.delete(id); log.push(['cancel', id]); },
      async pending() {
        calls.pending++;
        const now = Date.now();
        return [...pending.values()].filter(t => new Date(t.at).getTime() > now)
          .map(t => ({ id: t.id, at: new Date(t.at), extra: t.extra || {} }));
      }
    },
    navigate() {}, refresh() {}, modules: []
  };
}
const get = (d, k, def = []) => d.storage.get(k, def);
const queued = d => [...d.pending.values()].filter(t => t.extra && t.extra.calendarEntry);

const rule = COLLECTIONS.find(c => c.key === 'calendarEntries.items');
// one sync of a device against the server's blob: merge it in, write it back
async function syncWith(d, server) {
  const local = await get(d, ENTRIES);
  const merged = rule.merge(local, server.data);
  await d.storage.set(ENTRIES, merged);
  server.data = merged;
}

const MIN = 60000;
const local = (dayOffset, hh, mm = 0) => { const x = new Date(); x.setDate(x.getDate() + dayOffset); x.setHours(hh, mm, 0, 0); return x; };
const keyIn = n => addDaysKey(dayKeyOf(new Date()), n);

async function main() {
  // --- the collection sync carries ----------------------------------------------------------
  {
    const keys = COLLECTIONS.map(c => c.key);
    ok(keys.includes('calendarEntries.items'), 'calendarEntries.items is a synced collection');
    ok(!keys.includes('calendarEntries.alarms'), 'the reminder book stays on the device');
    for (const k of ['planner.items', 'notes.items', 'taskEvents.items', 'taskEvents.runs', 'vocab.learned', 'vocab.stats']) {
      ok(keys.includes(k), `${k} is still synced`);
    }
    eq(rule.empty, [], 'it starts empty');
    const base = newEntry({ id: 'cal_s', title: 'Dinner', date: '2026-12-05', time: '19:00' }, '2026-11-20T08:00:00.000Z');
    const a = [editEntry(base, { title: 'Dinner at Anna’s' }, '2026-11-20T09:00:00.000Z', 'phone')];
    const b = [editEntry(base, { location: 'Kreis 4', time: '19:30' }, '2026-11-20T09:30:00.000Z', 'laptop')];
    const ab = rule.merge(a, b);
    const ba = rule.merge(b, a);
    eq(stable(byId(ab)), stable(byId(ba)), 'merge: both directions converge');
    eq([ab[0].title, ab[0].location, ab[0].time], ['Dinner at Anna’s', 'Kreis 4', '19:30'], 'merge: no field lost');
    eq(stable(byId(rule.merge(ab, b))), stable(byId(ab)), 'merge: idempotent');
    const old = tombstone(newEntry({ id: 'cal_old', title: 'Old', date: '2025-01-01' }, '2025-01-01T00:00:00.000Z'), '2025-02-01T00:00:00.000Z');
    eq(rule.merge([old], ab).map(x => x.id), ['cal_s'], 'merge: an ancient tombstone is purged');
    const fresh = tombstone(base, new Date().toISOString());
    eq(rule.merge(a, [fresh])[0].deleted, true, 'merge: a fresh delete wins over an edit, and stays');
  }

  // --- the store and its reminders, on one device ---------------------------------------------
  {
    const A = device('A');
    const day = keyIn(2);
    const made = await saveEntry(A, null, { title: 'Dentist', date: day, time: '14:00', endTime: '15:00', reminderMinutes: 15, location: 'Meier' });
    ok(made.ok, 'save: a new event');
    const [stored] = await get(A, ENTRIES);
    eq([stored.title, stored.date, stored.time, stored.endTime, stored.reminderMinutes, stored.location], ['Dentist', day, '14:00', '15:00', 15, 'Meier'],
      'save: every field persists in calendarEntries.items');
    let q = queued(A);
    eq(q.length, 1, 'save: its reminder is set');
    eq(new Date(q[0].at).getTime(), local(2, 13, 45).getTime(), 'save: …fifteen minutes before the start');
    eq([q[0].extra.module, q[0].extra.calendarEntry, q[0].body], ['calendar', stored.id, 'Dentist at 14:00'], 'save: …named for the calendar, its entry, in words');
    eq(Object.keys(await get(A, ENTRY_ALARMS, {})).length, 1, 'save: …and written in this device\'s book');
    const firstId = q[0].id;

    const moved = await saveEntry(A, stored.id, { time: '16:00', endTime: '17:00' });
    ok(moved.ok, 'edit: moved to 16:00');
    q = queued(A);
    eq([q.length, new Date(q[0].at).getTime()], [1, local(2, 15, 45).getTime()], 'edit: the reminder moves with it');
    ok(A.log.some(([op, id]) => op === 'cancel' && id === firstId), 'edit: …the old one cancelled while still pending');

    await saveEntry(A, stored.id, { title: 'Dentist (Meier)' });
    eq(queued(A).map(t => t.body), ['Dentist (Meier) at 16:00'], 'edit: a rename re-sets it with the new words');

    const untouched = await saveEntry(A, stored.id, { title: 'Dentist (Meier)' });
    ok(untouched.ok && !untouched.changed, 'edit: an unchanged save writes nothing');
    const refused = await saveEntry(A, stored.id, { endTime: '15:00' });
    eq([refused.ok, refused.code], [false, 'end-before-start'], 'edit: refused, and says why');
    eq((await get(A, ENTRIES))[0].endTime, '17:00', 'edit: …nothing written');

    // a day long past: every field still editable
    const past = await saveEntry(A, null, { title: 'Workshop', date: keyIn(-30), time: '10:00' });
    const pastEdit = await saveEntry(A, past.result.id, { title: 'Workshop (notes)', date: keyIn(-31), note: 'went well', reminderMinutes: 15 });
    ok(pastEdit.ok, 'edit: an entry on a past day is edited');
    const pastStored = (await get(A, ENTRIES)).find(e => e.id === past.result.id);
    eq([pastStored.title, pastStored.date, pastStored.note], ['Workshop (notes)', keyIn(-31), 'went well'], 'edit: …and persists');
    eq(queued(A).length, 1, 'edit: …and a reminder in the past is never set');

    // a reminder whose moment has already gone, on an event still ahead
    const soon = new Date(Date.now() + 30 * MIN);
    const hhmm = d => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    if (dayKeyOf(soon) === dayKeyOf(new Date())) {
      await saveEntry(A, null, { title: 'Call', date: dayKeyOf(soon), time: hhmm(soon), reminderMinutes: 60 });
      eq(queued(A).length, 1, 'save: a reminder already behind is not set (no "starts in -30 min")');
    }

    const gone = await deleteEntry(A, stored.id);
    ok(gone.ok, 'delete: done');
    eq(queued(A).length, 0, 'delete: its reminder is cancelled');
    eq((await get(A, ENTRIES)).find(e => e.id === stored.id).deleted, true, 'delete: a tombstone, not a removal');
    eq((await saveEntry(A, stored.id, { title: 'x' })).code, 'no-entry', 'delete: …and it can\'t be edited any more');
    eq((await deleteEntry(A, 'cal_nope')).code, 'no-entry', 'delete: an unknown id is refused');
  }

  // --- a reminder that has fired is left in the tray ------------------------------------------
  {
    const A = device('A');
    const made = await saveEntry(A, null, { title: 'Train', date: keyIn(1), time: '10:00', reminderMinutes: 30 });
    const [alarm] = queued(A);
    // the pass runs after the reminder's moment (the event itself still ahead)
    const after = local(1, 9, 45);
    await reconcileEntryAlarms(A, after);
    ok(!A.log.some(([op, id]) => op === 'cancel' && id === alarm.id), 'fired: never cancelled — that would pull it from the tray');
    eq(await get(A, ENTRY_ALARMS, {}), {}, 'fired: …just forgotten by the book');
    await saveEntry(A, made.result.id, { title: 'Train to Bern' }, after);
    ok(!A.log.some(([op, id]) => op === 'cancel' && id === alarm.id), 'fired: a rename after it fired doesn\'t cancel it either');
    eq(A.log.filter(([op]) => op === 'schedule').length, 1, 'fired: …nor sets it again');
  }

  // --- background passes never prompt; idle ones are cheap -------------------------------------
  {
    const B = device('B', { permission: 'prompt' });
    await B.storage.set(ENTRIES, [newEntry({ id: 'cal_bg', title: 'Synced in', date: keyIn(3), time: '12:00', reminderMinutes: 10 }, new Date())]);
    const moved = await reconcileEntryAlarms(B);
    eq([moved, B.calls.request, queued(B).length], [false, 0, 0], 'reconcile: without permission it neither asks nor sets anything');
    eq(await get(B, ENTRY_ALARMS, {}), {}, 'reconcile: …and records nothing, so the next pass tries again');
    await saveEntry(B, 'cal_bg', { note: 'a tap' });
    eq(B.calls.request, 1, 'save: a tap may ask');

    const idle = device('idle');
    await reconcileEntryAlarms(idle);
    await reconcileEntryAlarms(idle);
    eq(idle.calls.pending, 0, 'reconcile: idle (no reminders, empty book) — not even a read of the OS queue');
    eq(await calendar.reconcile(idle), false, 'module: reconcile with nothing to do says so');
  }

  // --- two devices -------------------------------------------------------------------------
  {
    const A = device('A');
    const B = device('B');
    const server = { data: [] };
    const made = await saveEntry(A, null, { title: 'Dinner', date: keyIn(4), time: '19:00', reminderMinutes: 60 });
    await syncWith(A, server);
    await syncWith(B, server);
    eq(queued(B).length, 0, 'two devices: the entry arrives on B without an alarm yet');
    eq(await calendar.reconcile(B), false, 'two devices: B\'s pass sets its own reminder (and calls that no change)');
    eq(queued(B).map(t => t.body), ['Dinner at 19:00'], 'two devices: …the same reminder as A\'s');

    // both edit before syncing again — different fields
    await saveEntry(A, made.result.id, { title: 'Dinner at Anna’s' });
    await saveEntry(B, made.result.id, { location: 'Kreis 4' });
    await syncWith(A, server);
    await syncWith(B, server);
    await syncWith(A, server);
    const ea = await get(A, ENTRIES);
    const eb = await get(B, ENTRIES);
    eq(stable(byId(ea)), stable(byId(eb)), 'two devices: converge on byte-identical records');
    eq([ea[0].title, ea[0].location], ['Dinner at Anna’s', 'Kreis 4'], 'two devices: both edits survive');
    await calendar.reconcile(A);
    await calendar.reconcile(B);
    eq([queued(A).map(t => t.body), queued(B).map(t => t.body)], [['Dinner at Anna’s at 19:00'], ['Dinner at Anna’s at 19:00']],
      'two devices: each re-sets its own reminder with the merged words');

    // deleted on B; A's next sync and pass take its alarm away
    await deleteEntry(B, made.result.id);
    await syncWith(B, server);
    await syncWith(A, server);
    await calendar.reconcile(A);
    eq([queued(A).length, queued(B).length], [0, 0], 'two devices: a delete on one cancels the reminder on both');
    eq(liveEntries(await get(A, ENTRIES)).length, 0, 'two devices: …and the entry is gone from both');
  }

  // --- a save that sync clobbered comes back on the next pass ------------------------------------
  {
    const A = device('A');
    const made = await saveEntry(A, null, { title: 'Before', date: keyIn(5) });
    const before = await get(A, ENTRIES);
    await saveEntry(A, made.result.id, { title: 'After' });
    // sync read the store before the save and wrote its merge back after it
    await A.storage.set(ENTRIES, before);
    const moved = await reconcileEntryAlarms(A);
    eq([moved, (await get(A, ENTRIES))[0].title], [true, 'After'], 'fold: the clobbered save is put back, and that counts as a change');
    eq(await calendar.reconcile(A), false, 'fold: …once — the next pass has nothing to do');
  }

  // --- the module's hooks ------------------------------------------------------------------------
  {
    const A = device('A');
    const today = dayKeyOf(new Date());
    await A.storage.set(ENTRIES, [
      newEntry({ id: 'cal_t1', title: 'Standup', date: today, time: '23:50' }, new Date()),
      newEntry({ id: 'cal_t2', kind: 'note', title: 'Bins out', date: today }, new Date()),
      newEntry({ id: 'cal_t3', title: 'Holiday', date: today, allDay: true }, new Date()),
      newEntry({ id: 'cal_t4', title: 'Tomorrow’s', date: keyIn(1), time: '08:00' }, new Date())
    ]);
    const spine = await calendar.timeline(A);
    eq(spine.map(r => [r.id, r.label]), [['cal_t1', 'Standup']], 'timeline: today\'s timed events join the spine — notes and all-day ones don\'t');
    eq(spine[0].at.getTime(), local(0, 23, 50).getTime(), 'timeline: …at their start');
    const lines = await calendar.summary(A);
    eq(lines[0], '3 today', 'summary: the day\'s entries are counted');
    ok(lines.some(l => /^next /.test(l)), `summary: and what comes next (${lines.join(' / ')})`);
    const empty = device('E');
    eq((await calendar.summary(empty))[0], 'Nothing today', 'summary: nothing, said as before');
  }

  // --- the calendar, rendered: tasks, runs and entries in one day ----------------------------------
  {
    const todayKey = '2026-10-05';
    const now = new Date(2026, 9, 5, 14, 0);
    const MADE = new Date(2026, 9, 1, 8).toISOString();
    const task = { ...newItem({ title: 'Dentist task', date: todayKey, start: '16:00', area: 'private' }), id: 'it_1' };
    const ev = { ...newEvent({ title: 'Workout' }, MADE), id: 'tev_c' };
    const going = startRun(newRun('tev_c', new Date(2026, 9, 5, 9).toISOString(), { id: 'going', title: 'Workout' }, MADE), new Date(2026, 9, 5, 13), { value: 3, unit: 'hours' });
    const entries = [
      newEntry({ id: 'cal_ev', title: 'Physio', date: todayKey, time: '09:00', endTime: '10:00', location: 'Praxis', reminderMinutes: 15 }, MADE),
      newEntry({ id: 'cal_note', kind: 'note', title: 'Bins out', date: todayKey, note: 'blue bin\nand paper' }, MADE),
      newEntry({ id: 'cal_ad', title: 'Anna’s birthday', date: todayKey, allDay: true }, MADE),
      newEntry({ id: 'cal_other', title: 'Next week', date: '2026-10-12', time: '11:00' }, MADE)
    ];
    const cal = (props = {}) => render(h(CalendarView, {
      items: [task], runs: [going], events: [ev], entries, now, todayKey, onPlanDay: noop, onOpenEvent: noop, ...props
    }));

    const month = cal();
    const cell = month.match(/aria-label="2026-10-05[^"]*"[^>]*>.*?<\/button>/)[0];
    has(cell, 'aria-label="2026-10-05: 4 entries, 1 task event run"', 'month: a day counts its tasks and entries as entries, and its runs apart');
    eq([count(cell, /class="cal-mark"/g), count(cell, /class="cal-dot"/g), count(cell, /class="cal-ring /g)], [2, 1, 1],
      'month: squares for entries, a dot for the task, a ring for the run — four marks');
    has(cell, '+1', 'month: …the third entry counted');
    ok(/class="cal-mark".*class="cal-dot".*class="cal-ring/.test(cell), 'month: …drawn entries, tasks, runs');
    has(month, 'aria-label="2026-10-12: 1 entry"', 'month: a day with only an entry is a day with something');
    ok(/aria-label="2026-10-12: 1 entry"[^>]*class|class="cal-day has[^"]*"[^>]*aria-label="2026-10-12/.test(month), 'month: …and it lifts off the page like one');
    has(month, '5 on 2 days · 1 open · 1 run', 'month: the line under its name counts the entries in (open is the tasks\' word)');
    const onlyEntries = render(h(CalendarView, { items: [], entries, now, todayKey, onPlanDay: noop }));
    has(onlyEntries, '4 on 2 days<', 'month: entries alone — no "all done", an event is not ticked off');

    // the agenda: one timeline
    const agenda = month.slice(month.indexOf('class="cal-agenda"'));
    has(agenda, '<span class="eyebrow-count">4 entries · 1 run</span>', 'agenda: the count');
    // anchored: `cal-entry` must not also catch cal-entry-title
    const order = [...agenda.matchAll(/class="((?:cal-item|cal-entry|cal-run)(?: [^"]*)?)"/g)].map(m => m[1].split(' ')[0] + ':' + (m[1].split(' ')[1] || ''));
    eq(order, ['cal-item:is-allday', 'cal-item:is-note', 'cal-item:is-timed', 'cal-run:is-running', 'cal-entry:'],
      'agenda: all day, then the note, then by the clock — the 09:00 event, the run since 13:00, the 16:00 task');
    hasNot(agenda, 'Nothing lands on this day', 'agenda: not empty');
    // each in its own shape
    has(agenda, '<span class="cal-when">09:00<span class="cal-when-end">10:00</span></span>', 'entry row: start over end in the clock column');
    has(agenda, '<span class="cal-when is-day">all day</span>', 'entry row: all day says so there');
    has(agenda, '<span class="cal-when is-mark"><span class="cal-mark" aria-hidden="true"></span></span>', 'entry row: a note wears the month\'s square');
    eq(count(agenda, /<span class="cal-item-kind">Event<\/span>/g), 2, 'entry row: events say EVENT where a task has its priority');
    has(agenda, '<span class="cal-item-kind">Note</span>', 'entry row: notes say NOTE');
    has(agenda, 'Praxis\u00a0· reminder\u00a015\u00a0min\u00a0before', 'entry row: where, and the reminder (one unbreakable phrase), under the title');
    has(agenda, '>blue bin<', 'entry row: a note\'s first line');
    hasNot(agenda, 'and paper', 'entry row: …only its first');
    has(agenda, '<div class="cal-item is-timed" data-entry="cal_ev">', 'entry row: display only until it can be edited from here');
    has(agenda, '<button class="cal-run is-running">', 'agenda: the run is still the run row it was');
    has(agenda, '<span class="pill">B</span>', 'agenda: and the task the task row');

    // the week
    const week = cal({ initialView: 'week' });
    const monday = week.match(/<li class="cal-wrow sel today">.*?<\/ul><\/li>/)[0];
    eq([...monday.matchAll(/class="(cal-item|cal-entry|cal-run)[ "]/g)].map(m => m[1]), ['cal-item', 'cal-item', 'cal-item', 'cal-run', 'cal-entry'],
      'week: the day in the same order as the agenda');
    has(week, 'aria-label="2026-10-05: 4 entries, 1 task event run"', 'week: …and counted the same');
    const nextWeek = cal({ initialView: 'week', day: '2026-10-12' });
    has(nextWeek, 'data-entry="cal_other"', 'week: a day with only an entry lists it');
    const quiet = cal({ day: '2026-10-07' });
    has(quiet, 'Nothing lands on this day', 'agenda: a day with nothing is still empty');
    has(quiet, '<span class="eyebrow-count">clear</span>', 'agenda: …and says clear');
  }

  // --- editing from the calendar: the entry editor --------------------------------------------
  {
    const now = new Date(2026, 9, 5, 14, 0);
    const todayKey = '2026-10-05';
    const MADE = new Date(2026, 9, 1, 8).toISOString();
    const pressed = (html, label) => new RegExp(`class="seg on" aria-pressed="true">${label}<`).test(html);
    const ed = props => render(h(EntryEditor, { now, onSave: noop, onCancel: noop, ...props }));

    const fresh = ed({ date: todayKey });
    has(fresh, 'class="cal-edit is-entry"', 'editor: new — a calendar entry\'s frame');
    has(fresh, '<span class="cal-mark" aria-hidden="true"></span>New calendar entry', 'editor: new — says what it is, with the month\'s square');
    has(fresh, 'Lives in the calendar only — it is on no planner list.', 'editor: …and where it lives');
    ok(pressed(fresh, 'Event') && pressed(fresh, 'At a time'), 'editor: new — an event at a time');
    has(fresh, `type="date" value="${todayKey}"`, 'editor: new — the tapped day filled in');
    has(fresh, 'type="time" value="15:00"', 'editor: new today — the next full hour');
    has(fresh, 'autofocus=""', 'editor: new — the title takes focus');
    for (const field of ['>Starts<', '>Ends · optional<', '>Where · optional<', '>Note · optional<', '>Reminder<']) has(fresh, field, `editor: an event has ${field.slice(1, -1)}`);
    has(fresh, 'Give it a name to save it.', 'editor: new — what it still needs');
    has(fresh, '>Add</button>', 'editor: new — Add');
    hasNot(fresh, 'Delete entry', 'editor: new — nothing to delete');
    has(ed({ date: '2026-12-24' }), 'type="time" value="09:00"', 'editor: new on another day — 09:00');

    const note = ed({ date: todayKey, kind: 'note' });
    ok(pressed(note, 'Note'), 'editor: a new note');
    for (const field of ['>When<', '>Starts<', '>Where · optional<', '>Reminder<']) hasNot(note, field, `editor: a note has no ${field.slice(1, -1)}`);
    has(note, '>Note · optional<', 'editor: …but a note of its own');

    const physio = newEntry({ id: 'cal_ph', title: 'Physio', date: todayKey, time: '09:00', endTime: '10:00', location: 'Praxis', note: 'bring shoes', reminderMinutes: 30 }, MADE);
    const filled = ed({ entry: physio, onDelete: noop });
    has(filled, '<span class="cal-mark" aria-hidden="true"></span>Calendar entry', 'editor: filled — a calendar entry, not a new one');
    for (const v of ['value="Physio"', 'value="2026-10-05"', 'value="09:00"', 'value="10:00"', 'value="Praxis"', '>bring shoes</textarea>', '<option value="30" selected="">30 min before</option>']) has(filled, v, `editor: filled — ${v}`);
    hasNot(filled, 'autofocus', 'editor: filled — no keyboard thrown up on opening');
    has(filled, '>Save</button>', 'editor: filled — Save');
    has(filled, 'Delete entry', 'editor: filled — and Delete');
    // (the day word is the planner's dayLabel, read against the real clock —
    // so on a fixed test day only what follows it is checked)
    has(filled, ' · 09:00–10:00', 'editor: filled — the answer line says what it is');
    const realToday = dayKeyOf(new Date());
    has(ed({ entry: { ...physio, date: realToday }, now: new Date() }), 'Today · 09:00–10:00', 'editor: …"Today" on today');
    has(filled, 'its reminder’s time has passed, so no alarm will go off', 'editor: …and that a reminder already behind sets nothing');

    const allDay = ed({ entry: newEntry({ id: 'cal_b', title: 'Birthday', date: todayKey, allDay: true }, MADE) });
    ok(pressed(allDay, 'All day'), 'editor: an all-day event shows All day');
    hasNot(allDay, '>Starts<', 'editor: …and no times');
    hasNot(allDay, '>Reminder<', 'editor: …and no reminder');
    has(allDay, ' · all day', 'editor: …in the answer line');
    const noteFilled = ed({ entry: newEntry({ id: 'cal_n', kind: 'note', title: 'Bins out', date: todayKey, note: 'blue bin' }, MADE) });
    ok(pressed(noteFilled, 'Note') && noteFilled.includes('value="Bins out"') && noteFilled.includes('>blue bin</textarea>'), 'editor: a note, filled');
    has(noteFilled, ' · a note, no time', 'editor: …says so');

    // a past day: everything still editable, and it says so
    const pastKey = '2026-09-14';
    const old = newEntry({ id: 'cal_old', title: 'Workshop', date: pastKey, time: '10:00', endTime: '12:00', location: 'Room 4' }, MADE);
    const pastEd = ed({ entry: old });
    ok(!/disabled=""[^>]*>Save/.test(pastEd) && pastEd.includes('>Save</button>'), 'editor: a past entry can be saved');
    has(pastEd, 'a day that has passed; it changes all the same', 'editor: …and says the day has passed, without refusing it');
    ok(['value="Workshop"', 'value="2026-09-14"', 'value="10:00"', 'value="12:00"', 'value="Room 4"'].every(v => pastEd.includes(v)), 'editor: …every field there to change');
    const pastNew = ed({ date: pastKey });
    has(pastNew, `value="${pastKey}"`, 'editor: a NEW entry on a past day');
    has(pastNew, 'Give it a name to save it.', 'editor: …asks only for its name');
    has(ed({ entry: physio, refusal: 'no-entry' }), 'That entry is gone — deleted on the other device?', 'editor: a refusal from the store, in words');
    has(ed({ entry: physio, busy: true }), '<button class="btn primary" disabled="">Save</button>', 'editor: held while a save is in flight');
  }

  // --- editing from the calendar: the calendar around the editors ---------------------------------
  {
    const now = new Date(2026, 9, 5, 14, 0);
    const todayKey = '2026-10-05';
    const MADE = new Date(2026, 9, 1, 8).toISOString();
    const task = { ...newItem({ title: 'Invoice P4RK', date: todayKey, area: 'business', sub: 'p4rk', priority: 'A', notes: 'net 30' }), id: 'it_p' };
    const weekly = { ...newItem({ title: 'Team call', date: '2026-09-28', start: '10:00', repeat: 'weekly', area: 'business' }), id: 'it_w' };
    const entries = [newEntry({ id: 'cal_ev', title: 'Physio', date: todayKey, time: '09:00' }, MADE)];
    const actions = { save: async () => ({ ok: true }), remove: async () => ({ ok: true }) };
    const items = [task, weekly];
    const cal = props => render(h(CalendarView, {
      items, entries, now, todayKey, onPlanDay: noop, onOpenEvent: noop,
      entryActions: actions, itemActions: { update: async () => {}, remove: async () => {} }, ...props
    }));

    const plain = cal();
    has(plain, '<button class="cal-item is-timed" data-entry="cal_ev">', 'calendar: an entry is a button now — it opens its editor');
    has(plain, 'data-item="it_p"', 'calendar: a task row can be found again when its editor closes');
    has(plain, 'class="btn ghost cal-add-btn"', 'calendar: the day has an Add button');
    has(plain, '<span>Add to today</span>', 'calendar: …naming the day');
    has(plain, '<span>Plan today</span>', 'calendar: …beside Plan');
    has(cal({ day: '2026-09-14' }), 'Add to ', 'calendar: a past day has one too');
    hasNot(render(h(CalendarView, { items, entries, now, todayKey, onPlanDay: noop })), 'cal-add-btn', 'calendar: without a way to save, no Add');
    has(render(h(CalendarView, { items, entries, now, todayKey, onPlanDay: noop })), '<div class="cal-item is-timed" data-entry="cal_ev">', 'calendar: …and rows stay display-only');

    const newOne = cal({ initialEditing: { type: 'entry', id: null, date: todayKey } });
    has(newOne, 'New calendar entry', 'calendar: opens on a new entry\'s editor');
    hasNot(newOne, 'class="tabs"', 'calendar: while editing, the tabs go');
    hasNot(newOne, 'class="cal-grid"', 'calendar: …and so does the month');
    const withEvents = cal({ initialEditing: { type: 'entry', id: 'cal_ev' }, eventsTab: h('p', null, 'events panel') });
    has(withEvents, '<div class="cal-events" hidden="">', 'calendar: the Events tab stays mounted, hidden, under an editor (a draft survives)');
    has(withEvents, 'value="Physio"', 'calendar: opens on an existing entry\'s editor');
    has(cal({ initialEditing: { type: 'entry', id: 'cal_gone' } }), 'This entry was deleted, on this device or the other.', 'calendar: an entry deleted under the editor says so');

    const taskEd = cal({ initialEditing: { type: 'task', id: 'it_p', day: todayKey } });
    has(taskEd, 'class="cal-edit is-task"', 'task: a planner task\'s frame');
    has(taskEd, '<span class="cal-dot" aria-hidden="true"></span>Planner task', 'task: says it is a planner task, with the planner\'s dot');
    has(taskEd, '>Businesses · P4RK<', 'task: …which list it is on');
    has(taskEd, 'The same task as in the planner — what you change here changes it there.', 'task: …and that it is the planner\'s record');
    has(taskEd, 'class="editor"', 'task: the form is the planner\'s own ItemEditor');
    for (const v of ['value="Invoice P4RK"', 'value="2026-10-05"', '>net 30</textarea>']) has(taskEd, v, `task: filled — ${v}`);
    ok(/class="btn tiny cal-edit-open">Open [^<]+ in the planner<\/button>/.test(taskEd), 'task: and a way to the day in the planner');
    hasNot(taskEd, 'Lives in the calendar only', 'task: never framed as a calendar entry');
    const repEd = cal({ initialEditing: { type: 'task', id: 'it_w', day: todayKey } });
    has(repEd, 'It repeats, so this edits every day it lands on.', 'task: a repeating one warns it edits the series');
    has(cal({ initialEditing: { type: 'task', id: 'it_gone' } }), 'This task was deleted, on this device or the other.', 'task: one deleted under the editor says so');
    has(render(h(PlannerItemEdit, { item: task, day: '2026-09-14', onSave: noop, onCancel: noop, onDelete: noop, onOpenPlanner: noop })),
      'value="Invoice P4RK"', 'task: a past day\'s task opens just the same');
    has(render(h(PlannerItemEdit, { item: task, day: todayKey, onSave: noop, onCancel: noop, onDelete: noop, refused: true })),
      'That didn’t save — nothing was changed. Try again.', 'task: a save that failed says so');
    has(taskEd, '<p class="hint warn cal-edit-note" role="status"></p>', 'task: …in a line that is always there, empty until then');
  }

  // --- an edit of a past entry, through the editor's own path, persists -------------------------
  {
    const A = device('A');
    const past = keyIn(-20);
    const made = await saveEntry(A, null, { title: 'Workshop', date: past, time: '10:00', endTime: '12:00', reminderMinutes: 15 });
    ok(made.ok, 'past: an entry on a day twenty days back is made');
    // what the editor does on Save: the draft it opened with, the draft as
    // edited, the units that differ — handed to the store
    const base = draftOfEntry(made.result);
    const edited = { ...base, title: 'Workshop (minutes)', endTime: '12:30', location: 'Room 4', note: 'it ran over', date: keyIn(-21) };
    const changes = entryDraftChanges(base, edited);
    eq(Object.keys(changes).sort(), ['allDay', 'date', 'endTime', 'kind', 'location', 'note', 'time', 'title'], 'past: only the units that changed are sent');
    const res = await saveEntry(A, made.result.id, changes);
    ok(res.ok, 'past: the edit is accepted');
    const [stored] = await get(A, ENTRIES);
    eq([stored.title, stored.date, stored.time, stored.endTime, stored.location, stored.note, stored.reminderMinutes],
      ['Workshop (minutes)', keyIn(-21), '10:00', '12:30', 'Room 4', 'it ran over', 15], 'past: …and persists, every field');
    ok(stored.fieldAt.title > made.result.fieldAt.title && stored.fieldAt.reminder === made.result.fieldAt.reminder, 'past: …stamped only where it changed');
    eq(queued(A).length, 0, 'past: …and its reminder, long gone, is never set');
    const del = await deleteEntry(A, stored.id);
    ok(del.ok && (await get(A, ENTRIES))[0].deleted, 'past: and it can be deleted');
  }

  console.log(failed ? `\n${failed} FAILED` : '\nall passed');
  process.exit(failed ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });
