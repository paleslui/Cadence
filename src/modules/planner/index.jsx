// modules/planner/index.jsx — the Planner module: what you are going to do, and
// when in the day you are going to do it. Tasks (PARA areas + ABCDE) are the
// *what*, the daily plan (Ivy Lee / 1-3-5) is what today gets of it, and
// Progress is the week that came of it. The *when* in the calendar sense — which
// day a dated task lands on — is the calendar module's half of the same records.
import { useCallback, useEffect, useState } from 'react';
import { usePlanner } from './store.js';
import { DayPlan } from './DayPlan.jsx';
import { Daily } from './Daily.jsx';
import { Lists } from './Lists.jsx';
import { Progress } from './Progress.jsx';
import { ItemEditor } from './ItemEditor.jsx';
import {
  activeMethod, applyCarryOver, dateKey, dayLabel, dayStartMinutes, fixedItems, isDone,
  itemsOnDate, liveItems, plannedFor, slotLetter, sortPlan, successorOf,
  todayKey, toggleDone, tombstone, touch, unfinishedBefore
} from './model.js';

const TABS = [
  { id: 'today', label: 'Today' },
  { id: 'daily', label: 'Daily' },
  { id: 'lists', label: 'Lists' },
  { id: 'progress', label: 'Progress' }
];

function Screen({ ctx, params, onParamsUsed }) {
  const planner = usePlanner(ctx);
  const [tab, setTab] = useState('today');
  const [planKey, setPlanKey] = useState(dateKey()); // which day the plan view shows
  const [editing, setEditing] = useState(null);
  const [checks, setChecks] = useState([]);

  // Ask every *other* module for its daily checks. The planner never knows what
  // they are — modules declare them; tapping one navigates to that module.
  const loadChecks = useCallback(async () => {
    const mods = (ctx.modules || []).filter(m => m.id !== 'planner' && m.todayChecks);
    const out = [];
    for (const m of mods) {
      try {
        const list = await m.todayChecks(ctx);
        (list || []).forEach(c => out.push({
          ...c, moduleId: m.id, moduleTitle: m.title, accent: m.accent
        }));
      } catch { /* a broken module must not take down the planner */ }
    }
    setChecks(out);
  }, [ctx]);

  useEffect(() => { loadChecks(); }, [loadChecks]);

  // The plan opens on the checklist's "today", which the day-start setting can
  // move off midnight. Settings load async, so correct the default once they're
  // in — but only if the user hasn't navigated to another day meanwhile.
  useEffect(() => {
    if (planner.ready) setPlanKey(k => (k === dateKey() ? todayKey(planner.settings) : k));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planner.ready]);

  // Opened from elsewhere with something in hand: a draft to edit ("finish and
  // carry on" finishes an item where you were, then sends its successor here),
  // or a day to plan — which is how the calendar hands a day over, now that
  // choosing what a day holds is the only half of it the planner still owns.
  useEffect(() => {
    if (!params) return;
    if (params.draft) {
      setEditing({ draft: params.draft });
      onParamsUsed?.();
    } else if (params.day) {
      openDay(params.day);
      onParamsUsed?.();
    }
  }, [params, onParamsUsed]);

  function openDay(key) {
    setPlanKey(key);
    setTab('today');
  }

  async function save(form) {
    if (editing?.item) await planner.update(editing.item.id, form);
    else await planner.add(form);
    setEditing(null);
  }

  async function del() {
    if (editing?.item) await planner.remove(editing.item.id);
    setEditing(null);
  }

  if (!planner.ready) return <p className="empty">Loading…</p>;

  if (editing) {
    return (
      <div className="module">
        <ItemEditor
          initial={editing.item || editing.draft || {}}
          onSave={save}
          onCancel={() => setEditing(null)}
          onDelete={editing.item ? del : null}
        />
      </div>
    );
  }

  const isToday = planKey === todayKey(planner.settings);

  return (
    <div className="module">
      <div className="tabs">
        {TABS.map(t => (
          <button
            key={t.id}
            className={'tab' + (tab === t.id ? ' on' : '')}
            onClick={() => { if (t.id === 'today') setPlanKey(todayKey(planner.settings)); setTab(t.id); }}
          >{t.label}</button>
        ))}
      </div>

      {tab === 'today' && !isToday && (
        <div className="plan-banner">
          <span>Planning <strong>{dayLabel(planKey)}</strong></span>
          <button className="btn tiny" onClick={() => setPlanKey(todayKey(planner.settings))}>back to today</button>
        </div>
      )}

      {tab === 'today' && (
        <DayPlan
          ctx={ctx} planner={planner} checks={checks} planKey={planKey}
          onChecksChanged={loadChecks}
          onEdit={item => setEditing({ item })}
          onAdd={draft => setEditing({ draft })}
          onMutate={draft => setEditing({ draft })}
        />
      )}
      {tab === 'daily' && (
        <Daily ctx={ctx} planner={planner}
          onEdit={item => setEditing({ item })} />
      )}
      {tab === 'lists' && (
        <Lists
          planner={planner}
          onEdit={item => setEditing({ item })}
          onAdd={draft => setEditing({ draft })}
        />
      )}
      {tab === 'progress' && <Progress planner={planner} onOpenDay={openDay} />}
    </div>
  );
}

