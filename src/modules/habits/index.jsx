// modules/habits/index.jsx — Habits.
//
// Daily habits with one tick a day: a streak that grows while you keep it,
// and a week grid that shows the shape of the last seven days. Built to the
// module contract — the dashboard gets a tickable row per habit through
// todayChecks, and a nudge through alerts when a streak is one miss from
// breaking. Storage is habits.items, synced with check-ins unioned.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { deviceIdSync, warmDeviceId } from '../../services/device.js';
import {
  atRisk, dateKey, doneCount, isDone, liveHabits, newHabit, sortHabits,
  streak, toggleDay, tombstone, touch, weekKeys
} from './model.js';

const KEY = 'habits.items';
const ACCENT = '#7E9B6A';
const DOW = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

function WeekGrid({ habit, todayKey, onToggle }) {
  return (
    <span className="habit-week">
      {weekKeys(todayKey).map((k, i) => {
        const future = k > todayKey;
        return (
          <button
            key={k}
            className={
              'habit-cell' + (isDone(habit, k) ? ' on' : '') +
              (k === todayKey ? ' today' : '') + (future ? ' future' : '')
            }
            disabled={future}
            title={`${DOW[i]} · ${k}`}
            aria-label={`${k}: ${isDone(habit, k) ? 'done' : 'not done'}`}
            onClick={() => onToggle(k)}
          />
        );
      })}
    </span>
  );
}

function HabitRow({ habit, todayKey, first, last, onToggleDay, onRename, onMove, onRemove }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(habit.title);
  const run = streak(habit, todayKey);
  const done = isDone(habit, todayKey);

  function commit() {
    setEditing(false);
    const t = value.trim();
    if (t && t !== habit.title) onRename(t);
    else setValue(habit.title);
  }

  return (
    <li className="habit-row" style={{ '--accent': ACCENT }}>
      <div className="habit-main">
        <button className="tick" onClick={() => onToggleDay(todayKey)}
          aria-label={done ? 'Mark undone' : 'Mark done'}>{done ? '✓' : ''}</button>
        {editing ? (
          <input
            className="inline-edit" value={value} autoFocus
            onChange={e => setValue(e.target.value)}
            onBlur={commit}
            onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') { setValue(habit.title); setEditing(false); } }}
          />
        ) : (
          <button className="task-body" onClick={() => setEditing(true)}>
            <span className={'task-title' + (done ? ' habit-done' : '')}>{habit.title}</span>
            <span className="task-sub">
              {doneCount(habit)} day{doneCount(habit) === 1 ? '' : 's'} in all · tap to rename
            </span>
          </button>
        )}
        <span className={'habit-streak' + (run >= 2 ? ' hot' : '')}>
          {run > 0 ? `${run}d` : '—'}
        </span>
      </div>
      <div className="habit-sub">
        <WeekGrid habit={habit} todayKey={todayKey} onToggle={onToggleDay} />
        <span className="task-right">
          <button className="btn tiny" disabled={first} onClick={() => onMove(-1)} title="Move up">↑</button>
          <button className="btn tiny" disabled={last} onClick={() => onMove(1)} title="Move down">↓</button>
          <button className="btn tiny danger" onClick={onRemove} title="Delete">×</button>
        </span>
      </div>
    </li>
  );
}

