// modules/vocab/index.jsx — Lexicon.
//
// Advanced words a day in ONE language, each glossed in the other three, plus
// three ways to actually work at them: flashcards, the Arcade, and a searchable
// view of the whole bank. Seeing a word once teaches nothing; the study modes
// are where it sticks.
//
// Two toggles on the Today tab decide what "a day" means — which language, and
// how many of it (1–4) — and they decide it for the notification too, not just
// for the screen: the alarm carries exactly the words the tab is showing.
// The Arcade, Browse and Progress keep their own language and level filters;
// these two are the daily reading, and only that.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { makeId } from '../../services/scheduler.js';
import { dateKey, dayNumber, pickWordsForDay } from './engine.js';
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

// Device-local settings, with the two new knobs. Defaults reproduce the old
// reading for a single language: German, four words.
const DEFAULTS = { notify: false, hour: 20, scope: 'today', lang: 'de', count: 4 };
export const COUNTS = [1, 2, 3, 4];

// Both knobs are read through a guard rather than trusted: settings arrive from
// storage, which an older build wrote and a hand-edited restore could too.
const langOf = s => (LANGS.includes(s && s.lang) ? s.lang : DEFAULTS.lang);
const countOf = s => {
  const n = Math.floor(Number(s && s.count));
  return COUNTS.includes(n) ? n : DEFAULTS.count;
};

const wordsFor = (settings, d = new Date()) =>
  pickWordsForDay(data, langOf(settings), dayNumber(d), countOf(settings));

const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

// What the notification says. One language now, so the language prefix that
// used to tell four words apart would only repeat itself.
function summaryLine(words) {
  return words.map(w => w.w).join('  ·  ');
}

/**
 * The lock screen, as large as this app can currently make it.
 *
 * The first line is exactly what the alarm has always carried — the words, one
 * after another — so nothing is lost anywhere only one line is painted. Under
 * it, a line per word pairing it with its meaning: the reading you actually
 * wanted, and the reason for the alarm in the first place. A single word skips
 * the first line rather than printing itself twice.
 *
 * Written words-first on purpose. Android ellipsises a body it cannot fit, so
 * whatever survives has to be the part worth having.
 *
 * LIMIT — and it is the transport's, not this module's. Android paints a
 * notification's `body` on one collapsed line and expands only a notification
 * that was given a style. @capacitor/local-notifications supports both styles
 * that would help, and this payload is written for the first of them:
 *
 *   · `largeBody` + `summaryText` → NotificationCompat.BigTextStyle — the
 *     multi-line block below, shown in full when the notification is pulled open
 *   · `inboxList`                 → NotificationCompat.InboxStyle — a line per word
 *
 * services/scheduler.js forwards only id/title/body/schedule/extra to the
 * plugin, so neither reaches the native layer today. Passing `largeBody` and
 * `summaryText` through schedule() is the whole of what is missing — one line
 * in the trigger object it builds. They are sent below regardless, so the day
 * that line lands this is already carrying them; until then they are ignored
 * and the collapsed first line is what shows.
 */
function alarmBody(words) {
  const detail = words.map(w => `${w.w} — ${w.def}`);
  if (!detail.length) return '';
  return detail.length === 1 ? detail[0] : [summaryLine(words), ...detail].join('\n');
}

