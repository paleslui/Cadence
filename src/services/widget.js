// widget.js — pushes the plaintext today-plan snapshot to the Android
// home-screen widget. The builder (what goes in it) is pure and lives in
// widgetSnapshot.js; this file owns the when and the how.
//
// Bridge choice: a ~60-line custom Capacitor plugin in the native project
// (WidgetBridgePlugin.java) rather than a third-party one. Both suggested
// bridges were evaluated and neither cleanly fits a Capacitor 6 app:
// capacitor-widget-bridge (kisimedia; the @kisimedia-scoped name 404s) only
// ships releases for Capacitor >= 7 and hardcodes a Java 21 toolchain where
// this project builds on 17, and alesmraz/capacitor-native-widgets is not an
// npm package at all — a Capacitor-3-era Kotlin example repo with the widget
// class hardcoded, meant to be copied by hand. The whole job is two methods
// (putString + an update broadcast), and this native project is plain Java —
// so the lightest option is those two methods in-repo, with nothing new to
// trust or track on a hardened phone.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { storage } from './storage.js';
import { deviceId } from './device.js';
import { scheduler } from './scheduler.js';
import { dateKey, isDone, todayKey } from '../modules/planner/model.js';
import { migrate as migrateAlarms } from '../modules/reminders/model.js';
import { buildWidgetSnapshot } from './widgetSnapshot.js';
import { buildCalendarSnapshot } from './calendarWidgetSnapshot.js';
import { applyWidgetOps } from './widgetOps.js';

const WidgetBridge = registerPlugin('WidgetBridge');

const ITEMS_KEY = 'planner.items';
const OPS_KEY = 'pending_ops';

// Rebuild today's snapshot from storage and hand it to the widget. Called on
// app start, on foreground, after every edit and after every sync that changed
// data (see App.jsx) — cheap enough to run unconditionally at all of them.
// On the web build this is a no-op: there is no widget, and no native bridge.
export async function updateWidget() {
  if (Capacitor.getPlatform() !== 'android') return;
  const [items, settings, entries, rawAlarms] = await Promise.all([
    storage.get('planner.items', []),
    storage.get('planner.settings', {}),
    storage.get('calendarEntries.items', []),
    storage.get('reminders.items', [])
  ]);
  // The checklist widget mirrors the checklist, so it uses the same logical
  // "today" — the day-start setting, not midnight — for which day it snapshots.
  const snapshot = buildWidgetSnapshot(items || [], settings || {}, todayKey(settings || {}));
  await WidgetBridge.setItem({ key: 'today', value: JSON.stringify(snapshot) });
  // The calendar widget keeps real dates (a calendar's business), so it snapshots
  // around the wall-clock today, not the checklist's logical day.
  const alarms = migrateAlarms(rawAlarms || []).filter(a => a.enabled);
  const cal = buildCalendarSnapshot(items || [], entries || [], alarms, new Date());
  await WidgetBridge.setItem({ key: 'cal', value: JSON.stringify(cal) });
  await WidgetBridge.reloadWidget();
}

// Fold the widget's pending tick ops into the real store (stage 2). The
// widget can't decrypt anything, so its taps sit as plaintext {id, done,
// date, ts} ops in the bridge's prefs until the app next runs — this is the
// "next runs" half. Called on start and on foreground (App.jsx), BEFORE the
// snapshot rewrite and before sync, so both carry the reconciled truth; the
// reconcile itself is silent — the UI just reflects the changed data.
//
// All the judgement lives in the pure applyWidgetOps (widgetOps.js): toggles
// go through the model's own mutation path, stamped with the op's ts so the
// existing merge settles conflicts, and impossible ops (deleted task,
// outranked by a newer change, replayed) are dropped. This function only
// wires storage and side effects to it, and never throws: a malformed queue
// is discarded, not fatal — worst case a tick is lost, never the startup.
//
// One side effect rides along: an in-app tick runs the store's syncReminder,
// which retires a completed one-off's scheduled alarms — so the drain settles
// the same debt, cancel-only (scheduling could prompt for permission, which a
// silent startup reconcile must never do) and clears the reminder fields the
// way syncReminder's `cleared` does. Accepted gap: a REPEATING task ticked on
// the widget keeps today's already-scheduled alarm (the id→day mapping isn't
// stored, and cancelling all of them would silence tomorrow too); it rings
// once for a done task, and the planner's top-up trues everything up later.
//
// Accepted race, documented rather than hidden: items are written straight to
// storage here, so a planner screen that stayed mounted across backgrounding
// still holds the pre-drain array until the caller's dataVersion bump reloads
// it (~100ms). An in-app edit inside that window persists the stale array and
// reverts the drained tick — the same window every sync write has always had
// (store.js persists whole arrays by design); the drain doesn't widen it,
// it just meets it at foreground time.
//
// Returns how many items actually changed, so the caller knows to refresh.
export async function drainWidgetOps() {
  if (Capacitor.getPlatform() !== 'android') return 0;
  try {
    const { value } = await WidgetBridge.getItem({ key: OPS_KEY });
    if (!value) return 0;

    let ops = [];
    try { ops = JSON.parse(value); } catch { /* malformed queue → just clear */ }
    if (!Array.isArray(ops)) ops = [];

    let applied = 0;
    if (ops.length) {
      const items = (await storage.get(ITEMS_KEY, [])) || [];
      const res = applyWidgetOps(items, ops, await deviceId());
      if (res.applied) {
        let next = res.items;
        for (const it of res.changed) {
          if (it.repeat && it.repeat !== 'none') continue;
          if (!isDone(it)) continue;
          const ids = it.reminderIds || (it.reminderId != null ? [it.reminderId] : []);
          if (!ids.length) continue;
          for (const rid of ids) {
            try { await scheduler.cancel(rid); } catch { /* already gone */ }
          }
          next = next.map(i => (i.id === it.id
            ? { ...i, reminderIds: [], reminderId: null, remindThrough: null }
            : i));
        }
        await storage.set(ITEMS_KEY, next);
        applied = res.applied;
      }
    }

    // Retire exactly the ops processed above — natively, under the bridge's
    // lock, so a tap landing at ANY point during this drain survives in the
    // queue for the next one. (A JS read-filter-write here would leave a
    // window where a fresh tap gets overwritten and silently lost.)
    await WidgetBridge.clearPendingOps({
      applied: ops
        .filter(op => op && typeof op.id === 'string' && op.ts !== undefined)
        .map(op => ({ id: op.id, ts: op.ts }))
    });
    return applied;
  } catch {
    return 0; // a widget hiccup must never break app startup
  }
}
