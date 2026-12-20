// App.jsx — the skeleton root. Owns navigation, the live clock, the pending-
// trigger feed, and builds the ModuleContext that every module receives.
import { useEffect, useMemo, useState, useCallback } from 'react';
import { storage } from './services/storage.js';
import { scheduler } from './services/scheduler.js';
import { MODULES, getModule } from './modules/index.js';
import { Dashboard } from './components/Dashboard.jsx';
import { Settings } from './components/Settings.jsx';
import { syncNow } from './services/sync.js';
import { drainWidgetOps, updateWidget } from './services/widget.js';
import { reconcileDayReview } from './services/dayReview.js';
import { Icon } from './components/Icons.jsx';

// Storage keys left behind by modules that no longer exist. Habits was removed
// in 2026-10 and Lexicon (vocab) in 2026-12 (git history keeps both): sync
// stopped carrying their keys the moment they left COLLECTIONS, but the records
// were still on the device and every backup would have carried them on. Cleared at start, defensively — only
// a key that is actually there is touched, and a failure is swallowed, since
// tidying must never stand between you and the app. Idempotent, so it simply
// runs on every start instead of keeping a "done" flag: a backup restored from
// before the removal is tidied the same way on the reload that follows it.
export const RETIRED_KEYS = ['habits.items', 'vocab.learned', 'vocab.stats', 'vocab.settings'];

export async function retireOrphanedKeys(store = storage) {
  let removed = 0;
  try {
    const present = new Set(await store.keys());
    for (const key of RETIRED_KEYS) {
      if (!present.has(key)) continue;
      try { await store.remove(key); removed++; } catch { /* try again next start */ }
    }
  } catch { /* no key listing here — nothing to tidy */ }
  return removed;
}

