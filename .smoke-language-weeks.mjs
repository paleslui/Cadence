// Language Weeks on screen and in the alarm: the Week tab, the dashboard's
// glance with its dropdown, the Today tab under an override, and — the one
// promise that matters most — that the notification, the Today tab and the
// dashboard always carry the same words. Rendered to markup on the first paint
// (useState initialisers, no effects), the way every other surface is checked.
//
// Run from the repo root (CJS bundle: react-dom/server's dynamic require
// dies in an ESM one; every @capacitor/* plugin aliased to the stub):
//   npx esbuild .smoke-language-weeks.mjs --bundle --platform=node --format=cjs \
//     --jsx=automatic --loader:.js=jsx --loader:.json=json \
//     --alias:@capacitor/preferences=./.smoke-capacitor.mjs \
//     --alias:@capacitor/local-notifications=./.smoke-capacitor.mjs \
//     --alias:@capacitor/core=./.smoke-capacitor.mjs \
//     --alias:@capacitor/filesystem=./.smoke-capacitor.mjs \
//     --alias:@capacitor/share=./.smoke-capacitor.mjs \
//     --outfile=/tmp/smoke-language-weeks.cjs && node /tmp/smoke-language-weeks.cjs
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import vocab, {
  ROTATION, alarmBasis, orderOf, orderPatch, scheduleAlarms, weekLangOf, weekPatch, weekView, wordsFor
} from './src/modules/vocab/index.jsx';
import { Week } from './src/modules/vocab/Week.jsx';
import { WeekGlance } from './src/modules/vocab/WeekGlance.jsx';
import { Today } from './src/modules/vocab/Today.jsx';
import { ACCENTS, LABELS } from './src/modules/vocab/deck.js';
import { dateKey } from './src/modules/vocab/engine.js';
import {
  ANCHOR_MONDAY, DEFAULT_ORDER, languageForWeek, overrideFor, weekKey
} from './src/modules/vocab/weeks.js';
import { MODULES } from './src/modules/index.js';
import { Dashboard } from './src/components/Dashboard.jsx';
import { storage } from './src/services/storage.js';
import { scheduler } from './src/services/scheduler.js';
import { SYNCED_KEYS } from './src/services/sync.js';

let failed = 0;
const ok = (cond, name) => { if (!cond) { failed++; console.log('FAIL  ' + name); } else console.log('ok    ' + name); };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), `${name}  (${JSON.stringify(a)} vs ${JSON.stringify(b)})`);
const render = el => renderToStaticMarkup(el).replace(/<!-- -->/g, '');
const has = (html, needle, name) => ok(html.includes(needle), name + (html.includes(needle) ? '' : `  — no "${needle}"`));
const hasNot = (html, needle, name) => ok(!html.includes(needle), name + (html.includes(needle) ? `  — found "${needle}"` : ''));
const count = (html, re) => (html.match(re) || []).length;
const noop = () => {};
// React escapes the apostrophe-free text as-is, but & < > " in a definition
// would come back as entities — compare against the escaped form.
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// A Saturday in the anchor week (2026-W42, Italian) and the Monday after it.
const SAT = new Date(2026, 9, 17, 9, 30);
const MON = new Date(2026, 9, 19, 9, 30);

