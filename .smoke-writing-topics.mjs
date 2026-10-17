// Writing topics on screen: the dashboard's glance carries today's topic under
// the words, the Today tab shows it first, and the Language weeks card holds
// the seven fields to rewrite them — and a rewrite shows on both surfaces in
// place of the default, word for word, whatever the week's language. Rendered
// to markup on the first paint (useState initialisers, no effects), the way
// every other surface is checked.
//
// Run from the repo root (CJS bundle: react-dom/server's dynamic require
// dies in an ESM one; every @capacitor/* plugin aliased to the stub):
//   npx esbuild .smoke-writing-topics.mjs --bundle --platform=node --format=cjs \
//     --jsx=automatic --loader:.js=jsx --loader:.json=json \
//     --alias:@capacitor/preferences=./.smoke-capacitor.mjs \
//     --alias:@capacitor/local-notifications=./.smoke-capacitor.mjs \
//     --alias:@capacitor/core=./.smoke-capacitor.mjs \
//     --alias:@capacitor/filesystem=./.smoke-capacitor.mjs \
//     --alias:@capacitor/share=./.smoke-capacitor.mjs \
//     --outfile=/tmp/smoke-writing-topics.cjs && node /tmp/smoke-writing-topics.cjs
import { readFileSync } from 'node:fs';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import vocab, {
  ROTATION, alarmBasis, alarmTopUpKey, scheduleAlarms, topicFor, topicOverridesOf, weekView, wordsFor
} from './src/modules/vocab/index.jsx';
import { WeekGlance } from './src/modules/vocab/WeekGlance.jsx';
import { Today } from './src/modules/vocab/Today.jsx';
import { ACCENTS, LABELS } from './src/modules/vocab/deck.js';
import { DEFAULT_TOPICS, FIELD_LANG, withOverride } from './src/modules/vocab/topics.js';
import { overrideFor } from './src/modules/vocab/weeks.js';
import { SYNCED_KEYS } from './src/services/sync.js';

let failed = 0;
const ok = (cond, name) => { if (!cond) { failed++; console.log('FAIL  ' + name); } else console.log('ok    ' + name); };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), `${name}  (${JSON.stringify(a)} vs ${JSON.stringify(b)})`);
const render = el => renderToStaticMarkup(el).replace(/<!-- -->/g, '');
const has = (html, needle, name) => ok(html.includes(needle), name + (html.includes(needle) ? '' : `  — no "${needle}"`));
const hasNot = (html, needle, name) => ok(!html.includes(needle), name + (html.includes(needle) ? `  — found "${needle}"` : ''));
const count = (html, re) => (html.match(re) || []).length;
const noop = () => {};
// React escapes & < > " in text and attributes — compare against the escaped form.
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

// A Saturday in the anchor week (2026-W42, Italian) and the Monday after it (German).
const SAT = new Date(2026, 9, 17, 9, 30);
const MON = new Date(2026, 9, 19, 9, 30);

// The Today tab as the Screen hands it over, from one settings record and a moment.
const todayProps = (settings, now, extra = {}) => {
  const v = weekView(settings, now);
  return {
    words: v.words, lang: v.lang, scheduled: v.scheduled, overridden: v.overridden, order: v.order,
    defaultOrder: ROTATION, count: v.count, done: false, streak: 0, busy: false, settings,
    weekday: v.weekday, topic: v.topic, topicOwn: v.topicOwn, topicOverrides: topicOverridesOf(settings),
    onToggleDone: noop, onSettings: noop, onWeekLanguage: noop, onOrder: noop, onTopics: noop, ...extra
  };
};

