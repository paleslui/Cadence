// The skeleton after Habits left: the registry, the sync collections, the
// start-up tidy of what the removed module left in storage, and the shell's
// first paint. retireOrphanedKeys deletes stored data on every start, so its
// guards — only listed keys, only when present, failures swallowed — are
// pinned here.
//
// Run from the repo root (CJS bundle; every @capacitor/* plugin aliased to the stub):
//   npx esbuild .smoke-app.mjs --bundle --platform=node --format=cjs \
//     --jsx=automatic --loader:.js=jsx --loader:.json=json \
//     --alias:@capacitor/preferences=./.smoke-capacitor.mjs \
//     --alias:@capacitor/local-notifications=./.smoke-capacitor.mjs \
//     --alias:@capacitor/core=./.smoke-capacitor.mjs \
//     --alias:@capacitor/filesystem=./.smoke-capacitor.mjs \
//     --alias:@capacitor/share=./.smoke-capacitor.mjs \
//     --outfile=/tmp/smoke-app.cjs && node /tmp/smoke-app.cjs
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import App, { RETIRED_KEYS, retireOrphanedKeys } from './src/App.jsx';
import { MODULES, getModule } from './src/modules/index.js';
import { SYNCED_KEYS } from './src/services/sync.js';
import { storage } from './src/services/storage.js';
import { buildBackup } from './src/services/backup.js';

let failed = 0;
const ok = (cond, name) => { if (!cond) { failed++; console.log('FAIL  ' + name); } else console.log('ok    ' + name); };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), `${name}  (${JSON.stringify(a)} vs ${JSON.stringify(b)})`);

async function main() {
  // --- the registry and sync ---------------------------------------------------
  eq(MODULES.map(m => m.id), ['planner', 'calendar', 'notes', 'reminders'], 'the registry, in tile order');
  ok(getModule('habits') === null, 'there is no habits module');
  ok(!SYNCED_KEYS.some(k => k.startsWith('habits')), 'and nothing of it syncs');

  // --- the start-up tidy --------------------------------------------------------
  eq(RETIRED_KEYS, ['habits.items', 'vocab.learned', 'vocab.stats', 'vocab.settings'], 'habits and the three Lexicon keys are retired');
  await storage.clear();
  await storage.set('habits.items', [{ id: 'hab_1', title: 'Run', days: { '2026-10-01': true } }]);
  await storage.set('planner.items', [{ id: 'keep' }]);
  await storage.set('vocab.settings', { notify: true });
  eq(await retireOrphanedKeys(), 2, 'removes both orphaned keys when they are there');
  ok(!(await storage.keys()).includes('habits.items'), 'habits.items is gone from storage');
  ok(!(await storage.keys()).includes('vocab.settings'), 'and so is vocab.settings');
  eq((await storage.keys()).sort(), ['planner.items'], 'and nothing else was touched');
  eq(await storage.get('planner.items'), [{ id: 'keep' }], 'the planner’s records intact');
  eq(await retireOrphanedKeys(), 0, 'a second start does nothing');
  ok(!('habits.items' in (await buildBackup()).data), 'a backup taken after it carries no habits');

  let removes = 0;
  await retireOrphanedKeys({ keys: async () => ['planner.items', 'notes.items'], remove: async () => { removes++; } });
  eq(removes, 0, 'remove is only called for a key that exists');
  eq(await retireOrphanedKeys({ keys: async () => { throw new Error('no listing'); }, remove: async () => {} }), 0,
    'a store that cannot list its keys is left alone, without throwing');
  eq(await retireOrphanedKeys({ keys: async () => ['habits.items'], remove: async () => { throw new Error('locked'); } }), 0,
    'a failed remove is swallowed (and tried again next start)');

  // --- the shell's first paint -----------------------------------------------------
  const html = renderToStaticMarkup(h(App)).replace(/<!-- -->/g, '');
  ok(html.includes('class="dashboard'), 'the app opens on the dashboard');
  ok(!/lexicon|week-glance|vocab/i.test(html), 'and no trace of Lexicon');
  ok(!/habit/i.test(html), 'and no trace of habits');
  eq((html.match(/class="tile[ "]/g) || []).length, MODULES.length, 'one tile per module');

  console.log(failed ? `\n${failed} FAILED` : '\nall passed');
  process.exit(failed ? 1 : 0);
}
main();
