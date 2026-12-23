// modules/reminders/index.jsx — Alarms.
//
// What used to be quiet notifications is now a list of FULL-SCREEN alarms (the
// native engine, services/alarmBridge.js): each one takes over the screen when
// it is due, and you answer it by swiping. They are device-local — they live on
// the phone where they fire, and never sync to the Mac.
//
// Each alarm repeats on a set of weekdays (one = weekly, all seven = every day)
// or fires once on a date and then turns itself off, and it can be switched on
// and off without losing it. Scheduling is a rolling window of occurrences —
// the next few weeks are queued with the OS so they fire even when the app is
// closed, and `reconcile` tops the window up (and retires spent one-offs) as the
// app is used.
import { useCallback, useEffect, useState } from 'react';
import { makeId } from '../../services/scheduler.js';
import { fullScreenAlarm } from '../../services/alarmBridge.js';
import { deleteAlarmImage, readAlarmImage, saveAlarmImage } from '../../services/alarmImages.js';
import { AlarmEditor } from './AlarmEditor.jsx';
import {
  isRecurring, migrate, newAlarm, occurrencesOf, repeatLabel, timeParts
} from './model.js';
import { toWaveformCsv } from './vibrations.js';

const KEY = 'reminders.items';

async function load(ctx) { return migrate((await ctx.storage.get(KEY, [])) || []); }
async function save(ctx, items) { await ctx.storage.set(KEY, items); }

async function cancelAlarm(a) {
  for (const id of a.alarmIds || []) { await fullScreenAlarm.cancel(id); }
}

// Cancel whatever this alarm had queued and, if it's on, queue the next window
// of occurrences. Returns the alarm with its fresh ids and how far it reaches.
async function scheduleAlarm(ctx, a) {
  await cancelAlarm(a);
  const stamp = new Date().toISOString();
  if (!a.enabled) return { ...a, alarmIds: [], scheduledThrough: null, updatedAt: stamp };

  const occ = occurrencesOf(a, new Date(), 60, 20);
  if (!occ.length) {
    // A one-off whose moment has passed turns itself off; a recurring alarm
    // with no future slot just carries no queue for now.
    return { ...a, enabled: isRecurring(a) ? a.enabled : false, alarmIds: [], scheduledThrough: null, updatedAt: stamp };
  }
  const fs = (await ctx.storage.get('fsalarm.settings', {})) || {};
  const ids = [];
  for (const at of occ) {
    const id = makeId('reminders');
    try {
      await fullScreenAlarm.schedule({
        id, at, title: a.label || 'Reminder', body: '',
        sound: fs.sound !== false, vibrate: fs.vibrate !== false,
        module: 'reminders', routeId: String(a.id), image: a.image || '',
        vibration: toWaveformCsv(a.vibration)
      });
      ids.push(id);
    } catch { /* one failed slot must not lose the rest */ }
  }
  return { ...a, alarmIds: ids, scheduledThrough: occ[occ.length - 1].toISOString(), updatedAt: stamp };
}

// The skeleton calls this on start, on foreground and on its clock tick: keep
// the rolling window full and retire one-offs whose time has come. Cheap when
// there's nothing to do — it only reschedules an alarm whose queue is running
// low (within ten days of its end) or empty.
export async function reconcileReminders(ctx) {
  const items = await load(ctx);
  const now = new Date();
  let changed = false;
  const next = [];
  for (const a of items) {
    if (!a.enabled) { next.push(a); continue; }
    if (!isRecurring(a) && !occurrencesOf(a, now, 60, 1).length) {
      await cancelAlarm(a);
      next.push({ ...a, enabled: false, alarmIds: [], scheduledThrough: null });
      changed = true;
      continue;
    }
    const empty = !a.alarmIds || !a.alarmIds.length;
    const through = a.scheduledThrough ? new Date(a.scheduledThrough).getTime() : 0;
    // A recurring alarm tops up as its window drains; a one-off is scheduled
    // once and left alone (it would otherwise re-cancel/-schedule every tick).
    const low = isRecurring(a) ? (empty || through < now.getTime() + 10 * 86400000) : empty;
    if (low) { next.push(await scheduleAlarm(ctx, a)); changed = true; }
    else next.push(a);
  }
  if (changed) await save(ctx, next);
  return changed;
}

