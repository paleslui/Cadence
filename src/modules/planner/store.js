// modules/planner/store.js — all planner state in one hook. Owns persistence and
// the scheduling side-effects, so the view components stay presentational.
import { useCallback, useEffect, useState } from 'react';
import { makeId } from '../../services/scheduler.js';
import { atTime, dateKey, isDone, newItem, toggleDone } from './model.js';

const ITEMS_KEY = 'planner.items';
const SETTINGS_KEY = 'planner.settings';
const DEFAULT_SETTINGS = { method: 'ivy', listArea: 'business', listSub: null };

export function usePlanner(ctx) {
  const [items, setItems] = useState([]);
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
      setItems(i || []);
      setSettings({ ...DEFAULT_SETTINGS, ...(s || {}) });
      setReady(true);
    })();
    return () => { alive = false; };
  }, [ctx]);

  const persist = useCallback(async (next) => {
    setItems(next);
    await ctx.storage.set(ITEMS_KEY, next);
    ctx.refresh();
  }, [ctx]);

  // Keep the OS trigger in sync with an item's date/time/remind fields.
  const syncReminder = useCallback(async (item) => {
    if (item.reminderId) {
      try { await ctx.scheduler.cancel(item.reminderId); } catch { /* already gone */ }
    }
    const wants = item.remind && item.date && item.start && !isDone(item);
    if (!wants) return { ...item, reminderId: null };
    const at = atTime(item.date, item.start);
    if (at <= new Date()) return { ...item, reminderId: null }; // in the past: nothing to fire
    const granted = (await ctx.scheduler.permission()) === 'granted'
      ? true
      : await ctx.scheduler.requestPermission();
    if (!granted) return { ...item, reminderId: null };
    const id = makeId('planner');
    await ctx.scheduler.schedule({
      id, title: item.title || 'Task', body: 'Scheduled in Cadence',
      at, extra: { module: 'planner', itemId: item.id }
    });
    return { ...item, reminderId: id };
  }, [ctx]);

  const add = useCallback(async (partial) => {
    const created = await syncReminder(newItem(partial));
    await persist([...items, created]);
    return created;
  }, [items, persist, syncReminder]);

  const update = useCallback(async (id, patch) => {
    const idx = items.findIndex(i => i.id === id);
    if (idx < 0) return;
    const merged = await syncReminder({ ...items[idx], ...patch });
    const next = [...items];
    next[idx] = merged;
    await persist(next);
  }, [items, persist, syncReminder]);

  const remove = useCallback(async (id) => {
    const it = items.find(i => i.id === id);
    if (it?.reminderId) { try { await ctx.scheduler.cancel(it.reminderId); } catch { /* noop */ } }
    await persist(items.filter(i => i.id !== id));
  }, [ctx, items, persist]);

  const toggle = useCallback(async (id, key = dateKey()) => {
    const it = items.find(i => i.id === id);
    if (!it) return;
    const flipped = toggleDone(it, key);
    // Completing a one-off retires its pending reminder.
    const synced = await syncReminder(flipped);
    await persist(items.map(i => (i.id === id ? synced : i)));
  }, [items, persist, syncReminder]);

  const plan = useCallback(async (id, key, { slot = null, rank = null } = {}) => {
    await update(id, { planned: key, slot, rank });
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

  const setMethod = useCallback(async (method) => {
    await patchSettings({ method });
  }, [patchSettings]);

  return { ready, items, settings, add, update, remove, toggle, plan, unplan, setMethod, patchSettings };
}