// The title names the language as well as the count: on a lock screen holding
// several notifications it is the line that has to identify itself.
function alarmTitle(count, lang) {
  const label = LABELS[lang] || lang;
  return count === 1 ? `Today’s ${label} word` : `Today’s ${count} ${label} words`;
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
//
// The payload follows the toggles: exactly the `count` words in `lang` that the
// Today tab shows for that day. Changing either knob rebuilds the window (see
// saveSettings), because a queued alarm carries its text with it — leaving it
// alone would deliver last week's answer to this week's question.
async function scheduleAlarms(ctx, settings) {
  await cancelAlarms(ctx);
  if (!settings.notify) return;
  if ((await ctx.scheduler.permission()) !== 'granted') {
    if (!(await ctx.scheduler.requestPermission())) return;
  }
  const learned = (await ctx.storage.get(LEARNED, {})) || {};
  const count = countOf(settings);
  const lang = langOf(settings);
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
    const words = wordsFor(settings, day);
    const title = alarmTitle(count, lang);
    const body = alarmBody(words);
    try {
      await ctx.scheduler.schedule({
        id, title, body, at, extra: { module: 'vocab' },
        // dropped by scheduler.js today — see alarmBody() for what they are and
        // what forwarding them would take.
        largeBody: body, summaryText: LABELS[lang] || lang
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
  const [settings, setSettings] = useState(DEFAULTS);
  const [mode, setMode] = useState('today');
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);

  const key = dateKey();
  const lang = langOf(settings);
  const count = countOf(settings);
  const words = useMemo(() => wordsFor({ lang, count }), [lang, count]);
  const done = !!learned[key];

  useEffect(() => {
    (async () => {
      setLearned((await ctx.storage.get(LEARNED, {})) || {});
      setStats((await ctx.storage.get(STATS, {})) || {});
      setSettings({ ...DEFAULTS, ...((await ctx.storage.get(SETTINGS, {})) || {}) });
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

  // 'today' is now "the words on the Today tab" — several of one language
  // rather than one of each — so it is answered here; every other scope is
  // still buildDeck's question and is asked of it unchanged.
  const deck = useMemo(
    () => (settings.scope === 'today' ? words : buildDeck(settings.scope)),
    [settings.scope, words]
  );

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

  // Only the settings that touch the OS are worth blocking the UI or re-pulling
  // the dashboard for. Which game you last played is saved just as durably, and
  // silently. `lang` and `count` count as alarming ones: they change what the
  // queued alarms should say, and an alarm's text travels with it.
  async function saveSettings(patch) {
    const alarming = 'notify' in patch || 'hour' in patch || 'lang' in patch || 'count' in patch;
    if (alarming) setBusy(true);
    const next = { ...settings, ...patch };
    setSettings(next);
    await ctx.storage.set(SETTINGS, next);
    if (!alarming) return;
    // finally, not a straight line: `busy` now disables the language and count
    // toggles as well as the notification controls, so a scheduling failure —
    // a denied permission, an OS that refuses the alarm — would otherwise leave
    // the whole tab's controls dead until the screen is reopened. The setting
    // is already written either way; only the OS side can fail.
    try {
      await scheduleAlarms(ctx, next);
    } finally {
      setBusy(false);
      ctx.refresh();
    }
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
          <p className="hint deck-note">
            {deckLabel(settings.scope)} · {deck.length} word{deck.length === 1 ? '' : 's'}
          </p>
        </>
      )}

      {mode === 'today' && (
        <Today
          words={words} lang={lang} count={count} done={done} streak={streak()}
          busy={busy} settings={settings} onToggleDone={toggleDone} onSettings={saveSettings}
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
  const settings = (await ctx.storage.get(SETTINGS, {})) || {};
  const words = wordsFor(settings);
  const rows = [{
    id: 'vocab-daily',
    label: `${words.length} ${LABELS[langOf(settings)]} word${words.length === 1 ? '' : 's'}: `
      + words.map(w => w.w).join(', '),
    done: !!learned[dateKey()],
    group: 'daily',
    // Tickable from the planner, not just in here.
    toggle: async (c) => {
      const key = dateKey();
      const map = (await c.storage.get(LEARNED, {})) || {};
      if (map[key]) delete map[key]; else map[key] = true;
      await c.storage.set(LEARNED, map);
      // Re-read: this runs outside the screen, and the stored settings are the
      // only place the language and count live. Handing over a reconstructed
      // subset here is what would send the alarms out in the wrong language.
      const st = (await c.storage.get(SETTINGS, {})) || {};
      if (st.notify) await scheduleAlarms(c, { ...DEFAULTS, ...st });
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
  // Out of the whole bank, not the Today tab's language: every study mode
  // writes stats in every language (the Arcade and Review keep their own
  // filters), so `practised` spans all of them — the same n/total the
  // Progress tab shows. Read from the bank so it grows with it.
  const total = allEntries().length;
  const known = countAtLevel(stats, 3);
  const lines = [
    learned[dateKey()] ? 'Done today' : 'Not done today',
    practised
      ? `${practised}/${total} practised` + (known ? ` · ${known} at +3` : '')
      : `${Object.keys(learned).length} days learned`
  ];
  const due = dueWords(allEntries(), stats, dateKey()).length;
  if (due > 0) lines.push(`${due} due for review`);
  return lines;
}

export default {
  id: 'vocab',
  title: 'Lexicon',
  // Count-agnostic on purpose: a tagline is a static registry field, evaluated
  // at import, so it cannot read the toggles — and "four words a day" stopped
  // being true the moment they existed.
  tagline: 'Your daily words, then cards and tests',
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
