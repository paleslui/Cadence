// widgetSnapshot.js — the pure builder for the home-screen widget's data.
//
// Cadence's synced data is end-to-end encrypted; the passphrase lives only in
// the running app. The Android widget runs in another process and can decrypt
// nothing, so the app writes it a small PLAINTEXT snapshot of today's plan
// (see services/widget.js for when). This module only decides what that
// snapshot contains — pure, so it's testable without a device:
// `node scripts/test-widget-snapshot.mjs` (or the usual esbuild→node bundle).
//
// The rows mirror the in-app "Today's plan" block (DayPlan.jsx) and the
// planner's own todayChecks: the same sortPlan order, the same badge — the
// 1-based position on an Ivy day, the slot letter (B/M/S, '·' when slotless)
// on a 1-3-5 day. Display fields only: no notes, no sync metadata, and never
// anything from sync.config/sync.state.
import { activeMethod, fromKey, isDone, liveItems, slotLetter, sortPlan } from '../modules/planner/model.js';

// The widget shows at most this many rows; `total` still counts the whole plan.
export const WIDGET_MAX_TASKS = 12;

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "Fri 29 Aug" — the same shape dayLabel() gives non-adjacent days, but from
// fixed English tables: the widget must label the snapshot's OWN date (a stale
// snapshot honestly shows which day it describes), and a locale-independent
// formatter keeps the builder deterministic under test.
export function widgetDateLabel(key) {
  const d = fromKey(key);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

// items: the full stored planner.items (tombstones included — filtered here).
// settings: planner.settings (only `method` is read, for a day whose tasks
// don't determine it themselves). key: the 'YYYY-MM-DD' day to snapshot.
export function buildWidgetSnapshot(items, settings, key) {
  const live = liveItems(items);
  const plan = live.filter(i => i.planned === key);

  // The day's tasks say which method it's in; the setting only covers a day
  // that can't answer for itself (same rule as DayPlan/todayChecks). An empty
  // plan has no method at all — the widget shows 'none'.
  const method = activeMethod(live, key)
    || (plan.length ? (settings && settings.method) || 'ivy' : null);

  const ordered = sortPlan(plan, method || 'ivy');
  const tasks = ordered.slice(0, WIDGET_MAX_TASKS).map((it, idx) => ({
    id: it.id,
    title: it.title || '',
    done: isDone(it, key),
    badge: method === '135' ? slotLetter(it) : String(idx + 1)
  }));

  return {
    v: 1,
    date: key,
    label: widgetDateLabel(key),
    method: method || 'none',
    done: ordered.filter(it => isDone(it, key)).length,
    total: ordered.length,
    tasks
  };
}
