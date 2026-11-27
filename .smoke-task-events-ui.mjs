// Task Events on screen: the definition editor in every toggle position, the
// list and its states, the Calendar's Events tab, and what the editor saves.
// Rendered to markup on the first paint (useState initialisers, no effects),
// the way every other surface in this app is checked.
//
// Run from the repo root (CJS bundle: react-dom/server's dynamic require
// dies in an ESM one; every @capacitor/* plugin aliased to the stub):
//   npx esbuild .smoke-task-events-ui.mjs --bundle --platform=node --format=cjs \
//     --jsx=automatic --loader:.js=jsx --loader:.json=json \
//     --alias:@capacitor/preferences=./.smoke-capacitor.mjs \
//     --alias:@capacitor/local-notifications=./.smoke-capacitor.mjs \
//     --alias:@capacitor/core=./.smoke-capacitor.mjs \
//     --alias:@capacitor/filesystem=./.smoke-capacitor.mjs \
//     --alias:@capacitor/share=./.smoke-capacitor.mjs \
//     --outfile=/tmp/smoke-task-events-ui.cjs && node /tmp/smoke-task-events-ui.cjs
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CalendarView } from './src/modules/calendar/CalendarView.jsx';
import { EventEditor } from './src/modules/taskEvents/EventEditor.jsx';
import { EventList } from './src/modules/taskEvents/EventList.jsx';
import { RunCard } from './src/modules/taskEvents/RunCard.jsx';
import { TaskEventsPanel } from './src/modules/taskEvents/TaskEventsPanel.jsx';
import {
  draftChanges, draftOf, endRun, eventPatchOf, extendRun, newEvent, newRun, nextOccurrence, skipRun, startRun, updateEvent
} from './src/modules/taskEvents/model.js';
import { ITEMS, RUNS, deleteTaskEvent, saveTaskEvent, startTaskRun } from './src/modules/taskEvents/store.js';
import { localInputOf, whenLabel } from './src/modules/taskEvents/labels.js';

let failed = 0;
const ok = (cond, name) => { if (!cond) { failed++; console.log('FAIL  ' + name); } else console.log('ok    ' + name); };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), `${name}  (${JSON.stringify(a)} vs ${JSON.stringify(b)})`);
// React separates adjacent text with <!-- -->; strip it before matching prose.
const render = el => renderToStaticMarkup(el).replace(/<!-- -->/g, '');
const has = (html, needle, name) => ok(html.includes(needle), name + (html.includes(needle) ? '' : `  — no "${needle}"`));
const hasNot = (html, needle, name) => ok(!html.includes(needle), name + (html.includes(needle) ? `  — found "${needle}"` : ''));
// the seg whose label is `label` is pressed
const pressed = (html, label) => new RegExp(`class="seg on" aria-pressed="true">${label}<`).test(html);
const noop = () => {};
const HOUR = 3600000;
const iso = ms => new Date(ms).toISOString();
const L = (y, mo, d, hh = 9, mi = 0) => new Date(y, mo - 1, d, hh, mi);

function device() {
  const data = new Map();
  const pending = new Map();
  return {
    data, pending,
    storage: {
      async get(k, d = null) { return data.has(k) ? JSON.parse(data.get(k)) : d; },
      async set(k, v) { data.set(k, JSON.stringify(v)); }
    },
    scheduler: {
      async permission() { return 'granted'; },
      async requestPermission() { return true; },
      async schedule(t) { pending.set(t.id, t); return t.id; },
      async cancel(id) { pending.delete(id); },
      async pending() { return [...pending.values()].map(t => ({ id: t.id, at: new Date(t.at), extra: t.extra || {} })); }
    },
    navigate() {}, refresh() {}, modules: []
  };
}

