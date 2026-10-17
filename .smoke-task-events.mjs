// Task Events through the skeleton's eyes: the sync collections, the store's
// one write path with its alarms, the Calendar's hooks (alerts / summary /
// reconcile), and the dashboard's alert strip rendered to markup.
//
// Run from the repo root (CJS bundle: react-dom/server's dynamic require
// dies in an ESM one; every @capacitor/* plugin aliased to the stub):
//   npx esbuild .smoke-task-events.mjs --bundle --platform=node --format=cjs \
//     --jsx=automatic --loader:.js=jsx --loader:.json=json \
//     --alias:@capacitor/preferences=./.smoke-capacitor.mjs \
//     --alias:@capacitor/local-notifications=./.smoke-capacitor.mjs \
//     --alias:@capacitor/core=./.smoke-capacitor.mjs \
//     --alias:@capacitor/filesystem=./.smoke-capacitor.mjs \
//     --alias:@capacitor/share=./.smoke-capacitor.mjs \
//     --outfile=/tmp/smoke-task-events.cjs && node /tmp/smoke-task-events.cjs
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import calendar from './src/modules/calendar/index.jsx';
import { AlertStrip } from './src/components/Dashboard.jsx';
import { COLLECTIONS } from './src/services/sync.js';
import {
  endRun, extendRun, mergeRuns, newEvent, newRun, startRun, statusOf
} from './src/modules/taskEvents/model.js';
import {
  ALARMS, ITEMS, RECENT, RUNS, endTaskRun, extendTaskRun, reconcileTaskEvents, skipTaskRun, startTaskRun
} from './src/modules/taskEvents/store.js';

let failed = 0;
const ok = (cond, name) => { if (!cond) { failed++; console.log('FAIL  ' + name); } else console.log('ok    ' + name); };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), `${name}  (${JSON.stringify(a)} vs ${JSON.stringify(b)})`);
const stable = x => Array.isArray(x)
  ? '[' + x.map(stable).join(',') + ']'
  : x && typeof x === 'object'
    ? '{' + Object.keys(x).sort().map(k => JSON.stringify(k) + ':' + stable(x[k])).join(',') + '}'
    : JSON.stringify(x === undefined ? null : x);
const byId = l => [...l].sort((a, b) => (a.id < b.id ? -1 : 1));
const strip = html => html.replace(/<!-- -->/g, '');

// A device: its own storage and its own alarm queue.
function device(name) {
  const data = new Map();
  const pending = new Map();
  const log = [];
  return {
    name, data, pending, log,
    storage: {
      async get(k, d = null) { return data.has(k) ? JSON.parse(data.get(k)) : d; },
      async set(k, v) { data.set(k, JSON.stringify(v)); }
    },
    scheduler: {
      async permission() { return 'granted'; },
      async requestPermission() { return true; },
      async schedule(t) { pending.set(t.id, t); log.push(['schedule', t]); return t.id; },
      async cancel(id) { pending.delete(id); log.push(['cancel', id]); },
      // what is still to fire, as the real scheduler reports it
      async pending() {
        const now = Date.now();
        return [...pending.values()].filter(t => new Date(t.at).getTime() > now)
          .map(t => ({ id: t.id, at: new Date(t.at), extra: t.extra || {} }));
      }
    },
    navigate() {}, refresh() {}, modules: []
  };
}
const HOUR = 3600000;
const iso = ms => new Date(ms).toISOString();