async function summary(ctx) {
  const items = liveItems((await ctx.storage.get('planner.items', [])) || []);
  const settings = (await ctx.storage.get('planner.settings', {})) || {};
  const key = todayKey(settings);
  const plan = plannedFor(items, key);
  const fixedOpen = fixedItems(items).filter(i => !isDone(i, key)).length;
  const todayAll = itemsOnDate(items, new Date()).filter(i => !isDone(i, key)).length;
  if (!items.length) return ['No tasks yet'];
  const lines = [];
  if (plan.length) lines.push(`${plan.length} on today’s plan`);
  if (fixedOpen) lines.push(`${fixedOpen} daily left`);
  if (lines.length < 2) lines.push(`${todayAll} due today`);
  return lines;
}

// The planner's own contribution to the shared today feed: its fixed dailies plus
// whatever is picked for today via Ivy Lee / 1-3-5. The dashboard shows these; the
// planner excludes itself when collecting, so they aren't listed twice on Today.
const itemById = (items, id) => items.find(i => i.id === id);

// Ticking and the ⋯ menu, wired straight to storage: these run from the
// dashboard, outside the planner screen, so they can't lean on the store hook.
function rowControls(item, key) {
  if (!item) return {};
  const write = async (ctx, fn) => {
    const all = (await ctx.storage.get('planner.items', [])) || [];
    const idx = all.findIndex(i => i.id === item.id);
    if (idx < 0) return null;
    const next = [...all];
    const res = fn(next[idx]);
    next[idx] = res;
    await ctx.storage.set('planner.items', next);
    return res;
  };
  return {
    toggle: ctx => write(ctx, i => touch(toggleDone(i, key))),
    actions: [
      {
        id: 'finish', label: 'Finish',
        run: ctx => write(ctx, i => (isDone(i, key) ? i : touch(toggleDone(i, key))))
      },
      {
        id: 'mutate', label: 'Finish and carry on',
        hint: 'Close this one, start its follow-up with the same details',
        run: async ctx => {
          await write(ctx, i => (isDone(i, key) ? i : touch(toggleDone(i, key))));
          ctx.navigate('planner', { draft: successorOf(item) });
        }
      },
      {
        id: 'delete', label: 'Delete', danger: true,
        hint: 'Removes it everywhere, on both devices',
        run: ctx => write(ctx, i => tombstone(i))
      }
    ]
  };
}

async function todayChecks(ctx) {
  const items = liveItems((await ctx.storage.get('planner.items', [])) || []);
  const settings = (await ctx.storage.get('planner.settings', {})) || {};
  const key = todayKey(settings);
  // The day's tasks say which method it's in; the setting only covers an empty day.
  const method = activeMethod(items, key) || settings.method || 'ivy';

  const dailies = fixedItems(items).map(i => ({
    id: i.id,
    label: i.title + (i.start ? ` \u00b7 ${i.start}` : ''),
    done: isDone(i, key),
    group: 'daily'
  }));

  const picked = sortPlan(items.filter(i => i.planned === key), method).map((i, idx) => ({
    id: i.id,
    label: i.title,
    done: isDone(i, key),
    group: 'plan',
    meta: method === 'ivy' ? String(idx + 1) : slotLetter(i),
    ...rowControls(i, key)
  }));

  return [...dailies.map(d => ({ ...d, ...rowControls(itemById(items, d.id), key) })), ...picked];
}