function Screen({ ctx, params, onParamsUsed }) {
  const [items, setItems] = useState([]);
  const [editing, setEditing] = useState(null);   // null | 'new' | alarm
  const [editingImageUrl, setEditingImageUrl] = useState(null); // data URL of the editing alarm's saved wallpaper
  const [fsOk, setFsOk] = useState(true);
  const [busy, setBusy] = useState(false);
  const [menuFor, setMenuFor] = useState(null);

  // Open the editor for a new alarm or an existing one, loading its saved
  // wallpaper (if any) into a data URL so the editor can preview it.
  const openEditor = useCallback(async (alarmOrNew) => {
    if (alarmOrNew === 'new' || !alarmOrNew) {
      setEditingImageUrl(null);
      setEditing('new');
      return;
    }
    setEditingImageUrl(alarmOrNew.image ? await readAlarmImage(alarmOrNew.image) : null);
    setEditing(alarmOrNew);
  }, []);

  const refresh = useCallback(async () => {
    const list = await load(ctx);
    list.sort((a, b) => (a.time || '').localeCompare(b.time || ''));
    setItems(list);
    setFsOk(await fullScreenAlarm.canUseFullScreen());
  }, [ctx]);

  useEffect(() => { refresh(); }, [refresh]);

  // Close the row menu on any outside click.
  useEffect(() => {
    if (menuFor == null) return;
    const close = () => setMenuFor(null);
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [menuFor]);

  // Opened from elsewhere: to add one, or to edit a specific alarm (tapped in
  // the calendar).
  useEffect(() => {
    if (!params) return;
    if (params.add) { openEditor('new'); onParamsUsed?.(); return; }
    if (params.editId != null) {
      (async () => {
        const all = await load(ctx);
        const a = all.find(x => String(x.id) === String(params.editId));
        if (a) await openEditor(a);
        onParamsUsed?.();
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, onParamsUsed]);

  async function persist(list) {
    await save(ctx, list);
    await refresh();
    ctx.refresh();
  }

  async function toggle(a) {
    if (busy) return;
    setBusy(true);
    try {
      if (!a.enabled) await ctx.scheduler.requestPermission();   // notifications, for the alarm's notification
      const updated = await scheduleAlarm(ctx, { ...a, enabled: !a.enabled });
      const all = await load(ctx);
      await persist(all.map(x => (x.id === a.id ? updated : x)));
    } finally { setBusy(false); }
  }

  // Duplicate an alarm: a fresh record carrying the same name, time, repeat,
  // date and wallpaper (the picture is copied to its own file), then scheduled.
  async function copyAlarm(a) {
    if (busy) return;
    setMenuFor(null);
    setBusy(true);
    try {
      await ctx.scheduler.requestPermission();
      const all = await load(ctx);
      const copy = newAlarm({ label: a.label, time: a.time, days: [...(a.days || [])], date: a.date, vibration: a.vibration || null, vibrationName: a.vibrationName || null });
      let image = null;
      if (a.image) {
        const dataUrl = await readAlarmImage(a.image);
        if (dataUrl) image = await saveAlarmImage(copy.id, dataUrl);
      }
      const scheduled = await scheduleAlarm(ctx, { ...copy, image, enabled: a.enabled });
      await persist([...all, scheduled]);
    } finally { setBusy(false); }
  }

  async function saveAlarm(draft) {
    setBusy(true);
    try {
      await ctx.scheduler.requestPermission();
      const all = await load(ctx);
      const exists = all.some(x => x.id === draft.id);
      const prev = exists ? all.find(x => x.id === draft.id) : null;
      const { imageData, ...rest } = draft;          // imageData is a transient data URL, never persisted
      const base = exists ? rest : newAlarm(rest);

      // Resolve the per-alarm wallpaper file (stored by filename in the app's
      // data dir; the native alarm screen reads it back by name).
      let image = base.image || null;
      if (imageData) {
        if (prev?.image) await deleteAlarmImage(prev.image);   // replacing an old picture
        image = await saveAlarmImage(base.id, imageData);
      } else if (prev?.image && !base.image) {
        await deleteAlarmImage(prev.image);                    // picture cleared
        image = null;
      }

      const updated = await scheduleAlarm(ctx, { ...base, image, enabled: true });
      const list = exists ? all.map(x => (x.id === updated.id ? updated : x)) : [...all, updated];
      await persist(list);
      setEditing(null);
      setEditingImageUrl(null);
      setFsOk(await fullScreenAlarm.canUseFullScreen());
    } finally { setBusy(false); }
  }

  async function removeAlarm(a) {
    await cancelAlarm(a);
    if (a.image) await deleteAlarmImage(a.image);
    const all = await load(ctx);
    await persist(all.filter(x => x.id !== a.id));
    setEditing(null);
    setEditingImageUrl(null);
  }

  if (editing) {
    const alarm = editing === 'new' ? null : editing;
    return (
      <AlarmEditor
        initial={alarm}
        initialImageUrl={editingImageUrl}
        onSave={saveAlarm}
        onCancel={() => { setEditing(null); setEditingImageUrl(null); }}
        onDelete={alarm ? () => removeAlarm(alarm) : null}
      />
    );
  }

  return (
    <div className="module reminders">
      <p className="module-lede">
        Full-screen alarms that take over the screen when they’re due — you answer by
        swiping. They stay on this phone and don’t sync.
      </p>

      {!fsOk && (
        <div className="alert-strip">
          <span>Allow full-screen alarms so they can take over the screen.</span>
          <button className="btn tiny" onClick={() => fullScreenAlarm.openSettings()}>Grant…</button>
        </div>
      )}

      {items.length === 0 && (
        <div className="empty-state">
          No alarms yet.<br />
          <span className="hint">Tap + to add one — a weekday, every day, or a single date.</span>
        </div>
      )}

      <ul className="alarm-list">
        {items.map(a => {
          const tp = timeParts(a.time);
          return (
            <li key={a.id} className={'alarm-row' + (a.enabled ? '' : ' off')}>
              <button className="alarm-main" onClick={() => openEditor(a)}>
                <span className="alarm-time">{tp.text}<span className="alarm-ampm"> {tp.suffix}</span></span>
                <span className="alarm-meta">
                  <span className="alarm-label">{a.label || 'Reminder'}</span>
                  <span className="alarm-repeat">{repeatLabel(a)}</span>
                </span>
              </button>
              <div className="alarm-menu-wrap">
                <button
                  className="alarm-menu-btn" aria-label="More options"
                  aria-haspopup="true" aria-expanded={menuFor === a.id}
                  onClick={(e) => { e.stopPropagation(); setMenuFor(menuFor === a.id ? null : a.id); }}
                >⋮</button>
                {menuFor === a.id && (
                  <div className="alarm-menu" role="menu" onClick={(e) => e.stopPropagation()}>
                    <button role="menuitem" onClick={() => copyAlarm(a)}>Duplicate</button>
                  </div>
                )}
              </div>
              <button
                className={'switch' + (a.enabled ? ' on' : '')}
                role="switch" aria-checked={a.enabled} disabled={busy}
                aria-label={a.enabled ? 'Turn off' : 'Turn on'}
                onClick={() => toggle(a)}
              ><span className="switch-knob" /></button>
            </li>
          );
        })}
      </ul>

      <button className="fab" onClick={() => openEditor('new')} aria-label="Add alarm">+</button>
    </div>
  );
}

async function summary(ctx) {
  const on = (await load(ctx)).filter(a => a.enabled);
  if (!on.length) return ['No alarms on'];
  let soonest = null;
  for (const a of on) {
    const o = occurrencesOf(a, new Date(), 60, 1)[0];
    if (o && (!soonest || o < soonest)) soonest = o;
  }
  const lines = [`${on.length} alarm${on.length === 1 ? '' : 's'} on`];
  if (soonest) {
    lines.push(`next ${soonest.toLocaleDateString([], { weekday: 'short' })} ${soonest.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`);
  }
  return lines;
}

export default {
  id: 'reminders',
  title: 'Alarms',
  tagline: 'Full-screen alarms, on a schedule',
  accent: '#E0A458',
  glyph: 'bell',
  summary,
  reconcile: reconcileReminders,
  Screen
};
