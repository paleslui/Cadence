// modules/vocab/index.jsx — Lexicon.
//
// Advanced words a day in ONE language, each glossed in the other three, plus
// three ways to actually work at them: flashcards, the Arcade, and a searchable
// view of the whole bank. Seeing a word once teaches nothing; the study modes
// are where it sticks.
//
// Language Weeks decide WHICH language: every Monday-to-Sunday week belongs to
// one, the four taking turns in an order you set (weeks.js — computed from the
// date, nothing stored but an optional this-week-only override). The Today tab
// decides HOW MANY of it (1–4). Both decide it for the notification and the
// dashboard too, not just for the screen: wordsFor() below is the one source,
// so the alarm, the dashboard and the tab always carry the same words.
// The Arcade, Browse and Progress keep their own language and level filters;
// this is the daily reading, and only that.
//
// And WHAT TO WRITE: each weekday has its writing topic (topics.js — Monday
// the report … Sunday the reflection, fixed to the day), shown in the week's
// language unless you have rewritten that day, in which case your text shows,
// word for word, every week. topicFor() is its one source, as wordsFor() is
// the words': the week's language, the day's words and the day's topic are
// the whole fifteen-minute brief, on the dashboard and on Today alike.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { makeId } from '../../services/scheduler.js';
import { dateKey, dayNumber, pickWordsForDay } from './engine.js';
import { LANGS, LABELS, allEntries, buildDeck, deckLabel } from './deck.js';
import {
  ANCHOR_MONDAY, DEFAULT_ORDER, effectiveLanguage, languageForWeek, normaliseOrder, overrideFor,
  settleOverride, weekKey
} from './weeks.js';
import { DEFAULT_TOPICS, normaliseOverrides, topicForDay, weekdayIndex } from './topics.js';
import { countAtLevel } from './levels.js';
import { dueWords } from './srs.js';
import { Today } from './Today.jsx';
import { Week } from './Week.jsx';
import { WeekGlance } from './WeekGlance.jsx';
import { Flashcards } from './Flashcards.jsx';
import { Arcade } from './Arcade.jsx';
import { Browse } from './Browse.jsx';
import { Progress } from './Progress.jsx';
import { Review } from './Review.jsx';
import data from './words.json';

const ACCENT = '#5B84B1';            // the module's registry accent, reused inline

const LEARNED = 'vocab.learned';     // { 'YYYY-MM-DD': true } — synced
const STATS = 'vocab.stats';         // per-word counters and levels — synced
const SETTINGS = 'vocab.settings';   // { notify, hour, scope, count, order, weekOverride, topicOverrides, arcade, bests } — device-local
const ALARMS = 'vocab.alarms';       // { ids, through, basis } — device-local
const HORIZON = 14;

const MODES = [
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'Week' },
  { id: 'cards', label: 'Cards' },
  { id: 'arcade', label: 'Arcade' },
  { id: 'browse', label: 'Browse' },
  { id: 'progress', label: 'Progress' }
];

// Device-local settings. `order` is the Language Weeks rotation (null: the
// default); `weekOverride` — { weekKey, lang } — swaps one week's language and
// lapses by itself when that week ends. Neither syncs: like the count and the
// alarm hour, they belong to the device you read on. An older build's `lang`,
// the one fixed language, is left where it lies and no longer read — the week
// decides now. `topicOverrides` — { 0..6: text }, Monday 0 — are your own
// writing topics for those weekdays (null: every day its default); device-local
// as well, and they touch no alarm: the notification carries the words only.
const DEFAULTS = { notify: false, hour: 20, scope: 'today', count: 4, order: null, weekOverride: null, topicOverrides: null };
export const COUNTS = [1, 2, 3, 4];

// The default rotation, restricted to the languages the bank actually has
// (and any it has beyond them, appended) — the same list the default order is.
export const ROTATION = normaliseOrder(DEFAULT_ORDER, LANGS);

// Every knob is read through a guard rather than trusted: settings arrive from
// storage, which an older build wrote and a hand-edited restore could too.
const countOf = s => {
  const n = Math.floor(Number(s && s.count));
  return COUNTS.includes(n) ? n : DEFAULTS.count;
};
export const orderOf = s => normaliseOrder(s && s.order, ROTATION);

/** The language `d`'s week shows: its override if it has one, else the rotation's. */
export const weekLangOf = (settings, d = new Date()) =>
  effectiveLanguage(d, orderOf(settings), ANCHOR_MONDAY, settings && settings.weekOverride);

