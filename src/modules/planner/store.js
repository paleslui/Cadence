// modules/planner/store.js — all planner state in one hook. Owns persistence and
// the scheduling side-effects, so the view components stay presentational.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { makeId } from '../../services/scheduler.js';
import { fullScreenAlarm } from '../../services/alarmBridge.js';
import { deleteAlarmImage, saveAlarmImage } from '../../services/alarmImages.js';
import {
  addDays, applyCarryOver, convertPlan, dateKey, isDone, liveItems, newItem,
  normalizeItems, plannedAlarms, successorOf, todayKey, toggleDone, tombstone, touch
} from './model.js';
import { deviceIdSync, warmDeviceId } from '../../services/device.js';

const ITEMS_KEY = 'planner.items';
const SETTINGS_KEY = 'planner.settings';
// dayStart: when the daily checklist's day begins ('HH:MM', or null = midnight).
// Device-local like the rest of planner.settings — it's a per-device preference.
const DEFAULT_SETTINGS = { method: 'ivy', listArea: 'business', listSub: null, dayStart: null };

export function usePlanner(ctx) {
  // `raw` holds everything including tombstones (needed for sync); views only
  // ever see `items`, which filters them out.
  const [raw, setItems] = useState([]);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      const [i, s] = await Promise.all([
        ctx.storage.get(ITEMS_KEY, []),
        ctx.storage.get(SETTINGS_KEY, DEFAULT_SETTINGS)
      ]);
      if (!alive) return;
      warmDeviceId();
      // Completions are upgraded to the timestamped shape as they are read —
      // this and mergeItems are the two doors old data comes through. Nothing
      // is rewritten here on purpose: the normalized array persists on the next
      // write the user makes, so a read never costs a storage round-trip and a
      // half-finished migration can never be left behind.
      setItems(normalizeItems(i || []));
      setSettings({ ...DEFAULT_SETTINGS, ...(s || {}) });
      setReady(true);
    })();
    return () => { alive = false; };
  }, [ctx]);

  const toppedUp = useRef(false);

  // Refill the rolling alarm window once per app start, before it runs dry.
  useEffect(() => {
    if (!ready || toppedUp.current) return;
    toppedUp.current = true;
    (async () => {
      const soon = dateKey(addDays(new Date(), 5));
      const stale = liveItems(items).filter(i => i.remind && (!i.remindThrough || i.remindThrough < soon));
      if (!stale.length) return;
      let next = items;
      for (const it of stale) {
        const synced = await syncReminder(it);
        next = next.map(x => (x.id === synced.id ? synced : x));
      }
      setItems(next);
      await ctx.storage.set(ITEMS_KEY, next);
    })().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  const items = useMemo(() => liveItems(raw), [raw]);

  const persist = useCallback(async (next) => {
    setItems(next);
    await ctx.storage.set(ITEMS_KEY, next);
    ctx.refresh();
  }, [ctx]);

  // Keep the OS triggers in sync with an item's date/time/repeat/remind fields.
  //
  // A repeating item can't rely on Android's repeating alarms — those are inexact,
  // which is the whole thing we moved to native to avoid. So we schedule each of
  // the next REMIND_HORIZON occurrences as its own exact alarm and record how far
  // ahead we've covered (`remindThrough`); the window is topped up on app open.
  const syncReminder = useCallback(async (item) => {
    const previous = item.reminderIds || (item.reminderId != null ? [item.reminderId] : []);
    // An id could have been a notification OR a full-screen alarm (the task may
    // have flipped between the two). Cancel it both ways — each is a no-op if
    // the id isn't that kind — so nothing is left ringing.
    for (const id of previous) {
      try { await ctx.scheduler.cancel(id); } catch { /* already gone */ }
      try { await fullScreenAlarm.cancel(id); } catch { /* already gone */ }
    }
    const cleared = { ...item, reminderId: null, reminderIds: [], remindThrough: null };

    const repeating = !!item.repeat && item.repeat !== 'none';
    const alarms = plannedAlarms(item);
    if (!alarms.length) return cleared;

    const granted = (await ctx.scheduler.permission()) === 'granted'
      ? true
      : await ctx.scheduler.requestPermission();
    if (!granted) return cleared;

    const fullscreen = !!item.fullscreen;
    const fs = fullscreen ? ((await ctx.storage.get('fsalarm.settings', {})) || {}) : null;
    const ids = [];
    let through = null;
    for (const alarm of alarms) {
      const id = makeId('planner');
      try {
        if (fullscreen) {
          await fullScreenAlarm.schedule({
            id,
            at: alarm.at,
            title: item.title || 'Task',
            body: repeating ? 'Cadence · every day' : 'Scheduled in Cadence',
            sound: fs.sound !== false,
            vibrate: fs.vibrate !== false,
            image: item.image || '',
            module: 'planner',
            routeId: item.id
          });
        } else {
          await ctx.scheduler.schedule({
            id,
            title: item.title || 'Task',
            body: repeating ? 'Cadence · every day' : 'Scheduled in Cadence',
            at: alarm.at,
            extra: { module: 'planner', itemId: item.id }
          });
        }
        ids.push(id);
        through = alarm.key;
      } catch (e) {
        // Scheduling can fail (permission revoked, OS limits). Keep the task —
        // losing the user's data because an alarm failed would be far worse.
        console.error('Cadence: could not schedule alarm', e);
        break;
      }
    }
    return { ...cleared, reminderIds: ids, remindThrough: through };
  }, [ctx]);

  // Resolve the full-screen alarm's wallpaper (a device-local file) from the
  // editor's payload — imageData (a new JPEG data URL) or imageRemoved — into a
  // filename on the patch, deleting the old file on replace/remove. Strips the
  // transient fields so they are never persisted.
  const resolveImage = useCallback(async (id, patch, prevImage = null) => {
    if (!patch || (!patch.imageData && !patch.imageRemoved)) return patch;
    const p = { ...patch };
    if (p.imageData) {
      const name = await saveAlarmImage(id, p.imageData);
      if (prevImage && prevImage !== name) await deleteAlarmImage(prevImage);
      p.image = name || null;
    } else if (p.imageRemoved) {
      if (prevImage) await deleteAlarmImage(prevImage);
      p.image = null;
    }
    delete p.imageData;
    delete p.imageRemoved;
    return p;
  }, []);

  const add = useCallback(async (partial) => {
    const base = newItem(partial);
    const resolved = await resolveImage(base.id, base, null);
    const created = touch(await syncReminder(resolved), deviceIdSync());
    await persist([...raw, created]);
    return created;
  }, [raw, persist, syncReminder, resolveImage]);

  const update = useCallback(async (id, patch) => {
    const idx = raw.findIndex(i => i.id === id);
    if (idx < 0) return;
    const resolved = await resolveImage(id, patch, raw[idx].image);
    const merged = touch(await syncReminder({ ...raw[idx], ...resolved }), deviceIdSync());
    const next = [...raw];
    next[idx] = merged;
    await persist(next);
  }, [raw, persist, syncReminder, resolveImage]);

  // Deleting writes a tombstone rather than dropping the row: once two devices
  // sync, a removed row would simply be copied back from the other side.
  const remove = useCallback(async (id) => {
    const it = raw.find(i => i.id === id);
    if (!it) return;
    const ids = it.reminderIds || (it.reminderId != null ? [it.reminderId] : []);
    for (const rid of ids) {
      try { await ctx.scheduler.cancel(rid); } catch { /* noop */ }
      try { await fullScreenAlarm.cancel(rid); } catch { /* noop */ }
    }
    if (it.image) { try { await deleteAlarmImage(it.image); } catch { /* already gone */ } }
    const dead = tombstone({ ...it, reminderIds: [], reminderId: null }, deviceIdSync());
    await persist(raw.map(i => (i.id === id ? dead : i)));
  }, [ctx, raw, persist]);

  const toggle = useCallback(async (id, key = todayKey(settings)) => {
    const it = raw.find(i => i.id === id);
    if (!it) return;
    const flipped = toggleDone(it, key);
    // Completing a one-off retires its pending reminder.
    const synced = touch(await syncReminder(flipped), deviceIdSync());
    await persist(raw.map(i => (i.id === id ? synced : i)));
  }, [raw, persist, syncReminder, settings]);

  const plan = useCallback(async (id, key, { slot = null, rank = null } = {}) => {
    // Stamp which method placed it: the label survives unplan/replan and is
    // what keeps carry-over in-method.
    await update(id, { planned: key, slot, rank, method: slot ? '135' : 'ivy' });
  }, [update]);

  const unplan = useCallback(async (id) => {
    await update(id, { planned: null, slot: null, rank: null });
  }, [update]);

  // Generic settings patch — also used to remember which list you were last in,
  // so returning from the editor doesn't dump you back at the default.
  const patchSettings = useCallback(async (patch) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    await ctx.storage.set(SETTINGS_KEY, next);
  }, [ctx, settings]);

  // Mark done without the flip-flop risk of toggle: "Finish" from a menu should
  // never quietly un-finish something already done.
  const finish = useCallback(async (id, key = todayKey(settings)) => {
    const it = raw.find(i => i.id === id);
    if (!it || isDone(it, key)) return;
    const synced = touch(await syncReminder(toggleDone(it, key)), deviceIdSync());
    await persist(raw.map(i => (i.id === id ? synced : i)));
  }, [raw, persist, syncReminder, settings]);

  // Finish this one and hand back a draft successor for the editor.
  const mutate = useCallback(async (id, key = todayKey(settings)) => {
    const it = raw.find(i => i.id === id);
    if (!it) return null;
    await finish(id, key);
    return successorOf(it);
  }, [raw, finish, settings]);

  // Move unfinished picks from earlier days onto this one, each under its own
  // method. Skipped ones were unplanned back to Lists, so both counts persist.
  const carryOver = useCallback(async (key = todayKey(settings)) => {
    const res = applyCarryOver(raw, key, deviceIdSync());
    if (res.moved || res.skipped) await persist(res.items);
    return res;
  }, [raw, persist, settings]);

  const setMethod = useCallback(async (method) => {
    await patchSettings({ method });
  }, [patchSettings]);

  // Convert a whole day's plan to the other method in ONE persisted batch —
  // the guided switch must never leave a half-converted plan on screen.
  const convert = useCallback(async (key, toMethod, choices = null) => {
    const res = convertPlan(raw, key, toMethod, choices, deviceIdSync());
    if (res.kept || res.unplanned) await persist(res.items);
    return res;
  }, [raw, persist]);

  return { ready, items, raw, settings, add, update, remove, toggle, finish, mutate, plan, unplan, carryOver, convert, setMethod, patchSettings };
}
