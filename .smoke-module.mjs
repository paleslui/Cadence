// scratch: the Lexicon module's contract with the skeleton — todayChecks and
// summary — run against a fake Preferences store. These are what the dashboard
// and the planner call; the Arcade must not have disturbed either.
import vocab from './src/modules/vocab/index.jsx';
import { storage } from './src/services/storage.js';
import { scheduler } from './src/services/scheduler.js';
import { LABELS, LANGS, allEntries } from './src/modules/vocab/deck.js';
import data from './src/modules/vocab/words.json';
import { applyResult } from './src/modules/vocab/levels.js';
import { dateKey } from './src/modules/vocab/engine.js';
import { languageForWeek } from './src/modules/vocab/weeks.js';

let failed = 0;
const ok = (cond, name) => { if (!cond) { failed++; console.log('FAIL  ' + name); } else console.log('ok    ' + name); };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), `${name}  (${JSON.stringify(a)} vs ${JSON.stringify(b)})`);

const ctx = { storage, scheduler, navigate: () => {}, refresh: () => {}, modules: [] };

// --- the module still declares what the skeleton expects -------------------
eq(vocab.id, 'vocab', 'the module keeps its id');
ok(typeof vocab.Screen === 'function', 'it has a Screen');
ok(typeof vocab.todayChecks === 'function', 'and a todayChecks hook');
ok(typeof vocab.summary === 'function', 'and a summary hook');
ok(vocab.title && vocab.tagline && vocab.accent && vocab.glyph, 'and its tile fields');

// --- todayChecks -----------------------------------------------------------
{
  const checks = await vocab.todayChecks(ctx);
  eq(checks.length, 1, 'one daily check');
  eq(checks[0].id, 'vocab-daily', 'with its stable id');
  eq(checks[0].group, 'daily', 'in the daily group');
  eq(checks[0].done, false, 'not done yet');
  // one language — this week's (Language Weeks); with nothing saved, the
  // default rotation's language for the week, four words of it
  const week = LABELS[languageForWeek(new Date())];
  ok(checks[0].label.startsWith(`4 ${week} words: `), `labelled with the day’s words in this week’s ${week} (${checks[0].label})`);
  eq(checks[0].label.split(', ').length, 4, 'all four of them');
  ok(typeof checks[0].toggle === 'function', 'and tickable from elsewhere');

  await checks[0].toggle(ctx);
  const after = await vocab.todayChecks(ctx);
  eq(after[0].done, true, 'ticking it marks today learned');
  eq(await storage.get('vocab.learned'), { [dateKey()]: true }, 'and writes the day to storage');

  await after[0].toggle(ctx);
  eq((await vocab.todayChecks(ctx))[0].done, false, 'ticking again unmarks it');
}

// --- summary ---------------------------------------------------------------
{
  const before = await vocab.summary(ctx);
  eq(before.length, 2, 'two lines for the tile');
  eq(before[0], 'Not done today', 'the first says whether today is done');
  ok(!before[1].includes('+3'), 'and says nothing about +3 with no practice');

  // practise a few words: three to +3, one to -1
  const deck = allEntries();
  let stats = {};
  for (const e of deck.slice(0, 3)) for (let i = 0; i < 3; i++) stats = applyResult(stats, e, true);
  stats = applyResult(stats, deck[5], false);
  await storage.set('vocab.stats', stats);

  const after = await vocab.summary(ctx);
  // out of the whole bank, as words.json holds it
  const bank = LANGS.reduce((n, l) => n + (data.entries[l] || []).length, 0);
  ok(after[1].includes(`4/${bank} practised`), `it counts what has been practised (${after[1]})`);
  ok(after[1].includes('3 at +3'), 'and how many have reached +3');

  await storage.set('vocab.learned', { [dateKey()]: true });
  eq((await vocab.summary(ctx))[0], 'Done today', 'and notices when today is done');
}

// --- the settings record the Arcade writes into ----------------------------
{
  await storage.set('vocab.settings', { notify: false, hour: 20, scope: 'today' });
  const { normaliseArcade } = await import('./src/modules/vocab/games.js');
  const saved = await storage.get('vocab.settings');
  ok(normaliseArcade(saved.arcade).game, 'a settings record predating the Arcade still yields a selection');
  eq(saved.hour, 20, 'and keeps the notification hour it already had');
}

// --- the stats key is the one sync carries ---------------------------------
{
  const { COLLECTIONS } = await import('./src/services/sync.js');
  const keys = COLLECTIONS.map(c => c.key);
  ok(keys.includes('vocab.stats'), 'vocab.stats is still a synced collection');
  ok(keys.includes('vocab.learned'), 'and so is vocab.learned');
  ok(!keys.includes('vocab.settings'), 'while settings stay on the device');
  const statsRule = COLLECTIONS.find(c => c.key === 'vocab.stats');
  const merged = statsRule.merge({ 'de:x': { seen: 1, level: 2 } }, { 'de:x': { seen: 3, level: 1 } });
  eq(merged['de:x'], { seen: 3, level: 2 }, 'and its merge rule carries the level through');
}

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
