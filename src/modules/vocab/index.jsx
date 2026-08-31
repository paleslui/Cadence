// modules/vocab/index.jsx — Lexicon.
//
// Four advanced words a day (IT/DE/EN/FR), each glossed in the other three,
// plus three ways to actually work at them: flashcards, the Arcade, and a
// searchable view of the whole bank. Seeing a word once teaches nothing; the
// study modes are where it sticks.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { makeId } from '../../services/scheduler.js';
import { dateKey, dayNumber, pickForDay } from './engine.js';
import { LANGS, LABELS, allEntries, buildDeck, deckLabel } from './deck.js';
import { countAtLevel } from './levels.js';
import { dueWords } from './srs.js';
import { Today } from './Today.jsx';
import { Flashcards } from './Flashcards.jsx';
import { Arcade } from './Arcade.jsx';
import { Browse } from './Browse.jsx';
import { Progress } from './Progress.jsx';
import { Review } from './Review.jsx';
import data from './words.json';

const ACCENT = '#5B84B1';            // the module's registry accent, reused inline

const LEARNED = 'vocab.learned';     // { 'YYYY-MM-DD': true } — synced
const STATS = 'vocab.stats';         // per-word counters and levels — synced
const SETTINGS = 'vocab.settings';   // { notify, hour, scope, arcade, bests } — device-local
const ALARMS = 'vocab.alarms';       // { ids, through } — device-local
const HORIZON = 14;

const MODES = [
  { id: 'today', label: 'Today' },
  { id: 'cards', label: 'Cards' },
  { id: 'arcade', label: 'Arcade' },
  { id: 'browse', label: 'Browse' },
  { id: 'progress', label: 'Progress' }
];

const wordsFor = (d = new Date()) => pickForDay(data, dayNumber(d));
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

function summaryLine(picks) {
  return LANGS.map(l => (picks[l] ? `${l.toUpperCase()} ${picks[l].w}` : ''))
    .filter(Boolean).join('  ·  ');
}

async function cancelAlarms(ctx) {
  const prev = (await ctx.storage.get(ALARMS, { ids: [] })) || { ids: [] };
  for (const id of prev.ids || []) {
    try { await ctx.scheduler.cancel(id); } catch { /* already gone */ }
  }
  await ctx.storage.set(ALARMS, { ids: [], through: null });
}

// Rolling window of exact alarms, each carrying that day's words. Android's
// repeating alarms are inexact, and a word that arrives whenever is no use.
async function scheduleAlarms(ctx, settings) {
  await cancelAlarms(ctx);
  if (!settings.notify) return;
  if ((await ctx.scheduler.permission()) !== 'granted') {
    if (!(await ctx.scheduler.requestPermission())) return;
  }
  const learned = (await ctx.storage.get(LEARNED, {})) || {};
  const ids = [];
  let through = null;
  for (let i = 0; i < HORIZON; i++) {
    const day = addDays(new Date(), i);
    const key = dateKey(day);
    if (learned[key]) continue;
    const at = new Date(day);
    at.setHours(settings.hour, 0, 0, 0);
    if (at <= new Date()) continue;
    const id = makeId('vocab');
    try {
      await ctx.scheduler.schedule({
        id, title: 'Today’s four words', body: summaryLine(wordsFor(day)),
        at, extra: { module: 'vocab' }
      });
      ids.push(id);
      through = key;
    } catch (e) {
      console.error('Lexicon: could not schedule', e);
      break;
    }
  }
  await ctx.storage.set(ALARMS, { ids, through });
}