/**
 * THE words for a day — the Today tab, the dashboard, the planner's row and
 * every queued alarm read them from here and nowhere else. Same selection as
 * ever (engine.js, untouched): the calendar day picks the words, the week only
 * picks the language they are drawn from.
 */
export const wordsFor = (settings, d = new Date()) =>
  pickWordsForDay(data, weekLangOf(settings, d), dayNumber(d), countOf(settings));

/** Your rewritten topics, { 0..6: text }, read through the guard like every other knob. */
export const topicOverridesOf = s => normaliseOverrides(s && s.topicOverrides);

/**
 * THE writing topic for a day — the dashboard and the Today tab read it from
 * here. The weekday picks the topic, the week picks its language (the same
 * weekLangOf the words are drawn in); a day you rewrote shows your text as
 * written, whatever the week's language.
 */
export const topicFor = (settings, d = new Date()) =>
  topicForDay(d, weekLangOf(settings, d), DEFAULT_TOPICS, topicOverridesOf(settings));

/** Everything the week's views show for the moment `now`, from one settings record. */
export function weekView(settings, now = new Date()) {
  const order = orderOf(settings);
  const lang = weekLangOf(settings, now);
  const scheduled = languageForWeek(now, order, ANCHOR_MONDAY);
  const weekday = weekdayIndex(now);
  return {
    week: weekKey(now), order, lang, scheduled, overridden: lang !== scheduled,
    count: countOf(settings), words: wordsFor(settings, now),
    weekday, topic: topicFor(settings, now), topicOwn: !!topicOverridesOf(settings)[weekday]
  };
}

/**
 * This week's language, picked by hand — on the Today tab or the dashboard,
 * one rule for both. It patches only the override, for the week `now` is in
 * (or clears it, when the pick is the rotation's own language), so on Monday
 * the rotation carries on as if nothing happened; the order is never touched.
 */
export const weekPatch = (settings, lang, now = new Date()) =>
  orderOf(settings).includes(lang)
    ? { weekOverride: overrideFor(lang, now, orderOf(settings), ANCHOR_MONDAY) }
    : {};

/**
 * A new rotation order, made whole — with this week's override settled
 * against it: kept while it still swaps the week to something else, dropped
 * when the new order hands the week that very language (or it has lapsed), so
 * no pin is left behind that nothing on screen could show.
 */
export function orderPatch(settings, order, now = new Date()) {
  const next = normaliseOrder(order, ROTATION);
  return { order: next, weekOverride: settleOverride(settings && settings.weekOverride, now, next, ANCHOR_MONDAY) };
}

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
 * services/scheduler.js now forwards `largeBody` and `summaryText` through to
 * the plugin (when set), so this payload's expanded block reaches the native
 * BigTextStyle: pull the notification open and the words show in full. The
 * collapsed first line remains the one-line fallback a host shows before it is
 * expanded. (`inboxList` is still not forwarded — a future option if a
 * line-per-word style is ever wanted.)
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

// What a queued window was built from, stored beside its ids. A window built
// from anything else — another order, count, hour or this week's override, or
// by an older build that knew none of them and queued its one fixed language —
// is stale: its alarms would fire words the app no longer shows. Both the
// Screen's top-up and `reconcile` below compare it and rebuild. The `w1` is
// this payload's version; bump it if what an alarm says ever changes shape.
export const alarmBasis = s =>
  JSON.stringify(['w1', orderOf(s), (s && s.weekOverride) || null, countOf(s), Number(s && s.hour)]);

/**
 * What the Screen's top-up has to look again for: notifications on or off,
 * the basis, and the day (a screen left open still tops up once a day). Not
 * the settings object itself — a topic is saved on every keystroke, and a
 * check keyed on the object's identity would read the alarm book, and with
 * permission missing ask for it again, once per letter typed.
 */
export const alarmTopUpKey = (s, day = dateKey()) => JSON.stringify([!!(s && s.notify), alarmBasis(s), day]);

// One rebuild at a time. Two at once — the dashboard's pick still running when
// the Screen's top-up starts, say — would each cancel the ids the other had not
// stored yet, and leave a whole window of alarms nothing tracks or cancels:
// two notifications a day, one of them in last week's language. So every
// caller queues behind the last; `inFlight` lets the background check stay
// out of the way of one already coming.
let rebuilds = Promise.resolve();
let inFlight = 0;

