// dayReview.js — the "day's not done yet" full-screen alarm.
//
// Once a day, a set number of hours before the checklist's day rolls over (the
// day-start boundary, planner.settings.dayStart), a full-screen alarm comes up
// whose screen IS the day's checklist — every item, the ticked ones ticked, in
// the glass look of the other alarms. If everything is ticked it turns into a
// small congratulations instead (the native side adds confetti + a victory
// sound). Display only: you swipe to clear or snooze, you don't tick from it.
//
// It is DEVICE-LOCAL, like every full-screen alarm: it lives on the phone where
// it fires and never syncs. Only the NEXT occurrence is kept scheduled, its
// checklist baked in from the current plan and refreshed on every reconcile
// (start, foreground, tick, post-sync) — so a day actually spent in the app is
// accurate to the minute, and a day never opened still fires with the last
// state it saw (which, untouched, is simply "nothing done yet").
import { fullScreenAlarm } from './alarmBridge.js';
import { makeId } from './scheduler.js';
import {
  activeMethod, addDays, dateKey, dayStartMinutes, fixedItems, fromKey, isDone,
  liveItems, sortPlan, todayKey
} from '../modules/planner/model.js';

const BOOK = 'dayReview.alarm';       // this device's one-alarm book — never synced
const SETTINGS = 'planner.settings';  // dayReview (on/off) and dayReviewHours live here

// Hours-before-rollover, tolerant: a number or a numeric string, 0..23 (0 = at
// the boundary itself). Default 1.
export function reviewHours(settings) {
  const v = settings && settings.dayReviewHours;
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isFinite(n)) return 1;
  return Math.min(23, Math.max(0, n));
}