function Screen({ ctx }) {
  const [learned, setLearned] = useState({});
  const [stats, setStats] = useState({});
  const [settings, setSettings] = useState({ notify: false, hour: 20, scope: 'today' });
  const [mode, setMode] = useState('today');
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);

  const key = dateKey();
  const picks = useMemo(() => wordsFor(), []);
  const done = !!learned[key];

  useEffect(() => {
    (async () => {
      setLearned((await ctx.storage.get(LEARNED, {})) || {});
      setStats((await ctx.storage.get(STATS, {})) || {});
      setSettings({ notify: false, hour: 20, scope: 'today', ...((await ctx.storage.get(SETTINGS, {})) || {}) });
      setReady(true);
    })();
  }, [ctx]);

  useEffect(() => {
    if (!ready || !settings.notify) return;
    (async () => {
      const st = (await ctx.storage.get(ALARMS, {})) || {};
      const soon = dateKey(addDays(new Date(), 5));
      if (!st.through || st.through < soon) await scheduleAlarms(ctx, settings);
    })().catch(() => {});
  }, [ready, settings, ctx]);

  const streak = useCallback(() => {
    let n = 0;
    for (let i = 0; i < 400; i++) {
      const k = dateKey(addDays(new Date(), -i));
      if (learned[k]) n++;
      else if (i > 0) break;
    }
    return n;
  }, [learned]);

  const deck = useMemo(() => buildDeck(settings.scope, picks), [settings.scope, picks]);

  async function saveStats(next) {
    setStats(next);
    await ctx.storage.set(STATS, next);
  }

  async function toggleDone() {
    const next = { ...learned };
    if (next[key]) delete next[key]; else next[key] = true;
    setLearned(next);
    await ctx.storage.set(LEARNED, next);
    await scheduleAlarms(ctx, settings);
    ctx.refresh();
  }

  // Only the notification settings touch the OS, and only they are worth
  // blocking the UI or re-pulling the dashboard for. Which game you last played
  // is saved just as durably, and silently.
  async function saveSettings(patch) {
    const alarming = 'notify' in patch || 'hour' in patch;
    if (alarming) setBusy(true);
    const next = { ...settings, ...patch };
    setSettings(next);
    await ctx.storage.set(SETTINGS, next);
    if (!alarming) return;
    await scheduleAlarms(ctx, next);
    setBusy(false);
    ctx.refresh();
  }

  if (!ready) return <p className="empty">Loading…</p>;

  // The Arcade picks its own words — its mode and level filter replace the deck
  // scope, so showing both would be two contradictory answers to one question.
  const studying = mode === 'cards' || mode === 'browse';
  const due = mode === 'today' ? dueWords(allEntries(), stats, key) : [];

  return (
    <div className="module">
      <div className="tabs">
        {MODES.map(m => (
          <button key={m.id} className={'tab' + (mode === m.id ? ' on' : '')}
            onClick={() => setMode(m.id)}>{m.label}</button>
        ))}
      </div>

      {mode === 'today' && due.length > 0 && (
        <div className="alert-strip" style={{ '--accent': ACCENT }}>
          <span>{due.length} word{due.length === 1 ? '' : 's'} due for review</span>
          <button className="btn tiny" onClick={() => setMode('review')}>Review</button>
        </div>
      )}

      {studying && (
        <>
          <div className="chips deck-chips">
            {['today', ...LANGS, 'all'].map(s => (
              <button
                key={s}
                className={'chip' + (settings.scope === s ? ' on' : '')}
                onClick={() => saveSettings({ scope: s })}
              >{s === 'today' ? 'Today' : s === 'all' ? 'All' : LABELS[s]}</button>
            ))}
          </div>
          <p className="hint deck-note">{deckLabel(settings.scope)} · {deck.length} words</p>
        </>
      )}

      {mode === 'today' && (
        <Today
          picks={picks} langs={LANGS} done={done} streak={streak()} busy={busy}
          settings={settings} onToggleDone={toggleDone} onSettings={saveSettings}
        />
      )}
      {mode === 'cards' && (
        <Flashcards deck={deck} stats={stats} onStats={saveStats} onExit={() => setMode('today')} />
      )}
      {mode === 'arcade' && (
        <Arcade stats={stats} onStats={saveStats} settings={settings} onSettings={saveSettings} />
      )}
      {mode === 'browse' && <Browse deck={deck} stats={stats} />}
      {mode === 'progress' && <Progress stats={stats} learned={learned} />}
      {mode === 'review' && (
        <Review stats={stats} onStats={saveStats} onExit={() => setMode('today')} />
      )}
    </div>
  );
}

async function todayChecks(ctx) {
  const learned = (await ctx.storage.get(LEARNED, {})) || {};
  const picks = wordsFor();
  const rows = [{
    id: 'vocab-daily',
    label: 'Four words: ' + LANGS.map(l => picks[l]?.w).filter(Boolean).join(', '),
    done: !!learned[dateKey()],
    group: 'daily',
    // Tickable from the dashboard and the planner, not just in here.
    toggle: async (c) => {
      const key = dateKey();
      const map = (await c.storage.get(LEARNED, {})) || {};
      if (map[key]) delete map[key]; else map[key] = true;
      await c.storage.set(LEARNED, map);
      const settings = (await c.storage.get(SETTINGS, {})) || {};
      if (settings.notify) await scheduleAlarms(c, { notify: true, hour: settings.hour ?? 20 });
    }
  }];

  // The review queue, surfaced where the day is planned. Display-only: tapping
  // opens Lexicon, where the strip leads into the session. It clears itself —
  // answering a word refreshes its `last`, which is what due-ness reads.
  const stats = (await ctx.storage.get(STATS, {})) || {};
  const due = dueWords(allEntries(), stats, dateKey()).length;
  if (due > 0) {
    rows.push({
      id: 'vocab-review',
      label: `Review ${due} word${due === 1 ? '' : 's'} due`,
      done: false,
      group: 'daily'
    });
  }
  return rows;
}

async function summary(ctx) {
  const learned = (await ctx.storage.get(LEARNED, {})) || {};
  const stats = (await ctx.storage.get(STATS, {})) || {};
  const practised = Object.keys(stats).length;
  const known = countAtLevel(stats, 3);
  const lines = [
    learned[dateKey()] ? 'Done today' : 'Not done today',
    practised
      ? `${practised}/120 practised` + (known ? ` · ${known} at +3` : '')
      : `${Object.keys(learned).length} days learned`
  ];
  const due = dueWords(allEntries(), stats, dateKey()).length;
  if (due > 0) lines.push(`${due} due for review`);
  return lines;
}

export default {
  id: 'vocab',
  title: 'Lexicon',
  tagline: 'Four words a day, then cards and tests',
  accent: ACCENT,
  glyph: 'book',
  // The daily word alarm is a nudge, not an appointment — you read it whenever
  // you read it. On the dashboard spine it would sit among real times and push
  // one off, so Lexicon stays off the clock. The notification is unaffected.
  offSpine: true,
  summary,
  todayChecks,
  Screen
};