// Rolling window of exact alarms, each carrying that day's words. Android's
// repeating alarms are inexact, and a word that arrives whenever is no use.
//
// The payload is wordsFor() for that day: the `count` words of that day's
// WEEK language — this week's override for the days still in it, the
// rotation's choice for every day after — exactly what the Today tab and the
// dashboard show on that day. Changing the count, the order or this week's
// language rebuilds the window (see saveSettings and the dashboard's picker),
// because a queued alarm carries its text with it — leaving it alone would
// deliver last week's answer to this week's question. An override running out
// on Monday needs no rebuild: the days after it were computed without it.
export function scheduleAlarms(ctx, settings) {
  inFlight++;
  const run = rebuilds.then(() => rebuildAlarms(ctx, settings));
  rebuilds = run.then(() => {}, () => {}).then(() => { inFlight--; });
  return run;
}

async function rebuildAlarms(ctx, settings) {
  await cancelAlarms(ctx);
  if (!settings.notify) return;
  if ((await ctx.scheduler.permission()) !== 'granted') {
    if (!(await ctx.scheduler.requestPermission())) return;
  }
  const learned = (await ctx.storage.get(LEARNED, {})) || {};
  const count = countOf(settings);
  const plan = [];
  for (let i = 0; i < HORIZON; i++) {
    const day = addDays(new Date(), i);
    const key = dateKey(day);
    if (learned[key]) continue;
    const at = new Date(day);
    at.setHours(settings.hour, 0, 0, 0);
    if (at <= new Date()) continue;
    plan.push({ id: makeId('vocab'), day, key, at });
  }
  // Written down before the first one is queued, without a basis: if the app
  // dies halfway, the book still names every alarm that may exist, so the
  // next rebuild (reconcile's, since the basis is missing) cancels them rather
  // than queuing a second set beside them. Cancelling an id that never got
  // queued is harmless.
  await ctx.storage.set(ALARMS, { ids: plan.map(p => p.id), through: null });
  const ids = [];
  let through = null;
  for (const { id, day, key, at } of plan) {
    const lang = weekLangOf(settings, day);
    const words = wordsFor(settings, day);
    const title = alarmTitle(count, lang);
    const body = alarmBody(words);
    try {
      await ctx.scheduler.schedule({
        id, title, body, at, extra: { module: 'vocab' },
        // forwarded by scheduler.js to the plugin's BigTextStyle — see
        // alarmBody() for what they are.
        largeBody: body, summaryText: LABELS[lang] || lang
      });
      ids.push(id);
      through = key;
    } catch (e) {
      console.error('Lexicon: could not schedule', e);
      break;
    }
  }
  await ctx.storage.set(ALARMS, { ids, through, basis: alarmBasis(settings) });
}

function Screen({ ctx }) {
  const [learned, setLearned] = useState({});
  const [stats, setStats] = useState({});
  const [settings, setSettings] = useState(DEFAULTS);
  const [mode, setMode] = useState('today');
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);

  const key = dateKey();
  const { order, lang, scheduled, overridden, count, weekday, topic, topicOwn } = weekView(settings);
  // Keyed on what the words depend on — the day, its week's language, the
  // count — rather than on the settings object, which changes identity
  // whenever an unrelated knob (the deck scope) is saved: the deck below, and
  // the Cards built from it, keep their identity. The day is in the key so a
  // screen left open past midnight turns over with the dashboard (the skeleton
  // re-renders on its clock tick) instead of holding yesterday's words.
  const words = useMemo(() => wordsFor(settings), [key, lang, count]);
  const done = !!learned[key];

  useEffect(() => {
    (async () => {
      setLearned((await ctx.storage.get(LEARNED, {})) || {});
      setStats((await ctx.storage.get(STATS, {})) || {});
      setSettings({ ...DEFAULTS, ...((await ctx.storage.get(SETTINGS, {})) || {}) });
      setReady(true);
    })();
  }, [ctx]);

  // Keyed on what the alarms depend on (alarmTopUpKey), not on the settings
  // object: the settings the check runs with are this render's, and they agree
  // with that key on everything an alarm says. And not for a key saveSettings
  // has just rebuilt for itself (`builtFor`): its read of the book would race
  // that rebuild, find it stale and queue a second one — with permission
  // declined, a second prompt straight after the first.
  const topUp = alarmTopUpKey(settings, key);
  const builtFor = useRef(null);
  useEffect(() => {
    if (!ready || !settings.notify || topUp === builtFor.current) return;
    (async () => {
      const st = (await ctx.storage.get(ALARMS, {})) || {};
      const soon = dateKey(addDays(new Date(), 5));
      if (!st.through || st.through < soon || st.basis !== alarmBasis(settings)) {
        await scheduleAlarms(ctx, settings);
      }
    })().catch(() => {});
  }, [ready, topUp, ctx]);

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
  // silently. The count, the rotation and this week's language count as
  // alarming ones: they change what the queued alarms should say, and an
  // alarm's text travels with it. Your writing topics do not — the alarm
  // carries the words only — so a topic is saved as you type, quietly, like a
  // note.
  async function saveSettings(patch) {
    const alarming = 'notify' in patch || 'hour' in patch || 'count' in patch
      || 'order' in patch || 'weekOverride' in patch;
    const next = { ...settings, ...patch };
    if (alarming) {
      setBusy(true);
      builtFor.current = alarmTopUpKey(next, key);   // the top-up leaves this one to us
    }
    setSettings(next);
    await ctx.storage.set(SETTINGS, next);
    if (!alarming) return;
    // finally, not a straight line: `busy` now disables the language and count
    // toggles and the rotation as well as the notification controls, so a
    // scheduling failure — a denied permission, an OS that refuses the alarm —
    // would otherwise leave the whole tab's controls dead until the screen is
    // reopened. The setting is already written either way; only the OS side
    // can fail.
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
      <div className="tabs lex-tabs">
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
          words={words} lang={lang} scheduled={scheduled} overridden={overridden}
          order={order} defaultOrder={ROTATION} count={count} done={done} streak={streak()}
          busy={busy} settings={settings} onToggleDone={toggleDone} onSettings={saveSettings}
          onWeekLanguage={l => saveSettings(weekPatch(settings, l))}
          onOrder={o => saveSettings(orderPatch(settings, o))}
          weekday={weekday} topic={topic} topicOwn={topicOwn} topicOverrides={topicOverridesOf(settings)}
          onTopics={o => saveSettings({ topicOverrides: o })}
        />
      )}
      {mode === 'week' && <Week order={order} override={settings.weekOverride} />}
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
    label: `${words.length} ${LABELS[weekLangOf(settings)]} word${words.length === 1 ? '' : 's'}: `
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
      // only place the count, the rotation and this week's override live.
      // Handing over a reconstructed subset here is what would send the alarms
      // out in the wrong language.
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