async function main() {
  // --- the one source -----------------------------------------------------------
  {
    const v = weekView({}, SAT);
    eq([v.weekday, v.lang, v.topic, v.topicOwn], [5, 'it', DEFAULT_TOPICS[5].it, false], 'Saturday of the Italian week: the message topic, in Italian');
    eq(weekView({}, MON).topic, DEFAULT_TOPICS[0].de, 'Monday of the German week: the report, in German');
    eq(weekView({ weekOverride: overrideFor('fr', SAT) }, SAT).topic, DEFAULT_TOPICS[5].fr, 'this week swapped to French: the topic follows the swap');
    eq(weekView({ order: ['en', 'fr', 'it', 'de'] }, SAT).topic, DEFAULT_TOPICS[5].en, 'another order: the topic follows the rotation');
    const mine = { topicOverrides: { 5: 'Scrivi a tua nonna.\nDue righe.' } };
    eq([weekView(mine, SAT).topic, weekView(mine, SAT).topicOwn], [mine.topicOverrides[5], true], 'a rewritten Saturday shows the rewrite, flagged as yours');
    eq(topicFor({ ...mine, weekOverride: overrideFor('de', SAT) }, SAT), mine.topicOverrides[5], '…in a swapped week too: never translated');
    eq(topicFor(mine, new Date(2026, 9, 24, 9)), mine.topicOverrides[5], '…and the next Saturday, a German week');
    eq([weekView(mine, MON).topic, weekView(mine, MON).topicOwn], [DEFAULT_TOPICS[0].de, false], 'other days keep their defaults');
    eq(topicFor({ topicOverrides: 'garbage' }, SAT), DEFAULT_TOPICS[5].it, 'garbage in storage is the default');
    eq(topicFor({ topicOverrides: { 5: '   ' } }, SAT), DEFAULT_TOPICS[5].it, 'a blank rewrite is the default');
    eq(topicOverridesOf({ topicOverrides: { 5: 'x', 9: 'y', 2: '' } }), { 5: 'x' }, 'the stored rewrites are read through the guard');
    eq(weekView({ count: 2 }, SAT).words, wordsFor({ count: 2 }, SAT), 'the words are untouched by any of it');
  }

  // --- the settings record: device-local, alarm-neutral ----------------------------
  {
    ok(!SYNCED_KEYS.includes('vocab.settings'), 'the topics live in vocab.settings, which does not sync');
    ok(!SYNCED_KEYS.some(k => /topic/i.test(k)), 'and nothing topic-shaped syncs under any other key');
    const base = { notify: true, hour: 20, count: 3, order: null, weekOverride: null };
    eq(alarmBasis({ ...base, topicOverrides: { 1: 'mine' } }), alarmBasis(base), 'a rewritten topic leaves the alarm window’s basis alone');
    // the Screen's alarm top-up is keyed on alarmTopUpKey, not on the settings
    // object: a topic is saved per keystroke, and each must not re-read the
    // alarm book (or, with permission missing, ask for it again)
    const day = '2026-10-17';
    const k = alarmTopUpKey(base, day);
    eq(['a', 'ab', 'abc', ''].map(t => alarmTopUpKey({ ...base, topicOverrides: { 5: t } }, day)), Array(4).fill(k), 'typing a topic leaves the top-up key alone, letter after letter');
    eq(alarmTopUpKey({ ...base, scope: 'all', arcade: { mode: 'speed' } }, day), k, 'so does any other alarm-free knob');
    ok([{ ...base, notify: false }, { ...base, count: 4 }, { ...base, hour: 7 }, { ...base, order: ['fr', 'it', 'de', 'en'] },
      { ...base, weekOverride: overrideFor('fr', SAT) }].every(x => alarmTopUpKey(x, day) !== k), 'notify, count, hour, order and the week’s swap each move it');
    ok(alarmTopUpKey(base, '2026-10-18') !== k, 'and so does the day: a screen left open tops up daily');
    // a tripwire on the Screen itself (its effect cannot run under SSR): the
    // top-up is keyed on that, never on the settings object, and stands aside
    // for a key saveSettings rebuilds for itself
    const src = readFileSync('src/modules/vocab/index.jsx', 'utf8');
    ok(/\}, \[ready, topUp, ctx\]\);/.test(src) && !/\}, \[ready, settings, ctx\]\);/.test(src), 'the Screen’s top-up effect depends on alarmTopUpKey, not on settings');
    ok(src.includes('topUp === builtFor.current) return;') && src.includes('builtFor.current = alarmTopUpKey(next, key);'),
      '…and skips a key saveSettings is already rebuilding for (no second rebuild, no second prompt)');
    // and the alarm text is still the words only: no topic slips into it
    const scheduled = [];
    const store = new Map();
    const ctx = {
      storage: { get: async (k, d) => (store.has(k) ? store.get(k) : d), set: async (k, v) => { store.set(k, v); } },
      scheduler: { permission: async () => 'granted', requestPermission: async () => true,
        schedule: async t => { scheduled.push(t); return t.id; }, cancel: async () => {} }
    };
    await scheduleAlarms(ctx, { ...base, hour: 23, topicOverrides: Object.fromEntries(DAYS.map((d, i) => [i, `MY-${d}`])) });
    ok(scheduled.length > 0 && scheduled.every(a => !/MY-|topic/i.test(a.title + a.body + a.largeBody)), `the alarms carry no topic (${scheduled.length} checked)`);
    ok(scheduled.every(a => !DEFAULT_TOPICS.some(t => Object.values(t).some(x => a.body.includes(x)))), 'not a default one either');
  }

  // --- the dashboard glance ---------------------------------------------------------
  {
    const v = weekView({ count: 3 }, SAT);
    const html = render(h(WeekGlance, { ...v, onPick: noop, onOpen: noop }));
    has(html, 'class="glance-topic"', 'the glance carries today’s topic on first paint');
    has(html, `class="glance-topic-text" lang="it">${esc(DEFAULT_TOPICS[5].it)}<`, 'Saturday’s, in the week’s language (Italian), tagged as such');
    has(html, '>Today’s topic<', 'labelled');
    has(html, '--accent:' + ACCENTS.it, 'inside the panel that wears the week’s colour');
    eq(count(html, /class="glance-word"/g), 3, 'the `count` words are still there (3)');
    ok(html.indexOf('class="glance-topic"') > html.lastIndexOf('class="glance-word"'), 'and the topic sits under them');
    const words = html.slice(html.indexOf('class="glance-words"'), html.indexOf('</button>', html.indexOf('class="glance-words"')));
    ok(words.includes('glance-topic') && words.includes('open Lexicon'), 'part of the words’ button: tapping it opens Lexicon too');
    eq(count(html, /<button/g), 2, 'no new control: still the picker and the words');

    const mon = render(h(WeekGlance, { ...weekView({}, MON), onPick: noop, onOpen: noop }));
    has(mon, `lang="de">${esc(DEFAULT_TOPICS[0].de)}<`, 'Monday: the report, in German');
    has(mon, '--accent:' + ACCENTS.de, 'in German’s colour');

    const swap = render(h(WeekGlance, { ...weekView({ weekOverride: overrideFor('en', SAT) }, SAT), onPick: noop, onOpen: noop }));
    has(swap, `lang="en">${esc(DEFAULT_TOPICS[5].en)}<`, 'a week swapped to English shows the topic in English');

    const text = 'Pro & contra: <Homeoffice>?\nZwei Absätze.';
    const own = render(h(WeekGlance, { ...weekView({ topicOverrides: { 5: text } }, SAT), onPick: noop, onOpen: noop }));
    has(own, `<span class="glance-topic-text" lang="">${esc(text)}</span>`, 'a rewrite shows instead, exactly as written — tagged lang="" (unknown), not the page’s English');
    hasNot(own, esc(DEFAULT_TOPICS[5].it), 'with no trace of the default');

    const none = render(h(WeekGlance, { ...v, topic: '', onPick: noop, onOpen: noop }));
    hasNot(none, 'glance-topic', 'no topic, no line (nothing empty is painted)');
    const pending = render(h(WeekGlance, { pending: true }));
    hasNot(pending, 'glance-topic', 'the loading frame has no topic in it yet');
  }

  // --- the Today tab: the topic first ---------------------------------------------------
  {
    const html = render(h(Today, todayProps({ count: 2 }, SAT)));
    has(html, 'class="lex-topic"', 'Today shows the topic');
    const first = html.indexOf('class="lex-topic"');
    ok(first >= 0 && first < html.indexOf('class="lex-toggles"') && first < html.indexOf('class="lex-card"'), 'at the top, above the toggles and the words');
    has(html, `<p class="lex-topic-text" lang="it">${esc(DEFAULT_TOPICS[5].it)}</p>`, 'the same topic as the dashboard, in Italian');
    has(html, '<span>Saturday</span>', 'naming its weekday');
    has(html, 'In Italiano, with today’s words', 'with the brief’s other halves');
    has(render(h(Today, todayProps({ count: 1 }, SAT))), 'with today’s word —', '…in the singular for one word');
    has(html, `class="lex-topic" style="--accent:${ACCENTS.it}"`, 'in the week’s colour');
    eq(count(html, /class="lex-card"/g), 2, 'the rest is unchanged: the count’s words');
    has(html, 'Daily notification', '…the notification card');
    eq(count(html, /class="lex-rot-row"/g), 4, '…the rotation');

    const own = render(h(Today, todayProps({ topicOverrides: { 5: 'Mein Samstag.\nZweite Zeile & mehr' } }, SAT)));
    has(own, `<p class="lex-topic-text" lang="">${esc('Mein Samstag.\nZweite Zeile & mehr')}</p>`, 'a rewrite replaces it on Today too, verbatim, lang unknown');
    hasNot(own, `>${esc(DEFAULT_TOPICS[5].it)}</p>`, 'and the default is gone');
    has(own, 'In Italiano', 'the week is still Italian: that is what you write in');

    const bare = render(h(Today, { ...todayProps({}, SAT), topic: '' }));
    hasNot(bare, 'class="lex-topic"', 'no topic, no card');
  }

  // --- the settings: seven fields in the Language weeks card ----------------------------
  {
    const html = render(h(Today, todayProps({}, SAT)));
    const card = html.slice(html.indexOf('class="card lex-rotation"'));
    ok(card.indexOf('Language weeks') >= 0 && card.indexOf('Daily topics') > card.indexOf('lex-rot-row'), 'the fields sit in the Language weeks card, under the rotation');
    eq(count(card, /<textarea/g), 7, 'seven text fields');
    eq([...card.matchAll(/<label for="lex-topic-(\d)">(\w+)<\/label>/g)].map(m => [Number(m[1]), m[2]]), DAYS.map((d, i) => [i, d]), 'labelled Monday … Sunday, each tied to its field');
    const values = [...card.matchAll(/<textarea id="lex-topic-(\d)"[^>]*>([^<]*)<\/textarea>/g)].map(m => [Number(m[1]), m[2]]);
    eq(values, DEFAULT_TOPICS.map((t, i) => [i, esc(t[FIELD_LANG])]), 'pre-filled with each day’s default in English');
    eq(count(card, /<textarea [^>]*lang="en"/g), 7, 'each field says it is English');
    eq(count(card, /class="lex-topic-default" tabindex="-1">default</g), 7, 'every day marked as its default');
    eq([...card.matchAll(/<textarea id="lex-topic-(\d)" class="lex-topic-input" rows="2" aria-describedby="lex-topic-state-(\d)"/g)].filter(m => m[1] === m[2]).length, 7,
      'each field is described by its own state');
    eq(count(card, /<span id="lex-topic-state-\d" class="lex-topic-default"/g), 7, '…which, for a default day, is the visible marker');
    eq(count(card, /lex-topic-reset/g), 0, 'nothing to reset yet');
    hasNot(card, 'Reset all topics', 'and no reset-all');
    has(card, 'Your text appears exactly as you write it', 'the note: your text shows as written');
    has(card, 'never translated', '…and is never translated');
    eq(count(card, /class="lex-topic-today"/g), 1, 'one day marked today');
    ok(/<label for="lex-topic-5">Saturday<\/label><span class="lex-topic-today">today<\/span>/.test(card), 'and it is Saturday');

    const s = { topicOverrides: { 1: 'Erzähl was <Neues> & Altes', 5: 'Scrivi a tua nonna.' } };
    const own = render(h(Today, todayProps(s, SAT)));
    const ocard = own.slice(own.indexOf('class="card lex-rotation"'));
    has(ocard, `<textarea id="lex-topic-1" class="lex-topic-input" rows="2" aria-describedby="lex-topic-state-1" lang="">${esc(s.topicOverrides[1])}</textarea>`, 'a rewritten day’s field holds your text, language unknown');
    has(ocard, '<span id="lex-topic-state-1" class="sr-only">your own</span>', 'and is described as your own to a screen reader');
    has(ocard, '<li class="lex-topic-field is-own"><div class="lex-topic-field-head"><label for="lex-topic-1">', 'and is marked as yours');
    eq(count(ocard, /class="lex-topic-field is-own"/g), 2, 'exactly the two rewritten days');
    eq(count(ocard, /aria-label="Reset (\w+) to its default topic"/g), 2, 'each with its own Reset');
    eq([...ocard.matchAll(/aria-label="Reset (\w+) to its default topic"/g)].map(m => m[1]), ['Tuesday', 'Saturday'], 'on Tuesday and Saturday');
    eq(count(ocard, /class="lex-topic-default" tabindex="-1">default</g), 5, 'the other five still default');
    has(ocard, `<textarea id="lex-topic-0" class="lex-topic-input" rows="2" aria-describedby="lex-topic-state-0" lang="en">${esc(DEFAULT_TOPICS[0].en)}</textarea>`, 'and still show theirs');
    has(ocard, '<span class="lex-topics-sizer" aria-hidden="true">Reset all topics</span><span>Reset all topics</span></button>', 'reset-all offered once anything is yours (sized by an invisible copy of its label)');
    hasNot(ocard, 'lex-topics-confirm', 'not yet asking');
    hasNot(ocard, '>Keep them<', 'and nothing to keep yet');
    hasNot(ocard, 'lex-topics-cleared', 'no "back on its default" line before a reset');
  }

  // --- what a field stores, end to end ---------------------------------------------------
  {
    // the field's onChange goes through withOverride and onTopics stores it in
    // vocab.settings; render what the next paint sees
    let settings = {};
    const type = (i, text) => { settings = { ...settings, topicOverrides: withOverride(topicOverridesOf(settings), i, text) }; };
    type(5, 'Mein eigener Samstag');
    eq(settings.topicOverrides, { 5: 'Mein eigener Samstag' }, 'typing stores that day');
    const dash = render(h(WeekGlance, { ...weekView(settings, SAT), onPick: noop, onOpen: noop }));
    const today = render(h(Today, todayProps(settings, SAT)));
    has(dash, '>Mein eigener Samstag</span>', 'the dashboard shows it…');
    has(today, '<p class="lex-topic-text" lang="">Mein eigener Samstag</p>', '…and Today, in place of the default');
    type(5, DEFAULT_TOPICS[5].en);
    eq(settings.topicOverrides, {}, 'putting the English default back is the default again');
    has(render(h(Today, todayProps(settings, SAT))), `lang="it">${esc(DEFAULT_TOPICS[5].it)}</p>`, '…which shows in the week’s language once more');
    type(5, DEFAULT_TOPICS[5].de);
    has(render(h(Today, todayProps(settings, SAT))), `<p class="lex-topic-text" lang="">${esc(DEFAULT_TOPICS[5].de)}</p>`, 'typing another language’s default pins it, as written');
    type(5, '');
    eq(settings.topicOverrides, {}, 'emptying the field is the default');
  }

  // --- the dashboard hosts it ------------------------------------------------------------
  ok(typeof vocab.Glance === 'function', 'Lexicon still offers its dashboard Glance');

  console.log(failed ? `\n${failed} FAILED` : '\nall passed');
  process.exit(failed ? 1 : 0);
}
main();