export default function App() {
  const [active, setActive] = useState(null);     // module id or null (dashboard)
  const [params, setParams] = useState(null);    // optional state to open a module at
  const [now, setNow] = useState(new Date());
  const [upcoming, setUpcoming] = useState([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [theme, setTheme] = useState('dark');
  const [showSettings, setShowSettings] = useState(false);
  const [alarmState, setAlarmState] = useState('granted');
  const [dataVersion, setDataVersion] = useState(0);

  // Hydration-time housekeeping: drop what removed modules left in storage.
  useEffect(() => { retireOrphanedKeys(); }, []);

  // Theme: saved choice wins, otherwise follow the system. Applied as a data
  // attribute on <html> so all styling is a pure CSS concern.
  useEffect(() => {
    storage.get('app.theme').then(saved => {
      if (saved === 'light' || saved === 'dark') { setTheme(saved); return; }
      const prefersLight = typeof window !== 'undefined'
        && window.matchMedia
        && window.matchMedia('(prefers-color-scheme: light)').matches;
      setTheme(prefersLight ? 'light' : 'dark');
    }).catch(() => {});
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'light' ? '#f6f3ee' : '#16151a');
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme(prev => {
      const next = prev === 'dark' ? 'light' : 'dark';
      storage.set('app.theme', next).catch(() => {});
      return next;
    });
  }, []);

  const navigate = useCallback((id, p = null) => { setActive(id); setParams(p); }, []);
  const refresh = useCallback(() => setRefreshKey(k => k + 1), []);

  // Shared spine handed to every module — dependency injection, not globals.
  // dataVersion is part of the context identity on purpose: when a sync rewrites
  // storage underneath us, changing it forces modules to reload their data.
  const ctx = useMemo(
    () => ({ storage, scheduler, navigate, refresh, modules: MODULES, dataVersion }),
    [navigate, refresh, dataVersion]
  );

  // Widget ticks first, always (stage 2): taps on the home-screen widget wait
  // as plaintext pending ops — the widget can't decrypt the store — so every
  // snapshot rewrite is preceded by a drain, or a queued tick would be painted
  // over by pre-reconcile data and the row would visibly revert. Folding them
  // in goes through the planner's own toggle path, silently; when it changed
  // data, dataVersion tells the in-app views to reload. Off Android both
  // halves are no-ops.
  const drainThenPaintWidget = useCallback(async () => {
    const drained = await drainWidgetOps().catch(() => 0);
    if (drained) setDataVersion(v => v + 1);
    await updateWidget().catch(() => {});
  }, []);

  // The context the skeleton itself runs module hooks with outside a render.
  // Built from the stable parts only, on purpose: ctx changes identity with
  // dataVersion, and a runSync depending on it would re-run on every sync it
  // caused.
  const hookCtx = useMemo(
    () => ({ storage, scheduler, navigate, refresh, modules: MODULES }),
    [navigate, refresh]
  );

  // Write down what the clock has already decided (the contract's
  // `reconcile`): a task event whose planned end passed while the app was
  // closed is ended at that planned end, and the next one announced. When a
  // module wrote anything, open views reload and a sync is queued to carry it.
  const reconcileModules = useCallback(async () => {
    let moved = false;
    for (const m of MODULES) {
      if (!m.reconcile) continue;
      try { if (await m.reconcile(hookCtx)) moved = true; } catch { /* a module must not break the app */ }
    }
    // The day-review alarm isn't a module of its own — it reads the planner and
    // the settings and keeps its one native alarm fresh. Same cadence; never a
    // "moved" (device-local bookkeeping, nothing a view or sync shows).
    try { await reconcileDayReview(hookCtx); } catch { /* must not break the app */ }
    if (moved) { setDataVersion(v => v + 1); refresh(); }
    return moved;
  }, [hookCtx, refresh]);

  const runSync = useCallback(async () => {
    // Drain + repaint before the network round-trip: the date may have rolled
    // over while backgrounded, and a drained tick should read back from a
    // fresh authoritative snapshot immediately, however slow sync is. Sync
    // then carries the reconciled items up.
    await drainThenPaintWidget();
    const r = await syncNow().catch(() => null);
    if (r?.ok) setDataVersion(v => v + 1);
    // Even a FAILED sync may have rewritten storage: it merges remote data in
    // locally before pushing, so an offline/conflicted push still leaves new
    // ticks behind. dataVersion only moves on success (in-app views reload on
    // the next natural refresh), but the widget would otherwise show the
    // pre-merge state until the next open — so it re-reads after every attempt.
    updateWidget().catch(() => {});
    // After the merge, not before: what the other device did (started a run,
    // ended one) changes what the clock has decided here. runSync is what
    // runs at start and on every return to the foreground, so this is also
    // the start/foreground reconcile.
    await reconcileModules();
    return r;
  }, [drainThenPaintWidget, reconcileModules]);

  // Sync when the app starts and whenever it comes back to the foreground —
  // the two moments the other device is most likely to have moved on, and
  // (stage 2) the two moments widget ticks are waiting to be reconciled.
  // runSync also refreshes the widget snapshot at both, post-drain.
  useEffect(() => {
    runSync();
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      runSync();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [runSync]);

  // And shortly after edits settle, so changes don't sit on one device for long.
  useEffect(() => {
    if (!refreshKey) return;
    const t = setTimeout(() => { runSync(); }, 4000);
    return () => clearTimeout(t);
  }, [refreshKey, runSync]);

  // Home-screen widget: rewrite its plaintext snapshot of today's plan whenever
  // the data may have moved — right after every edit (refreshKey, no debounce:
  // a widget lagging behind a tick reads as broken) and after every sync that
  // rewrote storage (dataVersion). Draining first also picks up ticks made
  // while the app never left the foreground (split-screen): the next edit
  // folds them in instead of painting over them. NOT on mount: the start-up
  // pass happens in runSync — running both would race the same queue for no
  // gain. (A drain that applies something bumps dataVersion, re-running this
  // effect once more as a cheap no-op drain.) A no-op off Android.
  useEffect(() => {
    if (!refreshKey && !dataVersion) return;
    drainThenPaintWidget();
  }, [refreshKey, dataVersion, drainThenPaintWidget]);

  // Exact-alarm setting: re-checked whenever the app comes back to the front,
  // since changing it happens in system settings and restarts the app.
  useEffect(() => {
    const check = () => scheduler.exactAlarmState().then(setAlarmState).catch(() => {});
    check();
    document.addEventListener('visibilitychange', check);
    return () => document.removeEventListener('visibilitychange', check);
  }, []);

  // Live clock.
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000 * 20);
    return () => clearInterval(t);
  }, []);

  // …and on its tick, so a planned end passing while the app is open is
  // written down within the minute, not at the next return to the foreground.
  // Cheap when nothing is due: a read, a pure reconcile, and the alarm book.
  useEffect(() => { reconcileModules(); }, [now, reconcileModules]);

  // Day spine = what the OS has queued + timed entries modules contribute today.
  // Every row carries the module it came from (`source`): an OS trigger names
  // its own in `extra.module`, a timeline entry is named by whoever offered it.
  // The dashboard uses it to honour a module's `offSpine` opt-out — collected
  // here, filtered there, so neither end has to know which module that is.
  useEffect(() => {
    let alive = true;
    (async () => {
      let list = [];
      try { list = await scheduler.pending(); } catch { /* web fallback */ }
      const rows = list.map(n => ({
        id: 'n' + n.id, at: n.at, label: n.body || n.title, source: n.extra?.module || null
      }));
      for (const m of MODULES) {
        if (!m.timeline) continue;
        try {
          const extra = await m.timeline(ctx);
          (extra || []).forEach(e => rows.push({
            id: m.id + ':' + e.id, at: new Date(e.at), label: e.label, source: m.id
          }));
        } catch { /* a module must not break the dashboard */ }
      }
      const future = rows.filter(r => r.at && r.at > new Date()).sort((a, b) => a.at - b.at);
      if (alive) setUpcoming(future);
    })();
    return () => { alive = false; };
  }, [ctx, refreshKey, now]);

  const mod = active ? getModule(active) : null;

  return (
    <div className="app">
      {showSettings ? (
        <>
          <header className="mod-head">
            <button className="iconbtn" onClick={() => setShowSettings(false)} aria-label="Back">
              <Icon name="back" />
            </button>
            <h1 className="mod-title">Settings</h1>
          </header>
          <main className="mod-main screen-enter">
            <Settings theme={theme} onToggleTheme={toggleTheme}
              alarmState={alarmState}
              onFixAlarms={() => scheduler.openExactAlarmSettings()}
              onSynced={() => setDataVersion(v => v + 1)} />
          </main>
        </>
      ) : mod ? (
        <>
          <header className="mod-head" style={{ '--accent': mod.accent }}>
            <button className="iconbtn" onClick={() => { setActive(null); setParams(null); }} aria-label="Back">
              <Icon name="back" />
            </button>
            <h1 className="mod-title">{mod.title}</h1>
          </header>
          <main className="mod-main screen-enter" key={mod.id}>
            {mod.Screen
              ? <mod.Screen ctx={ctx} params={params} onParamsUsed={() => setParams(null)} />
              : <p className="empty">This module has no screen yet.</p>}
          </main>
        </>
      ) : (
        <Dashboard ctx={ctx} now={now} upcoming={upcoming} refreshKey={refreshKey}
          theme={theme} onToggleTheme={toggleTheme}
          onOpenSettings={() => setShowSettings(true)}
          alarmState={alarmState}
          onFixAlarms={() => scheduler.openExactAlarmSettings()} />
      )}
    </div>
  );
}