// The dashboard's Language Weeks panel (the contract's `Glance`). It reads the
// stored settings itself — again whenever the skeleton's data or refresh
// moves — and derives everything else from the clock it is handed, so the
// words and the writing topic turn over at midnight and the language on
// Monday without anything being written. Picking a language goes through weekPatch(), the same rule
// as the Today tab's chips, and rebuilds the alarm window like they do.
function Glance({ ctx, now = new Date(), refreshKey }) {
  const [settings, setSettings] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    ctx.storage.get(SETTINGS, {})
      .then(s => { if (alive) setSettings({ ...DEFAULTS, ...(s || {}) }); })
      .catch(() => { if (alive) setSettings({ ...DEFAULTS }); });
    return () => { alive = false; };
  }, [ctx, refreshKey]);

  if (!settings) return <WeekGlance pending />;

  async function pick(lang) {
    setBusy(true);
    try {
      // From storage, not from the render: the Today tab may have written since.
      const stored = { ...DEFAULTS, ...((await ctx.storage.get(SETTINGS, {})) || {}) };
      const next = { ...stored, ...weekPatch(stored, lang, new Date()) };
      await ctx.storage.set(SETTINGS, next);
      setSettings(next);
      if (next.notify) await scheduleAlarms(ctx, next);
    } catch { /* the pick is stored or it isn't; the panel shows which */ }
    finally {
      setBusy(false);
      ctx.refresh();
    }
  }

  return (
    <WeekGlance {...weekView(settings, now)} busy={busy}
      onPick={pick} onOpen={() => ctx.navigate('vocab')} />
  );
}

// The contract's `reconcile`, run at start, on every return to the foreground
// and on the clock tick: keep the queued window honest without Lexicon being
// opened. Two reads and a comparison when nothing is wrong. It rebuilds only a
// window whose basis differs from the stored settings — in practice once, the
// first time this build meets alarms an older one queued in its fixed language,
// or after a rebuild that never finished (whose planned ids it cancels first,
// see rebuildAlarms) — and only with notification
// permission already granted: a background check never prompts. It resolves
// false either way: the alarm book is this device's own and no view reads it,
// so there is nothing to reload and nothing to sync.
async function reconcile(ctx) {
  const st = (await ctx.storage.get(SETTINGS, {})) || {};
  if (!st.notify || inFlight) return false;
  const settings = { ...DEFAULTS, ...st };
  const book = (await ctx.storage.get(ALARMS, {})) || {};
  if (book.basis === alarmBasis(settings)) return false;
  try {
    if ((await ctx.scheduler.permission()) !== 'granted') return false;
  } catch { return false; }
  await scheduleAlarms(ctx, settings);
  return false;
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
  reconcile,
  Glance,
  Screen
};
