// modules/vocab/index.jsx — Lexicon: four advanced words a day, one each in
// Italian, German, English and French, each glossed in the other three.
//
// Ported from the standalone PWA. The one thing that never worked there was the
// daily notification: the browser decided when (or whether) to wake it up. Here
// it goes through the shared scheduler as exact alarms, and — the original idea —
// each notification carries that day's four words, so you can learn from the
// lock screen without opening anything.
import { useCallback, useEffect, useState } from 'react';
import { makeId } from '../../services/scheduler.js';
import { dateKey, dayNumber, pickForDay } from './engine.js';
import data from './words.json';

const LEARNED = 'vocab.learned';     // { 'YYYY-MM-DD': true } — synced
const SETTINGS = 'vocab.settings';   // { notify, hour } — device-local
const ALARMS = 'vocab.alarms';       // { ids, through } — device-local
const HORIZON = 14;                  // days of notifications kept scheduled

const LABELS = { it: 'Italiano', de: 'Deutsch', en: 'English', fr: 'Français' };
const ACCENTS = { it: '#D9A441', de: '#7E9B6A', en: '#B5657A', fr: '#5B84B1' };

const wordsFor = (d = new Date()) => pickForDay(data, dayNumber(d));
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

// One line holding all four words — this is what lands on your lock screen.
function summaryLine(picks) {
  return (data.languages || [])
    .map(l => (picks[l] ? `${l.toUpperCase()} ${picks[l].w}` : ''))
    .filter(Boolean)
    .join('  ·  ');
}

async function cancelAlarms(ctx) {
  const prev = (await ctx.storage.get(ALARMS, { ids: [] })) || { ids: [] };
  for (const id of prev.ids || []) {
    try { await ctx.scheduler.cancel(id); } catch { /* already gone */ }
  }
  await ctx.storage.set(ALARMS, { ids: [], through: null });
}

// Schedule the next HORIZON days as individual exact alarms, each carrying that
// day's words. Same rolling-window approach as the planner: Android's repeating
// alarms are inexact, and a notification that arrives whenever is no use.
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
    if (learned[key]) continue;                       // already done that day
    const at = new Date(day);
    at.setHours(settings.hour, 0, 0, 0);
    if (at <= new Date()) continue;
    const id = makeId('vocab');
    try {
      await ctx.scheduler.schedule({
        id,
        title: 'Today’s four words',
        body: summaryLine(wordsFor(day)),
        at,
        extra: { module: 'vocab' }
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

function Card({ entry }) {
  return (
    <article className="lex-card" style={{ '--accent': ACCENTS[entry.lang] }}>
      <div className="lex-head">
        <span className="lex-lang">{LABELS[entry.lang]}</span>
        <span className="lex-pos">{entry.pos}</span>
      </div>
      <h2 className="lex-word" lang={entry.lang}>{entry.w}</h2>
      <p className="lex-def" lang={entry.lang}>{entry.def}</p>
      <p className="lex-ex" lang={entry.lang}>{entry.ex}</p>
      <dl className="lex-tr">
        {Object.entries(entry.tr).map(([k, v]) => (
          <div key={k} className="lex-tr-row">
            <dt>{k.toUpperCase()}</dt>
            <dd lang={k}>{v}</dd>
          </div>
        ))}
      </dl>
    </article>
  );
}

function Screen({ ctx }) {
  const [learned, setLearned] = useState({});
  const [settings, setSettings] = useState({ notify: false, hour: 20 });
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const key = dateKey();
  const picks = wordsFor();
  const done = !!learned[key];

  useEffect(() => {
    (async () => {
      setLearned((await ctx.storage.get(LEARNED, {})) || {});
      setSettings({ notify: false, hour: 20, ...((await ctx.storage.get(SETTINGS, {})) || {}) });
      setReady(true);
    })();
  }, [ctx]);

  // Keep the rolling window topped up whenever the module is opened.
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
      else if (i > 0) break;          // today not yet done doesn't break a streak
    }
    return n;
  }, [learned]);

  async function toggleDone() {
    const next = { ...learned };
    if (next[key]) delete next[key]; else next[key] = true;
    setLearned(next);
    await ctx.storage.set(LEARNED, next);
    await scheduleAlarms(ctx, settings);   // don't nag about a day already done
    ctx.refresh();
  }

  async function saveSettings(patch) {
    setBusy(true);
    const next = { ...settings, ...patch };
    setSettings(next);
    await ctx.storage.set(SETTINGS, next);
    await scheduleAlarms(ctx, next);
    setBusy(false);
    ctx.refresh();
  }

  if (!ready) return <p className="empty">Loading…</p>;
  const n = streak();

  return (
    <div className="module">
      <div className="lex-meta">
        <span>{new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</span>
        <span className="lex-streak">{n > 0 ? `${n}-day streak` : 'no streak yet'}</span>
      </div>

      {(data.languages || []).map(l => picks[l] && <Card key={l} entry={picks[l]} />)}

      <button className={'btn primary wide' + (done ? ' is-done' : '')} onClick={toggleDone}>
        {done ? 'Learned today ✓' : 'Got it — mark today learned'}
      </button>

      <section className="card" style={{ marginTop: 18 }}>
        <h3 className="card-h">Daily notification</h3>
        <label className="check-row">
          <input
            type="checkbox" checked={settings.notify} disabled={busy}
            onChange={e => saveSettings({ notify: e.target.checked })}
          />
          <span>Send me the words each day</span>
        </label>
        <div className="settings-row">
          <span>Time</span>
          <select
            className="select" value={settings.hour} disabled={busy || !settings.notify}
            onChange={e => saveSettings({ hour: Number(e.target.value) })}
          >
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>
            ))}
          </select>
        </div>
        <p className="hint">
          The notification carries all four words, so you can read them without
          opening the app. Days you’ve already marked learned are skipped.
        </p>
      </section>
    </div>
  );
}

async function todayChecks(ctx) {
  const learned = (await ctx.storage.get(LEARNED, {})) || {};
  const picks = wordsFor();
  return [{
    id: 'vocab-daily',
    label: 'Four words: ' + (data.languages || []).map(l => picks[l]?.w).filter(Boolean).join(', '),
    done: !!learned[dateKey()],
    group: 'daily'
  }];
}

async function summary(ctx) {
  const learned = (await ctx.storage.get(LEARNED, {})) || {};
  const total = Object.keys(learned).length;
  return [learned[dateKey()] ? 'Done today' : 'Not done today', `${total} day${total === 1 ? '' : 's'} learned`];
}

export default {
  id: 'vocab',
  title: 'Lexicon',
  tagline: 'Four advanced words a day, four languages',
  accent: '#5B84B1',
  glyph: 'book',
  summary,
  todayChecks,
  Screen
};