async function main() {
  const NOW = Date.now();

  // --- the collections sync carries ------------------------------------------
  {
    const keys = COLLECTIONS.map(c => c.key);
    ok(keys.includes('taskEvents.items'), 'taskEvents.items is a synced collection');
    ok(keys.includes('taskEvents.runs'), 'taskEvents.runs is a synced collection');
    ok(!keys.includes('taskEvents.alarms'), 'the alarm book stays on the device');
    for (const k of ['planner.items', 'notes.items', 'vocab.learned', 'vocab.stats']) {
      ok(keys.includes(k), `${k} is still synced`);
    }
    // Habits left with its module (2026-10): its collection must not linger.
    ok(!keys.includes('habits.items'), 'habits.items is no longer synced');
    const items = COLLECTIONS.find(c => c.key === 'taskEvents.items');
    const runsRule = COLLECTIONS.find(c => c.key === 'taskEvents.runs');
    eq(items.empty, [], 'items start empty');
    eq(runsRule.empty, [], 'runs start empty');

    const ev = newEvent({ title: 'Books' }, iso(NOW - 48 * HOUR));
    const a = [{ ...ev, title: 'Books!', fieldAt: { ...ev.fieldAt, title: iso(NOW - HOUR) }, updatedAt: iso(NOW - HOUR), mystery: 1 }];
    const b = [{ ...ev, defaultDuration: { value: 3, unit: 'days' }, fieldAt: { ...ev.fieldAt, defaultDuration: iso(NOW - 2 * HOUR) }, updatedAt: iso(NOW - 2 * HOUR) }];
    const ab = items.merge(a, b);
    const ba = items.merge(b, a);
    eq(stable(byId(ab)), stable(byId(ba)), 'items: both directions converge');
    eq(stable(byId(items.merge(ab, b))), stable(byId(ab)), 'items: idempotent');
    eq([ab[0].title, ab[0].defaultDuration.value, ab[0].mystery], ['Books!', 3, 1], 'items: per-field edits and unknown fields kept');
    const old = { ...ev, id: 'tev_old', deleted: true, deletedAt: iso(NOW - 400 * 86400000) };
    eq(items.merge([old], []).length, 0, 'items: an ancient tombstone is purged');

    const r = newRun(ev.id, iso(NOW - 5 * HOUR), { title: 'Books' }, iso(NOW - 5 * HOUR));
    const started = startRun(r, iso(NOW - 4 * HOUR), { value: 1, unit: 'hours' });
    const ended = endRun(started, iso(NOW - 3.5 * HOUR), 'manual', iso(NOW - 3.5 * HOUR));
    const r1 = runsRule.merge([ended], [started]);
    const r2 = runsRule.merge([started], [ended]);
    eq(stable(byId(r1)), stable(byId(r2)), 'runs: both directions converge');
    eq(r1[0].endedAt, iso(NOW - 3.5 * HOUR), 'runs: the ended copy stays ended');
    eq(stable(byId(runsRule.merge(r1, [started]))), stable(byId(r1)), 'runs: idempotent');
  }

  // --- two devices reconcile the same overdue run independently ----------------
  {
    const A = device('A');
    const B = device('B');
    const created = iso(NOW - 30 * 86400000);
    const ev = newEvent({
      title: 'Workout',
      defaultDuration: { value: 2, unit: 'hours' },
      schedule: { kind: 'recurring', every: 'day', n: 1, anchor: 'start', time: '07:00', startsOn: created.slice(0, 10) }
    }, created);
    // announced 3 days ago, started then, never ended; the app was closed since
    const ann = new Date(NOW - 3 * 86400000); ann.setHours(7, 0, 0, 0);
    const run = startRun(newRun(ev.id, ann.toISOString(), { title: 'Workout' }, ann.toISOString()), iso(ann.getTime() + 5 * 60000), ev.defaultDuration);
    for (const d of [A, B]) {
      await d.storage.set(ITEMS, [ev]);
      await d.storage.set(RUNS, [run]);
    }
    ok(await reconcileTaskEvents(A, new Date(NOW)), 'A: reconcile reports a change');
    ok(await reconcileTaskEvents(B, new Date(NOW + 7 * 60000)), 'B: reconcile (minutes later) reports a change');
    ok(!(await reconcileTaskEvents(A, new Date(NOW + 60000))), 'A: a second reconcile changes nothing');

    const ra = await A.storage.get(RUNS);
    const rb = await B.storage.get(RUNS);
    const endedA = ra.find(r => r.id === run.id);
    eq(endedA.endedAt, run.plannedEnd, 'the overdue run ended AT its planned end (not now)');
    eq(endedA.endReason, 'auto', 'reason auto');
    const nextA = ra.filter(r => r.id !== run.id);
    eq(nextA.length, 1, 'exactly one follow-up announced');
    ok(nextA[0].announcedAt > run.startedAt, 'the follow-up comes after the run it follows');
    eq(byId(ra).map(r => r.id), byId(rb).map(r => r.id), 'both devices made the same follow-up id');

    const rule = COLLECTIONS.find(c => c.key === 'taskEvents.runs').merge;
    const ab = rule(ra, rb);
    const ba = rule(rb, ra);
    eq(stable(byId(ab)), stable(byId(ba)), 'sync of the two devices converges both ways');
    eq(ab.filter(r => !r.deleted && !r.endedAt).length, 1, 'one open run after sync — no duplicate');
    eq(ab.find(r => r.id === run.id).endedAt, run.plannedEnd, 'and the end is still the planned one');
  }

  // --- alerts, the strip, and Start ------------------------------------------------
  {
    const D = device('D');
    const created = iso(NOW - 10 * 86400000);
    const ev = newEvent({
      title: 'Bookkeeping',
      defaultDuration: { value: 90, unit: 'hours' },
      schedule: { kind: 'once', at: iso(NOW - 2 * HOUR) }
    }, created);
    const waiting = newRun(ev.id, iso(NOW - 2 * HOUR), { title: 'Bookkeeping' }, created);
    await D.storage.set(ITEMS, [ev]);
    await D.storage.set(RUNS, [waiting]);

    eq(typeof calendar.alerts, 'function', 'the calendar module offers alerts');
    eq(typeof calendar.reconcile, 'function', 'and a reconcile hook');
    const alerts = await calendar.alerts(D);
    eq(alerts.length, 1, 'one alert for the due announcement');
    eq(alerts[0].label, 'Start Bookkeeping?', 'labelled as a question');
    eq(alerts[0].action, 'Start', 'with a Start button');

    const html = strip(renderToStaticMarkup(h(AlertStrip, { alert: { ...alerts[0], moduleId: 'calendar', accent: '#B5657A' }, busy: false, onRun: () => {} })));
    ok(html.includes('Start Bookkeeping?'), 'the strip renders the question');
    ok(/<button[^>]*class="btn tiny"[^>]*>Start<\/button>/.test(html), 'and a Start button');
    ok(html.includes('--accent:#B5657A'), 'in the module accent');
    const busy = strip(renderToStaticMarkup(h(AlertStrip, { alert: alerts[0], busy: true, onRun: () => {} })));
    ok(/disabled=""/.test(busy) && busy.includes('>…<'), 'busy: disabled with an ellipsis');

    // one that has waited since an earlier day says since when — "ready", the
    // word the Events tab and the Calendar use for the same state
    const E = device('E');
    const old = newEvent({ title: 'Taxes', schedule: { kind: 'once', at: iso(NOW - 3 * 86400000) } }, created);
    await E.storage.set(ITEMS, [old]);
    await E.storage.set(RUNS, [newRun(old.id, iso(NOW - 3 * 86400000), { title: 'Taxes' }, created)]);
    ok(/^Start Taxes\? Ready since .+\.$/.test((await calendar.alerts(E))[0].label), 'a late prompt says it has been ready since then');

    const res = await alerts[0].run(D);
    ok(res && /^Bookkeeping started — planned end /.test(res.message), `the alert returns a message (${res && res.message})`);
    const after = (await D.storage.get(RUNS)).find(r => r.id === waiting.id);
    eq(statusOf(after, new Date()), 'running', 'the run is running');
    ok(Math.abs(Date.parse(after.startedAt) - Date.now()) < 5000, 'startedAt is the moment Start was pressed');
    const endAlarm = [...D.pending.values()].find(t => t.extra && t.extra.taskEvent === 'end');
    ok(endAlarm, 'an auto-end alarm was set');
    eq(endAlarm && new Date(endAlarm.at).toISOString(), after.plannedEnd, 'at the planned end');
    eq(endAlarm && endAlarm.extra.module, 'calendar', 'attributed to the calendar on the spine');
    ok(endAlarm && endAlarm.largeBody && endAlarm.summaryText, 'with an expandable body');
    eq((await calendar.alerts(D)).length, 0, 'the alert is gone once started');
    const again = await alerts[0].run(D);
    eq(again.message, 'Bookkeeping was already started.', 'a second tap says so instead of failing silently');

    const lines = await calendar.summary(D);
    ok(lines.some(l => /Bookkeeping running since \d/.test(l)), `the tile says it is running, and since when (${lines.join(' | ')})`);

    // Extend: the auto-end alarm is withdrawn.
    const ext = await extendTaskRun(D, waiting.id);
    ok(ext.ok, 'extend works');
    ok(![...D.pending.values()].some(t => t.extra && t.extra.taskEvent === 'end'), 'extending cancels the auto-end alarm');
    const book = await D.storage.get(ALARMS);
    eq(Object.keys(book).length, 0, 'and the alarm book is empty');

    // End by hand, with a time — refused before the start, accepted after.
    const tooEarly = await endTaskRun(D, waiting.id, { when: iso(Date.parse(after.startedAt) - 60000) });
    eq([tooEarly.ok, tooEarly.code], [false, 'before-start'], 'an end before the start is refused');
    const done = await endTaskRun(D, waiting.id, { when: after.startedAt });
    ok(done.ok, 'an end at/after the start is accepted');
    const fin = (await D.storage.get(RUNS)).find(r => r.id === waiting.id);
    eq([fin.endReason, fin.endedAt], ['extended-manual', after.startedAt], 'recorded as extended-manual at the typed time');
    eq((await D.storage.get(RUNS)).filter(r => !r.deleted && !r.endedAt).length, 0, 'a one-off announces nothing after it');
  }

  // --- announcement alarms, skip, and the follow-up --------------------------------
  {
    const E = device('E');
    // Created now: its first Sunday 18:00 is always still ahead, in any zone
    // and on any day this runs. (An event created before an occurrence that
    // has since passed would rightly have that one due already.)
    const created = iso(NOW);
    const ev = newEvent({
      title: 'Plants',
      defaultDuration: { value: 30 / 60, unit: 'hours' },
      schedule: { kind: 'recurring', every: 'week', n: 1, anchor: 'end', time: '18:00' }
    }, created);
    await E.storage.set(ITEMS, [ev]);
    await E.storage.set(RUNS, []);
    ok(await calendar.reconcile(E), 'a fresh definition gets its first announcement');
    const [first] = await E.storage.get(RUNS);
    ok(first && Date.parse(first.announcedAt) > NOW && new Date(first.announcedAt).getDay() === 0, 'on the coming Sunday');
    const ann = [...E.pending.values()].find(t => t.extra && t.extra.taskEvent === 'announce');
    ok(ann, 'an announcement alarm was set');
    eq(ann && ann.body, 'Plants can be started now', 'the body names the event');
    ok(ann && ann.largeBody.includes('30 min') && ann.summaryText === 'Weekly · Sunday · 18:00', `expandable text (${ann && ann.summaryText})`);
    ok(!(await calendar.reconcile(E)), 'reconciling again schedules nothing twice');
    eq([...E.pending.values()].length, 1, 'still exactly one alarm queued');

    const skipped = await skipTaskRun(E, first.id);
    ok(skipped.ok, 'skip works');
    ok(![...E.pending.values()].some(t => t.extra.runId === first.id), 'its announcement alarm is withdrawn');
    const runs = await E.storage.get(RUNS);
    const next = runs.find(r => r.id !== first.id && !r.deleted);
    ok(next && new Date(next.announcedAt).getDay() === 0
      && Math.round((Date.parse(next.announcedAt) - Date.parse(first.announcedAt)) / 86400000) === 7, 'the next Sunday is announced');
    ok([...E.pending.values()].some(t => t.extra.runId === next.id), 'with its own alarm');
  }

  // --- a reconcile and a Start racing ---------------------------------------------
  {
    const F = device('F');
    const created = iso(NOW - 86400000);
    const ev = newEvent({ title: 'Race', schedule: { kind: 'once', at: iso(NOW - HOUR) } }, created);
    const waiting = newRun(ev.id, iso(NOW - HOUR), { title: 'Race' }, created);
    await F.storage.set(ITEMS, [ev]);
    await F.storage.set(RUNS, [waiting]);
    await Promise.all([reconcileTaskEvents(F), startTaskRun(F, waiting.id), reconcileTaskEvents(F)]);
    const r = (await F.storage.get(RUNS)).find(x => x.id === waiting.id);
    ok(r.startedAt, 'the start survives reconciles running around it');
  }

  // --- a tap inside sync's read-merge-write is not lost --------------------------
  {
    const G = device('G');
    const created = iso(NOW - 86400000);
    const ev = newEvent({ title: 'Sync race', schedule: { kind: 'once', at: iso(NOW - HOUR) } }, created);
    const waiting = newRun(ev.id, iso(NOW - HOUR), { title: 'Sync race' }, created);
    await G.storage.set(ITEMS, [ev]);
    await G.storage.set(RUNS, [waiting]);
    await reconcileTaskEvents(G);
    // sync reads…
    const rule = COLLECTIONS.find(c => c.key === 'taskEvents.runs').merge;
    const read = await G.storage.get(RUNS);
    // …the person taps Start…
    ok((await startTaskRun(G, waiting.id)).ok, 'race: Start went through');
    // …and sync writes back what it read, merged with a remote that hasn't seen it
    await G.storage.set(RUNS, rule(read, []));
    ok(!(await G.storage.get(RUNS)).find(r => r.id === waiting.id).startedAt, 'race: (the sync write did clobber the start)');
    ok(await reconcileTaskEvents(G), 'race: the next reconcile writes something');
    ok((await G.storage.get(RUNS)).find(r => r.id === waiting.id).startedAt, 'race: …the start, folded back in');
    ok([...G.pending.values()].some(t => t.extra.taskEvent === 'end'), 'race: and its auto-end alarm is still set');
  }

  // --- the OS queue emptied under the book (exact alarms off, a restore) ----------
  {
    const H = device('H');
    const ev = newEvent({ title: 'Queue', schedule: { kind: 'once', at: iso(NOW + 5 * HOUR) } }, iso(NOW));
    await H.storage.set(ITEMS, [ev]);
    await reconcileTaskEvents(H);
    eq(H.pending.size, 1, 'queue: the announcement is set');
    H.pending.clear();                               // the OS forgot it
    await reconcileTaskEvents(H);
    eq(H.pending.size, 1, 'queue: the next reconcile sets it again');
    const stray = { id: 424242, title: 'old', body: 'old', at: new Date(NOW + 9 * HOUR), extra: { module: 'calendar', taskEvent: 'announce' } };
    H.pending.set(stray.id, stray);
    await reconcileTaskEvents(H);
    ok(!H.pending.has(stray.id) && H.pending.size === 1, 'queue: a stray task-event alarm the book doesn\'t know is cancelled');
  }

  // --- an announcement coming due writes nothing, yet the prompt appears ---------
  {
    const K = device('K');
    const soon = Date.now() + 1500;
    const ev = newEvent({ title: 'Soon', schedule: { kind: 'once', at: iso(soon) } }, iso(Date.now()));
    await K.storage.set(ITEMS, [ev]);
    await reconcileTaskEvents(K);
    eq((await calendar.alerts(K)).length, 0, 'due: nothing to start yet');
    await new Promise(r => setTimeout(r, 1700));
    ok(!(await calendar.reconcile(K)), 'due: when it comes due, reconcile has nothing to write');
    eq((await calendar.alerts(K)).map(a => a.label), ['Start Soon?'], 'due: …and the prompt is there for the dashboard\'s next look');
  }

  // --- a restore after the last edit is not overwritten by the session's memory --
  {
    const R = device('R');
    const older = { [ITEMS]: [], [RUNS]: [] };       // the backup: no task events
    const saved = RECENT.ms;
    RECENT.ms = 50;                                  // the window, shortened for the test
    const ev = newEvent({ title: 'After the backup', schedule: { kind: 'once', at: iso(NOW + 5 * HOUR) } }, iso(NOW));
    await R.storage.set(ITEMS, [ev]);
    await reconcileTaskEvents(R);                     // writes the announcement
    await new Promise(r => setTimeout(r, 120));
    for (const [k, v] of Object.entries(older)) await R.storage.set(k, v);   // restoreBackup
    await reconcileTaskEvents(R);                     // a tick inside the reload window
    RECENT.ms = saved;
    eq([(await R.storage.get(ITEMS)).length, (await R.storage.get(RUNS)).length], [0, 0], 'restore: nothing from before it comes back');

    // an announcement whose definition is gone altogether prompts nothing
    const orphan = newRun('tev_gone', iso(NOW - HOUR), { title: 'Gone' }, iso(NOW - HOUR));
    await R.storage.set(RUNS, [orphan]);
    eq((await calendar.alerts(R)).length, 0, 'orphan: no prompt for a run without a definition');
  }

  // --- a pass held up while its alarm went off doesn't send it twice -------------
  {
    const S = device('S');
    const at = Date.now() + 1200;
    const ev = newEvent({ title: 'Held up', schedule: { kind: 'once', at: iso(at) } }, iso(Date.now()));
    await S.storage.set(ITEMS, [ev]);
    await reconcileTaskEvents(S);
    const [alarm] = [...S.pending.values()];
    ok(alarm, 'held up: the announcement is queued');
    await new Promise(r => setTimeout(r, 1500));     // it fires (the fake queue drops it as delivered)
    const before = S.log.length;
    await reconcileTaskEvents(S, new Date(at - 10000));   // a pass that was asked to run before it fired
    const after = S.log.slice(before);
    ok(!after.some(([k, x]) => (k === 'cancel' && x === alarm.id) || k === 'schedule'), `held up: no cancel of the delivered one, no second send (${JSON.stringify(after.map(e => e[0]))})`);
  }

  console.log(failed ? `\n${failed} FAILED` : '\nall passed');
  process.exit(failed ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
