// widgetSnapshot.js — the pure builder for the home-screen widget's data.
//
// Cadence's synced data is end-to-end encrypted; the passphrase lives only in
// the running app. The Android widget runs in another process and can decrypt
// nothing, so the app writes it a small PLAINTEXT snapshot of today's plan
// (see services/widget.js for when). This module only decides what that
// snapshot contains — pure, so it's testable without a device:
// `node scripts/test-widget-snapshot.mjs` (or the usual esbuild→node bundle).
//
// The rows mirror the in-app day (DayPlan.jsx) and the planner's own
// todayChecks: the fixed dailies first — their own "Every day" block, each
// wearing a neutral dot — then the tasks picked for today in sortPlan order,
// each with the same badge the app gives it (the 1-based position on an Ivy
// day, the slot letter B/M/S on a 1-3-5 day). Display fields only: no notes,
// no sync metadata, and never anything from sync.config/sync.state. A widget
// tick flows through the same id-based op path (widgetOps.js) whether the row
// is a daily or a pick, so dailies are tickable from the widget too.
import { activeMethod, fixedItems, fromKey, isDone, liveItems, slotLetter, sortPlan } from '../modules/planner/model.js';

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
  // plan has no method at all — the widget shows 'none'. The dailies don't
  // change it: they sit outside the method, as they do in the app.
  const method = activeMethod(live, key)
    || (plan.length ? (settings && settings.method) || 'ivy' : null);

  // Fixed dailies first (neutral dot), then the day's picks in sortPlan order —
  // the order the app shows, one flat list for the widget.
  const dailies = fixedItems(live).map(it => ({
    id: it.id,
    title: it.title || '',
    done: isDone(it, key),
    badge: '·'
  }));
  const picks = sortPlan(plan, method || 'ivy').map((it, idx) => ({
    id: it.id,
    title: it.title || '',
    done: isDone(it, key),
    badge: method === '135' ? slotLetter(it) : String(idx + 1)
  }));
  const all = [...dailies, ...picks];

  return {
    v: 1,
    date: key,
    label: widgetDateLabel(key),
    method: method || 'none',
    // done/total count the whole day — dailies and picks — while the rows
    // themselves are capped, so "3/9" can describe more rows than are drawn.
    done: all.filter(t => t.done).length,
    total: all.length,
    tasks: all.slice(0, WIDGET_MAX_TASKS)
  };
}