async function main() {
  const now = L(2026, 10, 5, 14, 20);
  const make = (schedule, extra = {}) => newEvent({ title: 'Books', schedule, defaultDuration: { value: 2, unit: 'hours' }, ...extra }, L(2026, 10, 1));
  // no zone: this device's clock, so the expected local times hold in any TZ the test runs in
  const rec = (every, n, anchor, time = '09:00') => ({ kind: 'recurring', every, n, anchor, time, startsOn: '2026-10-01' });

  // --- the editor, every toggle position ---------------------------------------
  {
    const fresh = render(h(EventEditor, { now, onSave: noop, onCancel: noop }));
    has(fresh, 'class="tev-editor"', 'editor: renders for a new event');
    ok(pressed(fresh, 'Recurring'), 'editor: new → Recurring');
    ok(pressed(fresh, 'Week'), 'editor: new → every week');
    ok(pressed(fresh, 'Monday'), 'editor: new → on Monday');
    ok(pressed(fresh, 'Hours'), 'editor: new → hours');
    has(fresh, 'value="1"', 'editor: every 1');
    has(fresh, '>Create<', 'editor: a new one is created, not saved');
    hasNot(fresh, 'Delete event', 'editor: nothing to delete yet');
    // Monday 5 Oct 14:20: the first Monday 09:00 still to come is the 12th —
    // shown before a title is typed, and the start date with it
    has(fresh, `Next: <strong>${whenLabel(L(2026, 10, 12, 9), now)}</strong>`, 'editor: new → the real next date, before any title');
    has(fresh, 'type="date" value="2026-10-12"', 'editor: new → starting on that day (shown = saved)');
    has(fresh, 'autofocus=""', 'editor: new → the title has the focus');

    const once = render(h(EventEditor, { event: make({ kind: 'once', at: iso(L(2026, 10, 9, 15, 30).getTime()) }), now, onSave: noop, onCancel: noop }));
    ok(pressed(once, 'Once'), 'editor: once → Once');
    has(once, 'type="datetime-local"', 'editor: once → a date and time');
    has(once, 'value="2026-10-09T15:30"', 'editor: once → its time, in local time');
    hasNot(once, 'Every how many', 'editor: once → no "every"');
    has(once, `Next: <strong>${whenLabel(L(2026, 10, 9, 15, 30), now)}</strong>`, 'editor: once → says when');

    for (const [every, label, words] of [['month', 'Months', ['First day', 'Last day']], ['week', 'Weeks', ['Monday', 'Sunday']]]) {
      for (const anchor of ['start', 'end']) {
        const html = render(h(EventEditor, { event: make(rec(every, 2, anchor)), now, onSave: noop, onCancel: noop }));
        ok(pressed(html, label), `editor: ${every}/${anchor} → ${label} (plural for 2)`);
        ok(pressed(html, anchor === 'start' ? words[0] : words[1]), `editor: ${every}/${anchor} → ${anchor === 'start' ? words[0] : words[1]}`);
        has(html, 'value="2"', `editor: ${every}/${anchor} → every 2`);
        has(html, 'role="group" aria-label="On"', `editor: ${every}/${anchor} → the first/last toggle is there`);
      }
    }
    const day = render(h(EventEditor, { event: make(rec('day', 3, 'end')), now, onSave: noop, onCancel: noop }));
    ok(pressed(day, 'Days'), 'editor: day → Days');
    hasNot(day, 'role="group" aria-label="On"', 'editor: day → no first/last toggle');
    has(day, 'value="3"', 'editor: day → every 3');
    const single = render(h(EventEditor, { event: make(rec('day', 1, 'start')), now, onSave: noop, onCancel: noop }));
    ok(pressed(single, 'Day'), 'editor: every 1 → singular "Day"');

    const days = render(h(EventEditor, { event: make(rec('week', 1, 'start'), { defaultDuration: { value: 3, unit: 'days' } }), now, onSave: noop, onCancel: noop }));
    ok(pressed(days, 'Days') && days.includes('aria-label="Runs for" value="3"'), 'editor: duration in days');

    const existing = render(h(EventEditor, { event: make(rec('month', 1, 'start')), now, onSave: noop, onCancel: noop, onDelete: noop }));
    has(existing, '>Save<', 'editor: an existing one is saved');
    has(existing, 'Delete event', 'editor: and can be deleted');
    has(existing, 'value="Books"', 'editor: with its title');
    // monthly on the 1st, set up on 1 Oct at 08:00: its 1 Oct 09:00 came round
    // (no run answered it), so the editor says so — as the list does
    const dueEv = newEvent({ title: 'Books', schedule: rec('month', 1, 'start'), defaultDuration: { value: 2, unit: 'hours' } }, L(2026, 10, 1, 8));
    const due = render(h(EventEditor, { event: dueEv, now, onSave: noop, onCancel: noop }));
    has(due, `Came round <strong>${whenLabel(L(2026, 10, 1, 9), now)}</strong> — ready to start`, 'editor: a due event says it is ready, not "next"');
    // (set up at 09:00 exactly, that 09:00 is not after it — the next is November)
    has(existing, `Next: <strong>${whenLabel(L(2026, 11, 1, 9), now)}</strong>`, 'editor: strictly after the moment it was set up');
    const answered = endRun(startRun(newRun(make(rec('month', 1, 'start')).id, L(2026, 10, 1, 9).toISOString(), {}, L(2026, 10, 1, 9).toISOString()), L(2026, 10, 1, 9, 5), { value: 2, unit: 'hours' }), L(2026, 10, 1, 10), 'manual', L(2026, 10, 1, 10));
    const ev1 = make(rec('month', 1, 'start'));
    const afterRun = render(h(EventEditor, { event: ev1, runs: [{ ...answered, eventId: ev1.id }], now, onSave: noop, onCancel: noop }));
    has(afterRun, `Next: <strong>${whenLabel(L(2026, 11, 1, 9), now)}</strong>`, 'editor: once answered, the next 1st');
    const running = render(h(EventEditor, { event: make(rec('month', 1, 'start')), now, running: true, onSave: noop, onCancel: noop, onDelete: noop }));
    ok(/<button class="btn tiny danger" disabled="">Delete event/.test(running), 'editor: no deleting while a run is going');
    has(running, 'Can’t delete while it’s running.', 'editor: …and says why');
    // a schedule set up in another zone says so, and offers this one
    const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const other = here === 'Pacific/Auckland' ? 'Europe/Zurich' : 'Pacific/Auckland';
    const away = render(h(EventEditor, { event: make({ ...rec('week', 1, 'start'), tz: other }), now, onSave: noop, onCancel: noop }));
    has(away, `At and Starting are ${other.split('/').pop()} time, where it was set up.`, 'editor: a schedule from another zone says whose time it is');
    has(away, ` ${here.split('/').pop().replace(/_/g, ' ')} time`, 'editor: …and names the zone of the answer line, which is this device\'s');
    has(away, `>Use ${here.split('/').pop().replace(/_/g, ' ')}</button>`, 'editor: …and offers this device\'s');
    hasNot(render(h(EventEditor, { event: make({ ...rec('week', 1, 'start'), tz: here }), now, onSave: noop, onCancel: noop })), 'tev-zone', 'editor: …and says nothing at home');
    const pastOnce = render(h(EventEditor, { event: make({ kind: 'once', at: iso(L(2026, 10, 2, 10).getTime()) }), now, onSave: noop, onCancel: noop }));
    hasNot(pastOnce, 'Pick a time that’s still ahead', 'editor: a past one-off is not an error before anything is changed');
  }

  // --- the list -------------------------------------------------------------------
  {
    const empty = render(h(EventList, { events: [], runs: [], now, onEdit: noop, onCreate: noop }));
    has(empty, 'class="empty-state"', 'list: the considered nothing');
    has(empty, '+ New task event', 'list: and the way in');

    const a = make(rec('day', 1, 'start'), { id: 'tev_a', title: 'Alpha' });
    const b = make(rec('week', 1, 'start'), { id: 'tev_b', title: 'Beta' });
    const c = make({ kind: 'once', at: iso(L(2026, 10, 1).getTime()) }, { id: 'tev_c', title: 'Gamma' });
    const dead = { ...make(rec('day', 1, 'start'), { id: 'tev_d', title: 'Deleted' }), deleted: true };
    const due = newRun('tev_a', iso(L(2026, 10, 5).getTime()), {}, iso(L(2026, 10, 5).getTime()));
    const going = startRun(newRun('tev_b', iso(L(2026, 10, 5).getTime()), {}, iso(L(2026, 10, 5).getTime())), L(2026, 10, 5, 13), { value: 2, unit: 'hours' });
    const html = render(h(EventList, { events: [a, b, c, dead], runs: [due, going], now, onEdit: noop, onCreate: noop }));
    eq((html.match(/class="tev-row /g) || []).length, 3, 'list: one row per live event');
    hasNot(html, 'Deleted', 'list: a deleted one is not listed');
    ok(html.indexOf('Alpha') < html.indexOf('Beta') && html.indexOf('Beta') < html.indexOf('Gamma'), 'list: by title');
    has(html, 'class="tev-state is-waiting">Ready<', 'list: a due announcement says so');
    has(html, `ready since ${whenLabel(L(2026, 10, 5, 9), now)}`, 'list: …and since when');
    has(html, 'class="tev-state is-running">Running<', 'list: a running one says so');
    has(html, `since ${whenLabel(L(2026, 10, 5, 13), now)} · then`, 'list: …since when, and what comes after');
    has(html, 'class="tev-row-when is-none">nothing ahead', 'list: a one-off in the past has nothing ahead');
    const future = make(rec('week', 1, 'end', '18:00'), { id: 'tev_f', title: 'Future' });
    const fhtml = render(h(EventList, { events: [future], runs: [newRun('tev_f', iso(L(2026, 10, 11, 18).getTime()), {}, iso(L(2026, 10, 4, 18).getTime()))], now, onEdit: noop, onCreate: noop }));
    has(fhtml, `next · ${whenLabel(L(2026, 10, 11, 18), now)}`, 'list: a waiting run still ahead shows its time');
    has(html, 'Daily · 09:00 · 2 h', 'list: schedule and duration in a line');
  }

  // --- the panel and the Calendar's third tab ----------------------------------------
  {
    const ev = make(rec('week', 1, 'end'), { id: 'tev_p', title: 'Plants' });
    const list = render(h(TaskEventsPanel, { events: [ev], runs: [], now, actions: {} }));
    has(list, 'Plants', 'panel: lists the events');
    // set up on Thursday 1 Oct; its first Sunday 09:00 is behind Monday's now —
    // storage holds no run yet, the preview reconcile works out that one is due
    has(list, 'class="tev-state is-waiting">Ready<', 'panel: reads the clock\'s decisions before anything is written');
    const gone = render(h(TaskEventsPanel, { events: [{ ...ev, deleted: true }], runs: [], now, initialEditing: 'tev_p', actions: {} }));
    has(gone, 'This event was deleted', 'panel: an event deleted under the editor says so');
    hasNot(gone, '>Create<', 'panel: …and never becomes a new one');
    const editing = render(h(TaskEventsPanel, { events: [ev], runs: [], now, initialEditing: 'tev_p', actions: {} }));
    has(editing, 'Edit task event', 'panel: opens the editor for one');
    has(editing, 'class="eyebrow tev-edit-h" tabindex="-1"', 'panel: …whose heading can take focus when the list goes');
    has(list, 'class="statusline tev-note tev-note-card" role="status" tabindex="-1"', 'panel: the feedback line is always there, and focus can land on it');
    has(list, 'class="tev-row is-waiting" data-event="tev_p"', 'panel: a row can be found again when the editor closes');
    has(list, 'class="eyebrow tev-list-h" tabindex="-1"', 'panel: …and so can the list');
    has(editing, 'value="Plants"', 'panel: …on that one');
    const creating = render(h(TaskEventsPanel, { events: [ev], runs: [], now, initialEditing: 'new', actions: {} }));
    has(creating, 'New task event', 'panel: and for a new one');

    const panel = h(TaskEventsPanel, { events: [ev], runs: [], now, actions: {} });
    const cal = render(h(CalendarView, { items: [], onPlanDay: noop, eventsTab: panel }));
    eq((cal.match(/class="tab( on)?"/g) || []).length, 3, 'calendar: three tabs with task events');
    has(cal, '>Events<', 'calendar: the third is Events');
    has(cal, 'class="cal-grid"', 'calendar: opens on the month as before');
    has(cal, '<div class="cal-events" hidden="">', 'calendar: the Events tab stays mounted, hidden (a draft survives a look at the month)');
    const onEvents = render(h(CalendarView, { items: [], onPlanDay: noop, eventsTab: panel, tab: 'events' }));
    has(onEvents, 'class="tab on" data-view="events" aria-pressed="true">Events<', 'calendar: can open on Events (and says which tab is on)');
    has(onEvents, 'Plants', 'calendar: …showing the panel');
    hasNot(onEvents, 'class="cal-grid"', 'calendar: …instead of the month');
    hasNot(onEvents, 'hidden=""', 'calendar: …not hidden');
    const banner = render(h(CalendarView, { items: [], onPlanDay: noop, eventsTab: panel, eventsNow: 'Plants running since 14:00' }));
    has(banner, 'class="alert-strip cal-now"><span>Plants running since 14:00</span><button class="btn tiny">Open</button>', 'calendar: a running event shows a way to its controls');
    hasNot(render(h(CalendarView, { items: [], onPlanDay: noop, eventsTab: panel })), 'cal-now', 'calendar: …and nothing when nothing is');
    const unknown = render(h(CalendarView, { items: [], onPlanDay: noop, tab: 'events' }));
    has(unknown, 'class="tab on" data-view="month" aria-pressed="true">Month<', 'calendar: a tab that doesn\'t exist is not opened');
    const plain = render(h(CalendarView, { items: [], onPlanDay: noop }));
    eq((plain.match(/class="tab( on)?"/g) || []).length, 2, 'calendar: without task events, the two tabs it had');
  }

  // --- run control (Phase 4) -----------------------------------------------------
  {
    const ann = L(2026, 10, 5, 9);
    const base = newRun('tev_r', iso(ann.getTime()), { title: 'Run' }, iso(ann.getTime()));
    const btns = html => (html.match(/<button[^>]*>([^<]*)<\/button>/g) || []).map(b => b.replace(/<[^>]+>/g, ''));

    const due = render(h(RunCard, { run: base, title: 'Bookkeeping', now }));
    has(due, `ready since ${whenLabel(ann, now)}`, 'card: a due run says since when');
    eq(btns(due), ['Start', 'Skip'], 'card: due → Start, Skip');
    has(due, 'role="group" aria-labelledby="tev-run-', 'card: a named group — its buttons say which event they act on');
    has(due, 'class="tev-run is-announced is-due"', 'card: …marked due');

    const ahead = render(h(RunCard, { run: newRun('tev_r', iso(L(2026, 10, 6, 9).getTime()), {}, iso(ann.getTime())), title: 'B', now }));
    eq(btns(ahead), ['Start early', 'Skip'], 'card: one still ahead → Start early, Skip');
    has(ahead, `comes round ${whenLabel(L(2026, 10, 6, 9), now)}`, 'card: …and when it comes round');

    const going = startRun(base, L(2026, 10, 5, 13), { value: 2, unit: 'hours' });
    const run = render(h(RunCard, { run: going, title: 'Bookkeeping', now }));
    has(run, `running since ${whenLabel(L(2026, 10, 5, 13), now)} · planned end ${whenLabel(L(2026, 10, 5, 15), now)}`, 'card: running → since when, planned end');
    eq(btns(run), ['End now', 'Extend'], 'card: running → End now, Extend');

    const ext = extendRun(going, L(2026, 10, 5, 14));
    const extHtml = render(h(RunCard, { run: ext, title: 'Bookkeeping', now }));
    has(extHtml, `running since ${whenLabel(L(2026, 10, 5, 13), now)} · extended, no planned end`, 'card: extended → since when, no plan');
    eq(btns(extHtml), ['End…'], 'card: extended → End… only (no extending twice)');
    has(extHtml, 'class="tev-run is-running is-extended"', 'card: …marked extended');

    const form = render(h(RunCard, { run: ext, title: 'Bookkeeping', now, initialEnding: true }));
    has(form, 'type="datetime-local"', 'end form: a date and time');
    has(form, `value="${localInputOf(now)}"`, 'end form: starts at now');
    has(form, `min="${localInputOf(L(2026, 10, 5, 13))}"`, 'end form: …can go back to the start');
    has(form, `max="${localInputOf(now)}"`, 'end form: …and no further ahead than now');
    has(form, 'so a forgotten stop doesn’t stretch the event', 'end form: says why the time is asked for');
    eq(btns(form), ['End then', 'Not yet'], 'end form: End then, Not yet');
    hasNot(form, 'disabled=""', 'end form: a valid time can be ended at');
    // the field follows the screen's clock until edited — a card on screen
    // since this morning must not offer this morning as "now"
    const later = new Date(now.getTime() + 3 * 3600000);
    has(render(h(RunCard, { run: ext, title: 'B', now: later, initialEnding: true })), `value="${localInputOf(later)}"`, 'end form: the default is now, as the clock moves');
    has(form, 'aria-describedby="tev-run-', 'end form: the field is tied to why the time is asked for');

    const early = render(h(RunCard, { run: ext, title: 'B', now, initialEnding: true, initialWhen: '2026-10-05T12:30' }));
    has(early, 'That’s before it started.', 'end form: a time before the start is refused');
    has(early, 'aria-invalid="true"', 'end form: …and the field says so');
    ok(/<button class="btn primary" disabled="">End then/.test(early), 'end form: …and End is disabled');
    const atStart = render(h(RunCard, { run: { ...ext, startedAt: new Date(L(2026, 10, 5, 13).getTime() + 30000).toISOString() }, title: 'B', now, initialEnding: true, initialWhen: '2026-10-05T13:00' }));
    hasNot(atStart, 'before it started', 'end form: the start\'s own minute means the start (seconds don\'t refuse it)');
    const ahead2 = render(h(RunCard, { run: ext, title: 'B', now, initialEnding: true, initialWhen: '2026-10-05T15:00' }));
    has(ahead2, 'That hasn’t happened yet.', 'end form: a time ahead is refused');

    // extended, outside the card: says so, and a next occurrence already
    // passed reads as owed, not as a time to come
    const evX = make(rec('day', 1, 'start'), { id: 'tev_x', title: 'Deep clean' });
    const extY = extendRun(startRun(newRun('tev_x', iso(L(2026, 10, 4, 9).getTime()), {}, iso(L(2026, 10, 4, 9).getTime())), L(2026, 10, 4, 9, 12), { value: 2, unit: 'hours' }), L(2026, 10, 4, 10));
    const lx = render(h(EventList, { events: [evX], runs: [extY], now, onEdit: noop, onCreate: noop }));
    has(lx, 'class="tev-state is-running">Extended<', 'list: an extended run says Extended');
    has(lx, '· extended · next one owed when it ends', 'list: …and that the next is owed, not a past clock time');

    // The repeated autumn hour (Europe: 25 Oct 2026, 02:00–02:59 twice).
    // Only meaningful where the clocks change then — checked in Zurich.
    if (Intl.DateTimeFormat().resolvedOptions().timeZone === 'Europe/Zurich') {
      const second = '2026-10-25T00:40:00.000Z';              // 02:40, the second pass (CET)
      const lateRun = extendRun(startRun(newRun('tev_r', second, {}, second), new Date(second), { value: 2, unit: 'hours' }), new Date('2026-10-25T00:50:00.000Z'));
      const nowFold = new Date('2026-10-25T00:55:00.000Z');    // 02:55, second pass
      const def = render(h(RunCard, { run: lateRun, title: 'F', now: nowFold, initialEnding: true }));
      hasNot(def, 'before it started', 'fold: the default (now, second pass) is not taken for the first pass');
      const typedFold = render(h(RunCard, { run: lateRun, title: 'F', now: nowFold, initialEnding: true, initialWhen: '2026-10-25T02:45' }));
      hasNot(typedFold, 'before it started', 'fold: 02:45 typed after a second-pass start means the second pass');
      // the spring gap: 28 Mar 2027, 02:00–02:59 never happened
      const spring = extendRun(startRun(newRun('tev_r', '2027-03-28T00:00:00.000Z', {}, '2027-03-28T00:00:00.000Z'), new Date('2027-03-28T00:00:00.000Z'), { value: 2, unit: 'hours' }), new Date('2027-03-28T00:30:00.000Z'));
      const gap = render(h(RunCard, { run: spring, title: 'S', now: new Date('2027-03-28T02:00:00.000Z'), initialEnding: true, initialWhen: '2027-03-28T02:30' }));
      has(gap, 'the clocks went forward over it', 'gap: a time the clocks skipped says so');
    }

    // the Now section and an event's own card
    const ev = make(rec('day', 1, 'start'), { id: 'tev_r', title: 'Run' });
    const ev2 = make(rec('week', 1, 'start'), { id: 'tev_s', title: 'Second' });
    const second = startRun(newRun('tev_s', iso(L(2026, 10, 5, 9).getTime()), {}, iso(L(2026, 10, 5, 9).getTime())), L(2026, 10, 5, 13), { value: 3, unit: 'hours' });
    const panel = render(h(TaskEventsPanel, { events: [ev, ev2], runs: [base, second], now, actions: {} }));
    has(panel, '<div class="eyebrow">Now<span class="eyebrow-count">2</span>', 'panel: Now holds what is going and waiting');
    ok(panel.indexOf('tev-run is-running') < panel.indexOf('tev-run is-announced'), 'panel: …going first');
    ok(panel.indexOf('class="tev-now"') < panel.indexOf('Task events'), 'panel: …above the list');
    // set up after this Monday's 09:00, so next Monday's is the one it owes
    const afterMonday = (id, title) => ({ ...newEvent({ title, schedule: rec('week', 1, 'start'), defaultDuration: { value: 2, unit: 'hours' } }, L(2026, 10, 5, 10)), id });
    has(render(h(TaskEventsPanel, { events: [ev], runs: [base], now, focus: { id: 'tev_r' }, actions: {} })), 'Edit task event', 'panel: a focus request opens the event');
    const quiet = render(h(TaskEventsPanel, { events: [afterMonday('tev_q', 'Quiet')], runs: [newRun('tev_q', iso(L(2026, 10, 12, 9).getTime()), {}, iso(ann.getTime()))], now, actions: {} }));
    hasNot(quiet, 'class="tev-now"', 'panel: nothing going or due → no Now section');
    const own = render(h(TaskEventsPanel, { events: [afterMonday('tev_s', 'Second')], runs: [newRun('tev_s', iso(L(2026, 10, 12, 9).getTime()), {}, iso(ann.getTime()))], now, initialEditing: 'tev_s', actions: {} }));
    has(own, '<div class="eyebrow">Coming up</div>', 'panel: the editor shows the event\'s own upcoming run');
    has(own, '>Start early<', 'panel: …which can be started early from the event');
    const ownRunning = render(h(TaskEventsPanel, { events: [ev2], runs: [second], now, initialEditing: 'tev_s', actions: {} }));
    has(ownRunning, '<div class="eyebrow">Going now</div>', 'panel: …or its run going');
    ok(/<button class="btn tiny danger" disabled="">Delete event/.test(ownRunning), 'panel: …and then it can\'t be deleted');
    const orphan = startRun(newRun('tev_gone', iso(L(2026, 10, 5, 9).getTime()), { title: 'Gone' }, iso(L(2026, 10, 5, 9).getTime())), L(2026, 10, 5, 13), { value: 3, unit: 'hours' });
    const withOrphan = render(h(TaskEventsPanel, { events: [], runs: [orphan], now, actions: {} }));
    has(withOrphan, '>Gone<', 'panel: a running run whose event is gone can still be ended');
  }

  // --- the calendar's history (Phase 5) ---------------------------------------------
  {
    // a planner task and task-event runs on the same days
    const { newItem } = await import('./src/modules/planner/model.js');
    const task = { ...newItem({ title: 'Dentist', date: '2026-10-05', start: '16:00', area: 'private' }), id: 'it_1' };
    const ev = make(rec('day', 1, 'start'), { id: 'tev_c', title: 'Workout' });
    const gone = make(rec('day', 1, 'start'), { id: 'tev_gone', title: 'Old mission' });
    const r = (id, d) => newRun(id === 'gone' ? 'tev_gone' : 'tev_c', iso(L(2026, 10, d, 9).getTime()), { id, title: id === 'gone' ? 'Old mission' : 'Workout' }, iso(L(2026, 10, d, 9).getTime()));
    const early = endRun(startRun(r('early', 1), L(2026, 10, 1, 9, 2), { value: 2, unit: 'hours' }), L(2026, 10, 1, 10, 15), 'manual', L(2026, 10, 1, 10, 15));
    const auto = startRun(r('auto', 2), L(2026, 10, 2, 9), { value: 1, unit: 'hours' });
    const typed = endRun(extendRun(startRun(r('typed', 3), L(2026, 10, 3, 9), { value: 1, unit: 'hours' }), L(2026, 10, 3, 9, 30)), L(2026, 10, 3, 12, 40), 'extended-manual', L(2026, 10, 4));
    const skippedR = skipRun(r('skip', 4), L(2026, 10, 4, 10));
    const going = startRun(r('going', 5), L(2026, 10, 5, 13), { value: 3, unit: 'hours' });
    const history = { ...endRun(startRun(r('gone', 2), L(2026, 10, 2, 7), { value: 1, unit: 'hours' }), L(2026, 10, 2, 7, 30), 'manual', L(2026, 10, 2, 7, 30)) };
    const runs = [early, auto, typed, skippedR, going, history];
    const events = [ev, { ...gone, deleted: true }];
    const cal = (props = {}) => render(h(CalendarView, { items: [task], runs, events, now, todayKey: '2026-10-05', onPlanDay: noop, onOpenEvent: noop, ...props }));

    const month = cal();
    has(month, 'aria-label="2026-10-01: 0 entries, 1 task event run"', 'calendar: a run marks its day');
    ok(/aria-label="2026-10-05: 1 entry, 1 task event run"[^>]*>.*?class="cal-dot".*?class="cal-ring is-running"/.test(month), 'calendar: a task is a dot, a run a ring — on the same day (green while it runs)');
    eq((month.match(/class="cal-ring /g) || []).length, 6, 'calendar: one ring per run day this month (five days, two on the 2nd)');
    has(month, '1 on 1 day · 1 open · 5 runs', 'calendar: the month counts the runs that ran (not the skipped one) beside its tasks');
    has(render(h(CalendarView, { items: [], runs: [], events: [], now, todayKey: '2026-10-05', onPlanDay: noop })), 'nothing dated', 'calendar: …and an empty month still says nothing is dated');

    // the selected day's agenda: today — the task and the run going
    // since the calendar's own entries (2026-11): a day is ONE timeline —
    // runs no longer sit under an eyebrow of their own, they take their place
    // by the clock beside the tasks (and the entries)
    ok(/class="cal-agenda">.*?<ul class="list cal-entries">(?:(?!<\/ul>).)*class="cal-run is-running"(?:(?!<\/ul>).)*class="cal-entry"/.test(month),
      'agenda: runs and tasks in one timeline, by the clock (the run at 13:00 before the 16:00 task)');
    hasNot(month, 'cal-runs-h', 'agenda: …with no separate runs section');
    has(month, 'class="cal-run is-running"', 'agenda: the running run, as a run row');
    has(month, 'since 13:00\u00a0· planned end 16:00', 'agenda: its span so far and its plan (no line starts with its dot)');
    has(month, 'class="cal-entry"', 'agenda: and the planner task, as a task row');
    has(month, '<span class="eyebrow-count">1 entry · 1 run</span>', 'agenda: both counted, each as what it is');

    // every way of ending is readable in the agenda
    const dayOf = d => cal({ day: `2026-10-0${d}` });
    has(dayOf(1), '→', 'agenda: an ended run shows its span');
    has(dayOf(1), '09:02 → 10:15\u00a0· ended early', 'agenda: …ended early by hand');
    has(dayOf(1), '<span class="eyebrow-count">1 run</span>', 'agenda: a day with only a run doesn\'t claim an entry');
    has(dayOf(2), '· ran its plan', 'agenda: …ran its plan (auto, worked out though never written down)');
    has(dayOf(3), '· extended · end set by hand', 'agenda: …extended, end set by hand');
    has(dayOf(4), 'came round', 'agenda: a skipped one');
    has(dayOf(4), 'class="cal-run is-skipped"', 'agenda: …marked skipped');
    has(dayOf(2), '<div class="cal-run is-ended end-manual is-gone">', 'agenda: history of a deleted event stays — not tappable');
    has(dayOf(2), '· ended early\u00a0· event deleted', 'agenda: …and says why it leads nowhere');
    has(dayOf(2), 'Old mission', 'agenda: …under the title it had');
    ok(/<button class="cal-run is-ended end-auto">/.test(dayOf(2)), 'agenda: a run of a live event opens it');
    hasNot(dayOf(4), 'Nothing lands on this day', 'agenda: a day with only runs is not empty');

    // a run over midnight, seen on the day it started and the day it ended:
    // the other day is named, never "yesterday" from today
    const night = endRun(extendRun(startRun(r('night', 2), L(2026, 10, 2, 22), { value: 2, unit: 'hours' }), L(2026, 10, 2, 23)), L(2026, 10, 3, 1, 30), 'extended-manual', L(2026, 10, 4));
    const nightCal = d => render(h(CalendarView, { items: [], runs: [night], events, now, todayKey: '2026-10-05', onPlanDay: noop, day: d }));
    const sat = L(2026, 10, 3, 1, 30).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
    has(nightCal('2026-10-02'), `22:00 → ${sat} 01:30`, 'agenda: a span over midnight names the next day');
    hasNot(nightCal('2026-10-02'), 'yesterday', 'agenda: …never relative to today');
    ok(/class="cal-when">…<\/span>/.test(nightCal('2026-10-03')), 'agenda: …and the next day shows it carried in');

    // a still-running run of a deleted event leads to Now; a skip ahead says so
    const orphanGoing = startRun(newRun('tev_gone', iso(L(2026, 10, 5, 9).getTime()), { id: 'og', title: 'Old mission' }, iso(L(2026, 10, 5, 9).getTime())), L(2026, 10, 5, 12), { value: 1, unit: 'days' });
    ok(/<button class="cal-run is-running is-gone">/.test(cal({ runs: [orphanGoing] })), 'agenda: a run still going whose event is gone can still be reached');
    const skipAhead = skipRun(newRun('tev_c', iso(L(2026, 10, 9, 9).getTime()), { id: 'sa' }, iso(L(2026, 10, 5).getTime())), L(2026, 10, 5, 12));
    has(cal({ runs: [skipAhead], day: '2026-10-09' }), 'skipped ahead of time', 'agenda: a skip in advance is not "came round"');

    // a waiting announcement from an earlier day shows today too
    const waitingOld = newRun('tev_c', iso(L(2026, 10, 3, 9).getTime()), { id: 'wo' }, iso(L(2026, 10, 3, 9).getTime()));
    has(cal({ runs: [waitingOld] }), 'class="cal-run is-waiting"', 'agenda: waiting since Saturday is on today');

    // four marks at most in a cell: a full day of tasks keeps room for a ring
    const busy = [0, 1, 2, 3, 4].map(i => ({ ...newItem({ title: 'T' + i, date: '2026-10-07', start: `1${i}:00`, area: 'business' }), id: 'b' + i }));
    const twoRuns = [r('x1', 7), r('x2', 7)].map((x, i) => startRun(x, L(2026, 10, 7, 9 + i), { value: 1, unit: 'hours' }));
    const full = cal({ items: busy, runs: twoRuns });
    const cell = full.match(/aria-label="2026-10-07[^"]*"[^>]*>.*?<\/button>/)[0];
    eq([(cell.match(/class="cal-dot"/g) || []).length, (cell.match(/class="cal-ring/g) || []).length], [3, 1], 'month: three dots and a ring — four marks in all');
    has(cell, '+3', 'month: …the rest counted (two tasks, one run)');

    // the week
    const lastWeek = cal({ initialView: 'week', day: '2026-10-01' });   // Mon 28 Sep – Sun 4 Oct
    eq((lastWeek.match(/class="cal-run /g) || []).length, 5 + 1, 'week: every run of the week in its day, and the selected day\'s agenda');
    const thisWeek = cal({ initialView: 'week' });
    has(thisWeek, 'class="cal-entry"', 'week: runs sit beside the task');
    ok(/class="cal-wlist">.*?class="cal-run is-running".*?class="cal-entry"/.test(thisWeek), 'week: …in the order of the day (the run at 13:00 before the 16:00 task)');
  }

  // --- what the editor saves ----------------------------------------------------------
  {
    const D = device();
    // every field the editor has, through the draft → patch → store path
    const draft = { ...draftOf(null, new Date()), title: 'Bookkeeping', every: 'month', n: '2', anchor: 'end', time: '18:00', value: '3', unit: 'days' };
    const created = await saveTaskEvent(D, null, eventPatchOf(draft));
    ok(created.ok, 'save: a new event');
    const [stored] = await D.storage.get(ITEMS);
    eq([stored.title, stored.schedule.every, stored.schedule.n, stored.schedule.anchor, stored.schedule.time, stored.defaultDuration],
      ['Bookkeeping', 'month', 2, 'end', '18:00', { value: 3, unit: 'days' }], 'save: every field persists in taskEvents.items');
    ok(stored.schedule.startsOn && stored.schedule.tz, 'save: with its phase and zone filled in');
    const runs = await D.storage.get(RUNS);
    eq(runs.length, 1, 'save: the first announcement is made');
    eq(runs[0].announcedAt, nextOccurrence(stored.schedule, stored.createdAt), 'save: …at the next occurrence');
    ok([...D.pending.values()].some(t => t.extra.taskEvent === 'announce'), 'save: …with its alarm');

    // edit: every 2 → every 1, end → start, days → hours
    const edited = await saveTaskEvent(D, stored.id, eventPatchOf({ ...draftOf(stored, new Date()), n: '1', anchor: 'start', unit: 'hours', value: '1.5' }));
    ok(edited.ok, 'save: an edit');
    const [after] = await D.storage.get(ITEMS);
    eq([after.schedule.n, after.schedule.anchor, after.defaultDuration], [1, 'start', { value: 1.5, unit: 'hours' }], 'save: the toggles persist');
    eq(after.schedule.startsOn, stored.schedule.startsOn, 'save: the phase is kept');
    const open = (await D.storage.get(RUNS)).filter(r => !r.deleted && !r.endedAt);
    eq(open.map(r => r.announcedAt), [nextOccurrence(after.schedule, after.fieldAt.schedule)], 'save: the waiting announcement follows the new schedule');
    const untouched = await saveTaskEvent(D, stored.id, draftChanges(draftOf(after, new Date()), draftOf(after, new Date())));
    ok(untouched.ok && !untouched.changed, 'save: an unchanged save writes nothing');

    // The editor opened; meanwhile the other device renamed it (synced in).
    const opened = draftOf(after, new Date());
    const [cur] = await D.storage.get(ITEMS);
    await D.storage.set(ITEMS, [updateEvent(cur, { title: 'Renamed elsewhere' }, new Date(Date.now() + 1000), 'other')]);
    await new Promise(r => setTimeout(r, 5));
    const mine = await saveTaskEvent(D, stored.id, draftChanges(opened, { ...opened, value: '2' }), new Date(Date.now() + 2000));
    const [both] = await D.storage.get(ITEMS);
    ok(mine.ok, 'save: an edit while the other device renamed it');
    eq([both.title, both.defaultDuration], ['Renamed elsewhere', { value: 2, unit: 'hours' }], 'save: …keeps their rename and my duration');

    // delete: refused while running, then allowed; history stays
    await startTaskRun(D, open[0].id);
    const refused = await deleteTaskEvent(D, stored.id);
    eq([refused.ok, refused.code], [false, 'running'], 'delete: refused while a run is going');
    const D2 = device();
    await saveTaskEvent(D2, null, eventPatchOf({ ...draft, title: 'Gone' }));
    const [gone] = await D2.storage.get(ITEMS);
    ok((await deleteTaskEvent(D2, gone.id)).ok, 'delete: a definition with nothing running');
    const [tomb] = await D2.storage.get(ITEMS);
    eq([tomb.deleted, !!tomb.deletedAt], [true, true], 'delete: a tombstone, not a removal');
    eq((await D2.storage.get(RUNS)).filter(r => !r.deleted).length, 0, 'delete: its waiting announcement goes');
    eq(D2.pending.size, 0, 'delete: …and its alarm');
  }

  console.log(failed ? `\n${failed} FAILED` : '\nall passed');
  process.exit(failed ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