function Screen({ ctx }) {
  const [raw, setRaw] = useState([]);
  const [ready, setReady] = useState(false);
  const [title, setTitle] = useState('');
  const todayKey = dateKey();

  useEffect(() => {
    (async () => {
      warmDeviceId();
      setRaw((await ctx.storage.get(KEY, [])) || []);
      setReady(true);
    })();
  }, [ctx]);

  const persist = useCallback(async (next) => {
    setRaw(next);
    await ctx.storage.set(KEY, next);
    ctx.refresh();
  }, [ctx]);

  const habits = useMemo(() => sortHabits(liveHabits(raw)), [raw]);
  const doneToday = habits.filter(h => isDone(h, todayKey)).length;

  async function create() {
    const t = title.trim();
    if (!t) return;
    await persist([...raw, touch(newHabit({ title: t, order: habits.length }), deviceIdSync())]);
    setTitle('');
  }

  const patch = (id, fn) =>
    persist(raw.map(h => (h.id === id ? touch(fn(h), deviceIdSync()) : h)));

  async function move(habit, dir) {
    const idx = habits.findIndex(h => h.id === habit.id);
    const swap = habits[idx + dir];
    if (!swap) return;
    await persist(raw.map(h => {
      if (h.id === habit.id) return touch({ ...h, order: swap.order ?? idx + dir }, deviceIdSync());
      if (h.id === swap.id) return touch({ ...h, order: habit.order ?? idx }, deviceIdSync());
      return h;
    }));
  }

  if (!ready) return <p className="empty">Loading…</p>;

  return (
    <div className="module habits">
      <p className="module-lede">
        Small things done daily. Tick today, keep the streak; the week grid
        remembers the last seven days, and yesterday can still be ticked.
      </p>

      <div className="card">
        <div className="grid-add habit-add">
          <input
            value={title}
            onChange={e => setTitle(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && create()}
            placeholder="e.g. Read ten pages"
          />
          <button className="btn primary" onClick={create} disabled={!title.trim()}>+ Add</button>
        </div>
      </div>

      <h3 className="section-h">
        Your habits {habits.length > 0 && <span className="hint">({doneToday}/{habits.length} today)</span>}
      </h3>

      {habits.length === 0 && (
        <div className="empty-state">
          None yet.<br />
          <span className="hint">Add something small enough to do every day.</span>
        </div>
      )}

      <ul className="list">
        {habits.map((h, i) => (
          <HabitRow
            key={h.id} habit={h} todayKey={todayKey}
            first={i === 0} last={i === habits.length - 1}
            onToggleDay={k => patch(h.id, x => toggleDay(x, k))}
            onRename={t => patch(h.id, x => ({ ...x, title: t }))}
            onMove={dir => move(h, dir)}
            onRemove={() => persist(raw.map(x => (x.id === h.id ? tombstone(x, deviceIdSync()) : x)))}
          />
        ))}
      </ul>
    </div>
  );
}

// --- module hooks -----------------------------------------------------------

const load = async ctx => liveHabits((await ctx.storage.get(KEY, [])) || []);

async function summary(ctx) {
  const habits = sortHabits(await load(ctx));
  if (!habits.length) return ['No habits yet'];
  const key = dateKey();
  const done = habits.filter(h => isDone(h, key)).length;
  const lines = [`${done}/${habits.length} done today`];
  const best = habits
    .map(h => ({ h, run: streak(h, key) }))
    .sort((a, b) => b.run - a.run)[0];
  if (best && best.run >= 2) lines.push(`${best.h.title} · ${best.run}d streak`);
  return lines;
}

// One tickable row per habit on the dashboard and the planner's Today view.
// The toggle writes storage directly — it runs from outside this screen.
async function todayChecks(ctx) {
  const habits = sortHabits(await load(ctx));
  const key = dateKey();
  return habits.map(h => ({
    id: h.id,
    label: h.title,
    done: isDone(h, key),
    group: 'daily',
    meta: streak(h, key) >= 2 ? `${streak(h, key)}d` : null,
    toggle: async (c) => {
      const all = (await c.storage.get(KEY, [])) || [];
      const next = all.map(x => (x.id === h.id ? touch(toggleDay(x, key), deviceIdSync()) : x));
      await c.storage.set(KEY, next);
    }
  }));
}

// A nudge when streaks are one miss from breaking — worth one line, never one
// line per habit.
async function alerts(ctx) {
  const habits = sortHabits(await load(ctx));
  const key = dateKey();
  const risky = habits.filter(h => atRisk(h, key));
  if (!risky.length) return [];
  const named = risky.slice(0, 2).map(h => `${h.title} (${streak(h, key)}d)`).join(', ');
  const more = risky.length > 2 ? ` +${risky.length - 2} more` : '';
  return [{
    id: 'streaks-at-risk',
    label: `Streak${risky.length === 1 ? '' : 's'} at risk: ${named}${more}`,
    action: 'Open',
    run: async (c) => { c.navigate('habits'); }
  }];
}

export default {
  id: 'habits',
  title: 'Habits',
  tagline: 'Streaks and daily check-ins',
  accent: ACCENT,
  glyph: 'cycle',
  summary,
  todayChecks,
  alerts,
  Screen
};