async function main() {
  // --- the registry and the settings record ---------------------------------
  ok(typeof vocab.Glance === 'function', 'Lexicon offers a dashboard Glance');
  eq(ROTATION, DEFAULT_ORDER, 'the default rotation is IT → DE → EN → FR');
  eq(orderOf({}), DEFAULT_ORDER, 'no stored order reads as the default');
  eq(orderOf({ order: ['fr', 'en'] }), ['fr', 'en', 'it', 'de'], 'a partial order is made whole');
  ok(!SYNCED_KEYS.includes('vocab.settings'), 'the rotation and the override stay on the device (not synced)');
  ok(!SYNCED_KEYS.some(k => /week/i.test(k)), 'and no week state syncs under any other key');

  // --- the week's language drives the day's words ----------------------------
  {
    const v = weekView({}, SAT);
    eq([v.week, v.lang, v.scheduled, v.overridden, v.count], ['2026-W42', 'it', 'it', false, 4], 'Saturday of W42: Italian, from the rotation, four words');
    ok(v.words.length === 4 && v.words.every(w => w.lang === 'it'), 'four Italian words');
    eq(weekView({}, MON).lang, 'de', 'Monday after: German');
    eq(weekView({ order: ['fr', 'it', 'de', 'en'] }, SAT).lang, 'fr', 'another order: its first language opens the anchor week');
    eq(weekView({ count: 2 }, SAT).words.length, 2, 'the count still decides how many');
    eq(weekView({ lang: 'fr' }, SAT).lang, 'it', 'an older build’s fixed `lang` is no longer read');
  }

  // --- the override: this week only ------------------------------------------
  {
    const patch = weekPatch({}, 'en', SAT);
    eq(patch, { weekOverride: { weekKey: '2026-W42', lang: 'en' } }, 'picking English stores an override for this week');
    const s = { ...patch };
    const v = weekView(s, SAT);
    eq([v.lang, v.scheduled, v.overridden], ['en', 'it', true], 'the week now shows English, the rotation still says Italian');
    ok(v.words.every(w => w.lang === 'en'), 'and its words are English');
    eq(languageForWeek(SAT, orderOf(s), ANCHOR_MONDAY), 'it', 'languageForWeek — the rotation — is unchanged');
    eq(weekView(s, MON).lang, 'de', 'next Monday the override is ignored');
    eq(weekView(s, new Date(2026, 9, 26)).lang, 'en', '…and the rotation reaches English in its own turn');
    eq(weekPatch(s, 'it', SAT), { weekOverride: null }, 'picking the rotation’s own language clears it');
    eq(weekPatch(s, 'xx', SAT), {}, 'an unknown language changes nothing');
    eq(wordsFor(s, SAT), weekView(s, SAT).words, 'wordsFor and weekView agree');
    eq(weekLangOf(s, SAT), 'en', 'weekLangOf agrees');
  }

  // --- the Week tab ------------------------------------------------------------
  {
    const html = render(h(Week, { today: SAT, order: DEFAULT_ORDER, override: null }));
    has(html, 'class="lex-week-lang"', 'Week tab paints the language on first render');
    has(html, '>Italiano</h2>', 'this week is Italiano');
    has(html, '--accent:' + ACCENTS.it, 'in Italian’s accent');
    has(html, 'Week 42', 'it names the week');
    has(html, 'until Sunday', 'and says how long');
    eq(count(html, /class="lex-week-row"/g), 3, 'three weeks coming up');
    const rows = [...html.matchAll(/class="lex-week-row-lang" lang="(\w+)"/g)].map(m => m[1]);
    eq(rows, ['de', 'en', 'fr'], 'German, English, French next');
    has(html, 'Italiano → Deutsch → English → Français', 'the rotation is spelled out');
    hasNot(html, '<button', 'nothing to press: the tab only shows');

    const over = render(h(Week, { today: SAT, order: DEFAULT_ORDER, override: { weekKey: '2026-W42', lang: 'fr' } }));
    has(over, '>Français</h2>', 'with an override, this week shows it');
    has(over, 'the rotation had Italiano', 'and says what the rotation had');
    eq([...over.matchAll(/class="lex-week-row-lang" lang="(\w+)"/g)].map(m => m[1]), ['de', 'en', 'fr'], 'the weeks after are the rotation’s');
    const later = render(h(Week, { today: MON, order: DEFAULT_ORDER, override: { weekKey: '2026-W42', lang: 'fr' } }));
    has(later, '>Deutsch</h2>', 'the week after, the override is gone');
    hasNot(later, 'Changed for this week', 'with no note about it');
    const other = render(h(Week, { today: SAT, order: ['en', 'fr', 'it', 'de'], override: null }));
    has(other, '>English</h2>', 'another order: English opens the anchor week');
  }

  // --- the dashboard glance -------------------------------------------------------
  {
    const v = weekView({ count: 3 }, SAT);
    const html = render(h(WeekGlance, { ...v, onPick: noop, onOpen: noop }));
    has(html, 'class="week-glance"', 'the glance renders on first paint');
    has(html, '--accent:' + ACCENTS.it, 'in the week’s colour');
    has(html, 'class="glance-lang" lang="it">Italiano<', 'with the week’s language');
    has(html, '>W42<', 'and the week number');
    eq(count(html, /class="glance-word"/g), 3, 'and exactly `count` words (3)');
    for (const w of v.words) has(html, `>${esc(w.w)}<`, `word shown: ${w.w}`);
    has(html, 'aria-expanded="false"', 'the dropdown starts closed');
    hasNot(html, 'class="glance-menu"', 'with no menu painted');

    const open = render(h(WeekGlance, { ...v, initialOpen: true, onPick: noop, onOpen: noop }));
    has(open, 'aria-expanded="true"', 'opened, it says so');
    eq(count(open, /class="glance-option[ "]/g), 4, 'four languages to choose from');
    for (const l of DEFAULT_ORDER) has(open, `--chip:${ACCENTS[l]}`, `${LABELS[l]} in its own colour`);
    eq([...open.matchAll(/class="glance-option-label" lang="(\w+)"/g)].map(m => m[1]), DEFAULT_ORDER, 'listed in rotation order');
    eq(count(open, /aria-pressed="true"/g), 1, 'exactly one is the current one');
    has(open, 'class="glance-option on" style="--chip:' + ACCENTS.it, 'and it is Italian');
    has(open, '>rotation<', 'the rotation’s own language is marked');
    has(open, 'until Sunday', 'the menu says the change is for this week only');

    const ov = weekView({ count: 2, weekOverride: { weekKey: '2026-W42', lang: 'de' } }, SAT);
    const ovHtml = render(h(WeekGlance, { ...ov, initialOpen: true, onPick: noop, onOpen: noop }));
    has(ovHtml, 'class="glance-lang" lang="de">Deutsch<', 'an override shows on the dashboard');
    has(ovHtml, 'this week only', 'labelled as this week only');
    has(ovHtml, 'back to rotation', 'with the way back marked on Italian');
    eq(count(ovHtml, /class="glance-word"/g), 2, 'and its two German words');
    for (const w of ov.words) ok(w.lang === 'de' && ovHtml.includes(`>${esc(w.w)}<`), `German word shown: ${w.w}`);

    const pending = render(h(WeekGlance, { pending: true }));
    has(pending, 'is-pending', 'while loading, a frame holds the place');
    hasNot(pending, 'glance-word', 'with no words in it yet');
  }

  // --- the Today tab under an override ---------------------------------------------
  {
    const s = { notify: true, hour: 20, scope: 'today', count: 2, weekOverride: { weekKey: weekKey(), lang: 'fr' } };
    const v = weekView(s);
    const html = render(h(Today, {
      words: v.words, lang: v.lang, scheduled: v.scheduled, overridden: v.overridden, order: v.order,
      defaultOrder: ROTATION, count: v.count, done: false, streak: 0, busy: false, settings: s,
      onToggleDone: noop, onSettings: noop, onWeekLanguage: noop, onOrder: noop
    }));
    eq(count(html, /class="lex-card"/g), 2, 'Today shows the count’s words');
    for (const w of v.words) has(html, `>${esc(w.w)}</h2>`, `Today shows ${w.w}`);
    ok(v.words.every(w => w.lang === 'fr'), 'in the override’s language');
    has(html, 'class="lex-toggle-label">Week</span>', 'the language row is the week’s');
    has(html, `class="chip on" style="--chip:${ACCENTS.fr}"`, 'French is the chip that is on');
    eq(count(html, /class="chip on" style="--chip:/g), 1, 'and the only language chip on');
    if (v.scheduled !== 'fr') has(html, `the rotation had ${LABELS[v.scheduled]}`, 'and it says the rotation had another');
    has(html, 'Language weeks', 'the rotation card is there');
    eq(count(html, /class="lex-rot-row"/g), 4, 'with four rows');
    eq(count(html, /aria-label="Move [^"]+ earlier"/g), 4, 'each movable earlier');
    has(html, 'disabled="" aria-label="Move Italiano earlier"', 'except the first');
    has(html, 'disabled="" aria-label="Move Français later"', 'and not the last later');
    hasNot(html, 'lex-rot-reset', 'no reset offered on the default order');
    const moved = render(h(Today, {
      words: v.words, lang: v.lang, scheduled: v.scheduled, overridden: v.overridden, order: ['de', 'it', 'en', 'fr'],
      defaultOrder: ROTATION, count: v.count, done: false, streak: 0, busy: false, settings: s,
      onToggleDone: noop, onSettings: noop, onWeekLanguage: noop, onOrder: noop
    }));
    has(moved, 'lex-rot-reset', 'a changed order offers the reset');
  }

  // --- notification == Today == dashboard -------------------------------------------
  {
    const order = ['fr', 'it', 'de', 'en'];
    const now = new Date();
    const thisWeeks = languageForWeek(now, order, ANCHOR_MONDAY);
    const pick = order.find(l => l !== thisWeeks);
    const settings = { notify: true, hour: 23, scope: 'today', count: 3, order, weekOverride: overrideFor(pick, now, order) };
    const store = new Map();
    const scheduled = [];
    const ctx = {
      storage: { get: async (k, d) => (store.has(k) ? store.get(k) : d), set: async (k, v) => { store.set(k, v); } },
      scheduler: { permission: async () => 'granted', requestPermission: async () => true,
        schedule: async t => { scheduled.push(t); return t.id; }, cancel: async () => {} }
    };
    await scheduleAlarms(ctx, settings);
    ok(scheduled.length >= 13, `a fortnight of alarms is queued (${scheduled.length})`);
    let same = 0, overridden = 0, rotation = 0;
    for (const a of scheduled) {
      const day = new Date(a.at);
      const lang = weekLangOf(settings, day);
      const words = wordsFor(settings, day);
      const view = weekView(settings, day);
      const today = render(h(Today, {
        words, lang, scheduled: view.scheduled, overridden: view.overridden, order: view.order,
        defaultOrder: ROTATION, count: view.count, done: false, streak: 0, busy: false, settings,
        onToggleDone: noop, onSettings: noop, onWeekLanguage: noop, onOrder: noop
      }));
      const glance = render(h(WeekGlance, { ...view, onPick: noop, onOpen: noop }));
      const inAlarm = a.body.split('\n')[0].split('  ·  ');
      const onToday = [...today.matchAll(/<h2 class="lex-word" lang="\w+">([^<]+)<\/h2>/g)].map(m => m[1]);
      const onDash = [...glance.matchAll(/<span class="glance-w" lang="\w+">([^<]+)<\/span>/g)].map(m => m[1]);
      const want = words.map(w => esc(w.w));
      if (JSON.stringify(inAlarm.map(esc)) === JSON.stringify(want)
        && JSON.stringify(onToday) === JSON.stringify(want)
        && JSON.stringify(onDash) === JSON.stringify(want)
        && a.title.includes(LABELS[lang]) && a.summaryText === LABELS[lang]
        && words.every(w => w.lang === lang)) same++;
      else console.log('      mismatch on', dateKey(day), { inAlarm, onToday, onDash, title: a.title });
      if (weekKey(day) === weekKey(now)) { overridden++; ok(lang === pick, `${dateKey(day)}: this week’s alarm is in the override (${LABELS[pick]})`); }
      else { rotation++; ok(lang === languageForWeek(day, order, ANCHOR_MONDAY), `${dateKey(day)}: a later week’s alarm follows the rotation (${LABELS[lang]})`); }
    }
    eq(same, scheduled.length, 'every alarm carries exactly the words Today and the dashboard show for its day');
    ok(rotation > 0, `alarms beyond this week exist and were checked (${rotation})`);
    ok(overridden + rotation === scheduled.length, 'every alarm falls in one of the two');
    eq(scheduled.every(a => a.extra?.module === 'vocab'), true, 'all tagged as Lexicon’s');
  }

  // --- a reorder settles the override -------------------------------------------------
  {
    const now = new Date(2026, 9, 17, 9);
    const s = { weekOverride: { weekKey: '2026-W42', lang: 'de' } };
    eq(orderPatch(s, ['en', 'de', 'it', 'fr'], now), { order: ['en', 'de', 'it', 'fr'], weekOverride: s.weekOverride },
      'a reorder keeps a swap that still differs from the rotation');
    eq(orderPatch(s, ['de', 'it', 'en', 'fr'], now), { order: ['de', 'it', 'en', 'fr'], weekOverride: null },
      'and drops one the new order makes redundant');
    eq(orderPatch({}, ['fr'], now).order, ['fr', 'it', 'de', 'en'], 'a partial order is stored whole');
  }

  // --- the alarm window: stamped, rebuilt when stale, never doubled ---------------------
  {
    // a fake OS: schedule/cancel take a little while, like a native bridge does
    const mk = (delay = 0) => {
      const store = new Map();
      const live = new Map();
      const os = { asked: 0, scheduled: 0, cancelled: 0, perm: 'granted' };
      const sleep = () => new Promise(r => setTimeout(r, delay));
      const ctx = {
        storage: { get: async (k, d) => (store.has(k) ? JSON.parse(store.get(k)) : d), set: async (k, v) => { store.set(k, JSON.stringify(v)); } },
        scheduler: {
          permission: async () => os.perm,
          requestPermission: async () => { os.asked++; return false; },
          schedule: async t => { await sleep(); live.set(t.id, t); os.scheduled++; return t.id; },
          cancel: async id => { await sleep(); live.delete(id); os.cancelled++; }
        }
      };
      return { ctx, store, live, os };
    };

    // 1. the stamp
    {
      const { ctx, live } = mk();
      const settings = { notify: true, hour: 23, count: 2, order: null, weekOverride: null };
      await scheduleAlarms(ctx, settings);
      const book = await ctx.storage.get('vocab.alarms');
      eq(book.basis, alarmBasis(settings), 'a rebuilt window is stamped with what it was built from');
      eq(book.ids.length, live.size, 'and tracks every alarm it queued');
    }

    // 2. the upgrade: an older build queued a fortnight in its one fixed language
    {
      const { ctx, live, os } = mk();
      await ctx.storage.set('vocab.settings', { notify: true, hour: 23, scope: 'today', lang: 'de', count: 4 });
      for (let i = 1; i <= 14; i++) live.set(9000 + i, { id: 9000 + i, title: 'Today’s 4 Deutsch words' });
      await ctx.storage.set('vocab.alarms', { ids: [...live.keys()], through: dateKey(new Date(Date.now() + 13 * 86400000)) });
      eq(await vocab.reconcile(ctx), false, 'reconcile resolves false — nothing for views to reload or sync');
      ok(![...live.keys()].some(id => id > 9000 && id <= 9014), 'the old build’s alarms are all cancelled');
      const book = await ctx.storage.get('vocab.alarms');
      eq(book.ids.length, live.size, 'the new window is the only one queued');
      const st = { ...(await ctx.storage.get('vocab.settings')) };
      ok([...live.values()].every(a => a.title.includes(LABELS[weekLangOf(st, new Date(a.at))])),
        'and every alarm is in its week’s language, not the old fixed German');
      const before = os.scheduled;
      eq(await vocab.reconcile(ctx), false, 'a second reconcile…');
      eq(os.scheduled, before, '…schedules nothing: the stamp matches');
    }

    // 3. a background check never prompts, and leaves notify-off alone
    {
      const { ctx, os } = mk();
      os.perm = 'prompt';
      await ctx.storage.set('vocab.settings', { notify: true, hour: 23, count: 4 });
      await vocab.reconcile(ctx);
      eq([os.asked, os.scheduled], [0, 0], 'without permission, reconcile neither asks nor schedules');
      const off = mk();
      await off.ctx.storage.set('vocab.settings', { notify: false });
      await vocab.reconcile(off.ctx);
      eq(off.os.scheduled, 0, 'with notifications off, nothing');
    }

    // 4. a rebuild the app never finished — killed after queuing everything
    // but before writing the book down (here: that last write fails) — must
    // not end up beside a second set when the next start rebuilds
    {
      const { ctx, store, live } = mk();
      await ctx.storage.set('vocab.settings', { notify: true, hour: 23, count: 4 });
      const realSet = ctx.storage.set;
      let writes = 0;
      ctx.storage.set = async (k, v) => {
        if (k === 'vocab.alarms' && v && v.basis && writes++ === 0) throw new Error('killed');
        return realSet(k, v);
      };
      let died = false;
      try { await scheduleAlarms(ctx, { notify: true, hour: 23, count: 4 }); } catch { died = true; }
      ok(died, 'the first rebuild dies before its last write');
      const half = await ctx.storage.get('vocab.alarms');
      ok(half.basis === undefined && half.ids.length >= live.size, 'what it left names every alarm it queued');
      ctx.storage.set = realSet;
      await vocab.reconcile(ctx);
      const book = await ctx.storage.get('vocab.alarms');
      eq(live.size, book.ids.length, `the next start leaves one tracked window (${live.size} live)`);
      ok(live.size <= 14, 'not two');
      void store;
    }

    // 5. two rebuilds at once — the dashboard's pick still running when the
    // Screen's top-up starts — must not leave an untracked window behind
    {
      const { ctx, live } = mk(3);
      const a = { notify: true, hour: 23, count: 4, weekOverride: overrideFor('fr', new Date()) };
      const b = { notify: true, hour: 23, count: 4, weekOverride: null };
      await Promise.all([scheduleAlarms(ctx, a), scheduleAlarms(ctx, b), vocab.reconcile(ctx)]);
      const book = await ctx.storage.get('vocab.alarms');
      eq(live.size, book.ids.length, `concurrent rebuilds: every live alarm is tracked (${live.size} live)`);
      ok(live.size <= 14, 'no day carries two alarms');
      eq(book.basis, alarmBasis(b), 'and the last one asked for is the one that stands');
    }
  }

  // --- the planner's row follows the week too ------------------------------------------
  {
    await storage.clear();
    const order = DEFAULT_ORDER;
    const rot = languageForWeek(new Date(), order, ANCHOR_MONDAY);
    const pick = order.find(l => l !== rot);
    await storage.set('vocab.settings', { count: 2, weekOverride: overrideFor(pick, new Date(), order) });
    const ctx = { storage, scheduler, navigate: noop, refresh: noop, modules: MODULES };
    const [row] = await vocab.todayChecks(ctx);
    ok(row.label.startsWith(`2 ${LABELS[pick]} words: `), `the planner’s row names the week’s language (${row.label})`);
    eq(row.label.split(': ')[1], wordsFor(await storage.get('vocab.settings')).map(w => w.w).join(', '), 'and lists the same words');
    await storage.clear();
    const [plain] = await vocab.todayChecks(ctx);
    ok(plain.label.startsWith(`4 ${LABELS[rot]} words: `), `with nothing stored, the rotation’s language, four words (${plain.label})`);
  }

  // --- the dashboard hosts it, and survives it --------------------------------------------
  {
    const ctx = { storage, scheduler, navigate: noop, refresh: noop, modules: MODULES, dataVersion: 0 };
    const props = { ctx, now: SAT, upcoming: [], refreshKey: 0, theme: 'dark', onToggleTheme: noop, onOpenSettings: noop, alarmState: 'granted', onFixAlarms: noop };
    const html = render(h(Dashboard, props));
    has(html, 'week-glance is-pending', 'the dashboard hosts the glance (loading on first paint)');
    ok(html.indexOf('week-glance') > html.indexOf('spine-wrap') && html.indexOf('week-glance') < html.indexOf('class="tiles"'),
      'between the spine and the tiles');
    eq(count(html, /class="tile[ "]/g), MODULES.length, 'every tile still there');
  }

  console.log(failed ? `\n${failed} FAILED` : '\nall passed');
  process.exit(failed ? 1 : 0);
}
main();