const HHMM = /^(\d{1,2}):(\d{2})$/;
function hhmm(min) {
  const m = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

// The review's clock times for the day. An explicit list (dayReviewTimes) wins;
// otherwise the legacy single time derived from dayReviewHours before the
// day-start boundary, so a review set up before this keeps firing where it did.
export function reviewTimes(settings) {
  const list = settings && settings.dayReviewTimes;
  if (Array.isArray(list)) {
    const clean = list.filter(t => HHMM.test(t));
    if (clean.length) return clean;
    if (list.length) return [];          // explicitly emptied -> no review
  }
  const startMin = dayStartMinutes(settings);
  return [hhmm(startMin - reviewHours(settings) * 60)];
}

// The next time the clock reads `timeStr` strictly after `now`, and the logical
// day that moment belongs to. { at (ms), key } or null for a bad time.
export function nextClockFire(timeStr, settings, now = new Date()) {
  const m = HHMM.exec(timeStr || '');
  if (!m) return null;
  const d = new Date(now);
  d.setHours(Math.min(23, +m[1]), Math.min(59, +m[2]), 0, 0);
  if (d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1);
  return { at: d.getTime(), key: todayKey(settings, d) };
}

// The day's whole checklist, in the app's own order: fixed dailies first, then
// the day's picks (sortPlan), each as { t: title, d: done }. The same rows the
// widget and DayPlan show — one flat list.
export function reviewChecklist(items, settings, key) {
  const live = liveItems(items);
  const plan = live.filter(i => i.planned === key);
  const method = activeMethod(live, key) || (plan.length ? (settings && settings.method) || 'ivy' : null);
  const dailies = fixedItems(live).map(it => ({ t: it.title || '', d: isDone(it, key) }));
  const picks = sortPlan(plan, method || 'ivy').map(it => ({ t: it.title || '', d: isDone(it, key) }));
  return [...dailies, ...picks];
}

// X hours before the NEXT day-rollover boundary strictly after `now`. Returns
// { at (ms), key } — `key` is the logical day the fire time falls in, the day
// whose checklist should be shown. Walks forward a day at a time when the
// boundary for the current day has already gone by.
export function reviewFireAt(settings, hours, now = new Date()) {
  const startMin = dayStartMinutes(settings);
  const h = Math.floor(startMin / 60);
  const mi = startMin % 60;
  const nowMs = now.getTime();
  let key = todayKey(settings, now);
  for (let i = 0; i < 4; i++) {
    // the logical day `key` ends at the next clock-H, i.e. H on the day after
    const boundary = addDays(fromKey(key), 1);
    boundary.setHours(h, mi, 0, 0);
    const at = boundary.getTime() - hours * 3600000;
    if (at > nowMs) return { at, key };
    key = dateKey(addDays(fromKey(key), 1));
  }
  return null;
}

/**
 * Keep the day-review alarm in line with the plan and the settings. Called from
 * the skeleton's reconcile cadence. Returns false always — nothing it writes is
 * shown by a view or carried by sync (it is this device's own bookkeeping).
 */
export async function reconcileDayReview(ctx, now = new Date()) {
  const settings = (await ctx.storage.get(SETTINGS, {})) || {};
  const book = (await ctx.storage.get(BOOK, {})) || {};
  const prevByTime = (book && book.byTime) || {};

  // Cancel everything this book has on the schedule -- the current per-time map
  // and any single-alarm book from before multiple times existed.
  const cancelAll = async () => {
    if (book && book.id != null) { try { await fullScreenAlarm.cancel(book.id); } catch { /* gone */ } }
    for (const b of Object.values(prevByTime)) {
      if (b && b.id != null) { try { await fullScreenAlarm.cancel(b.id); } catch { /* gone */ } }
    }
  };

  if (!settings.dayReview) { await cancelAll(); await ctx.storage.set(BOOK, {}); return false; }

  const times = reviewTimes(settings);
  if (!times.length) { await cancelAll(); await ctx.storage.set(BOOK, {}); return false; }

  // A legacy single-alarm book: drop it; the per-time map replaces it.
  if (book && book.id != null) { try { await fullScreenAlarm.cancel(book.id); } catch { /* gone */ } }

  const items = liveItems((await ctx.storage.get('planner.items', [])) || []);
  const fs = (await ctx.storage.get('fsalarm.settings', {})) || {};
  const nextByTime = {};

  for (const t of times) {
    const f = nextClockFire(t, settings, now);
    if (!f) continue;
    const checklist = reviewChecklist(items, settings, f.key);
    const total = checklist.length;
    // Nothing on that day: don't take over the screen to say so.
    if (!total) continue;

    const done = checklist.filter(c => c.d).length;
    const allDone = done === total;
    const title = allDone ? 'Congratulations! 🎉' : 'Not done yet today';
    const body = allDone
      ? 'Everything on today’s checklist is done.'
      : `${total - done} still open · ${done}/${total} done`;
    const payload = JSON.stringify(checklist);
    const sig = [f.at, allDone, body, payload].join('\u0001');

    const prev = prevByTime[t];
    if (prev && prev.id != null && prev.at === f.at && prev.sig === sig) {
      nextByTime[t] = prev;                 // unchanged -- leave it scheduled
      continue;
    }
    if (prev && prev.id != null) { try { await fullScreenAlarm.cancel(prev.id); } catch { /* gone */ } }

    const id = makeId('dayReview');
    try {
      await fullScreenAlarm.schedule({
        id, at: f.at, title, body,
        sound: fs.sound !== false, vibrate: fs.vibrate !== false,
        module: 'planner', mode: 'review', checklist: payload
      });
      nextByTime[t] = { id, at: f.at, sig };
    } catch (e) {
      console.error('Cadence: could not schedule the day review', e);
    }
  }

  // Cancel booked times no longer configured or that went empty.
  for (const [t, b] of Object.entries(prevByTime)) {
    if (!nextByTime[t] && b && b.id != null) { try { await fullScreenAlarm.cancel(b.id); } catch { /* gone */ } }
  }

  await ctx.storage.set(BOOK, { byTime: nextByTime });
  return false;
}