// Unfinished picks from earlier days, offered as a one-click carry-over. Runs
// against storage directly, since alerts are evaluated outside the module screen.
async function alerts(ctx) {
  const items = liveItems((await ctx.storage.get('planner.items', [])) || []);
  const settings = (await ctx.storage.get('planner.settings', {})) || {};
  const key = todayKey(settings);
  const pending = unfinishedBefore(items, key);
  if (!pending.length) return [];
  const oldest = pending[0].planned;
  const when = oldest === dateKey(new Date(Date.now() - 86400000)) ? 'yesterday' : `since ${dayLabel(oldest)}`;
  return [{
    id: 'carry-over',
    label: `${pending.length} unfinished ${when}`,
    action: 'Carry over',
    run: async (c) => {
      const all = (await c.storage.get('planner.items', [])) || [];
      const res = applyCarryOver(all, todayKey(settings));
      if (res.moved || res.skipped) await c.storage.set('planner.items', res.items);
      return res;
    }
  }];
}

// A compact look at today's plan on the dashboard: the fixed dailies and the
// tasks picked for today, tickable in place, a tap opening the planner. It
// sits directly under the day spine and above the Lexicon glance — planner is
// first in MODULES, and GLANCES render in that order — so the home screen
// answers "what am I actually doing today" before the modules below it.
//
// It shows the SAME rows todayChecks builds (the dailies + the day's picks,
// each with its own toggle), read again whenever the dashboard's data or
// refresh moves and across midnight, and it writes only through those toggles
// (rowControls → the model's own mutation path). If it throws while rendering,
// the dashboard drops it rather than going down with it (Contained).
function Glance({ ctx, now = new Date(), refreshKey }) {
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  const [start, setStart] = useState(0);            // the cached day-start, in minutes
  // The logical day — flips at your day-start, not midnight — so the panel (and
  // the keys baked into its toggles) turns over when the checklist's day does.
  const key = todayKey({ dayStart: start }, now);

  useEffect(() => {
    let alive = true;
    (async () => {
      const [r, s] = await Promise.all([
        todayChecks(ctx).catch(() => []),
        ctx.storage.get('planner.settings', {}).catch(() => ({}))
      ]);
      if (!alive) return;
      setStart(dayStartMinutes(s || {}));
      setRows(r);
    })();
    return () => { alive = false; };
  }, [ctx, refreshKey, key]);

  async function toggle(row) {
    if (busy || !row.toggle) return;
    setBusy(true);
    try { await row.toggle(ctx); } catch { /* the tick is stored or it isn't */ }
    try { setRows(await todayChecks(ctx)); } catch { /* keep what we had */ }
    setBusy(false);
    ctx.refresh();
  }

  if (!rows) return null;            // nothing until the first read lands — no flash of empty
  if (!rows.length) {
    return (
      <section className="plan-glance is-empty" style={{ '--accent': '#C4785C' }}>
        <div className="eyebrow"><span>Today’s plan</span></div>
        <button className="plan-glance-empty" onClick={() => ctx.navigate('planner')}>
          Nothing on today yet — tap to plan the day.
        </button>
      </section>
    );
  }

  const done = rows.filter(r => r.done).length;
  return (
    <section className="plan-glance" style={{ '--accent': '#C4785C' }}>
      <div className="eyebrow">
        <span>Today’s plan</span>
        <span className="eyebrow-count">{done}/{rows.length}</span>
      </div>
      <ul className="plan-glance-list">
        {rows.map(row => (
          <li key={row.group + ':' + row.id} className={'plan-glance-row' + (row.done ? ' done' : '')}>
            <button
              className="plan-glance-tick" aria-label={row.done ? 'Mark undone' : 'Mark done'}
              aria-pressed={row.done} disabled={busy || !row.toggle}
              onClick={() => toggle(row)}
            >{row.done ? '✓' : ''}</button>
            <button className="plan-glance-body" onClick={() => ctx.navigate('planner')}>
              <span className="plan-glance-label">{row.label}</span>
            </button>
            <span className={'plan-glance-badge is-' + row.group}>
              {row.group === 'daily' ? '•' : row.meta}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

// The day-spine hook used to live here, feeding the dashboard today's timed
// items. It moved wholesale to the calendar module (see calendar/month.js,
// todayTimeline) when the calendar was pulled out: the records are the same
// planner.items, but "when" is now the calendar's half of them, and two modules
// offering the same appointment would put it on the spine twice.

export default {
  id: 'planner',
  title: 'Planner',
  tagline: 'Lists, priorities and the day’s plan',
  accent: '#C4785C',
  glyph: 'check',
  summary,
  alerts,
  todayChecks,
  Glance,
  Screen
};
