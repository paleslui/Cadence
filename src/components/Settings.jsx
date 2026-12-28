// Settings.jsx — skeleton-level settings. Currently: appearance and backup.
// Backup lives here rather than in a module because it covers everything stored.
import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  copyBackupToClipboard, describeBackup, exportBackup, restoreBackup, validateBackup
} from '../services/backup.js';
import { storage } from '../services/storage.js';
import { fullScreenAlarm } from '../services/alarmBridge.js';
import { reviewTimes } from '../services/dayReview.js';
import { describeStatus, getConfig, getState, isConfigured, setConfig, syncNow } from '../services/sync.js';

function SyncSection({ onSynced }) {
  const [cfg, setCfg] = useState({ url: '', token: '', passphrase: '' });
  const [state, setSt] = useState({});
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [bad, setBad] = useState('');
  const [reveal, setReveal] = useState(false);

  useEffect(() => {
    getConfig().then(c => setCfg({ url: '', token: '', passphrase: '', ...c }));
    getState().then(setSt);
  }, []);

  const set = (k, v) => setCfg(prev => ({ ...prev, [k]: v }));

  async function save() {
    await setConfig(cfg);
    setNote('Saved on this device.'); setBad('');
  }

  async function run() {
    setBusy(true); setNote(''); setBad('');
    await setConfig(cfg);
    const r = await syncNow();
    setBusy(false);
    setSt(await getState());
    if (r.ok) { setNote(`Synced — ${r.items} item${r.items === 1 ? '' : 's'} in common.`); onSynced?.(); }
    else setBad(describeStatus(r.status, r.error));
  }

  return (
    <section className="card">
      <h3 className="card-h">Sync</h3>
      <p className="hint">
        Your data is encrypted on this device before it’s uploaded, so the server
        stores something it can’t read. Use the same passphrase on every device —
        it is never sent anywhere, and nobody can recover it for you.
      </p>

      <label className="field" style={{ marginTop: 12 }}>
        <span>Endpoint URL</span>
        <input value={cfg.url} onChange={e => set('url', e.target.value)}
          placeholder="https://cadence.novus-opus.ch/sync.php" autoCapitalize="off" autoCorrect="off" />
      </label>
      <label className="field">
        <span>Access token</span>
        <input value={cfg.token} onChange={e => set('token', e.target.value)}
          type={reveal ? 'text' : 'password'} placeholder="from server/config.php"
          autoCapitalize="off" autoCorrect="off" />
      </label>
      <label className="field">
        <span>Encryption passphrase</span>
        <input value={cfg.passphrase} onChange={e => set('passphrase', e.target.value)}
          type={reveal ? 'text' : 'password'} placeholder="same on every device"
          autoCapitalize="off" autoCorrect="off" />
      </label>
      <label className="mini-check" style={{ marginBottom: 12 }}>
        <input type="checkbox" checked={reveal} onChange={e => setReveal(e.target.checked)} />
        <span>show token and passphrase</span>
      </label>

      <div className="row-btns">
        <button className="btn primary" onClick={run} disabled={busy || !isConfigured(cfg)}>
          {busy ? 'Syncing…' : 'Sync now'}
        </button>
        <button className="btn ghost" onClick={save} disabled={busy}>Save</button>
      </div>

      <div className="settings-row" style={{ marginTop: 12 }}>
        <span>Last sync</span>
        <span className="status">{state.lastAt ? new Date(state.lastAt).toLocaleString() : 'never'}</span>
      </div>

      {note && <p className="statusline">{note}</p>}
      {bad && <p className="hint warn">{bad}</p>}
    </section>
  );
}

// When the daily checklist's day begins. Stored in planner.settings (device-
// local, like the rest of it) as 'HH:MM', or null for plain midnight. Only the
// checklist reads it — the calendar keeps real dates. Written straight to
// storage here; the planner re-reads its settings when you next open it.
function DayStartSection() {
  const [val, setVal] = useState('');

  useEffect(() => {
    storage.get('planner.settings', {}).then(s => setVal((s && s.dayStart) || '')).catch(() => {});
  }, []);

  async function save(next) {
    setVal(next);
    const s = (await storage.get('planner.settings', {})) || {};
    await storage.set('planner.settings', { ...s, dayStart: next || null });
  }

  return (
    <section className="card">
      <h3 className="card-h">Day</h3>
      <p className="hint">
        When a new day begins for your daily checklist. Set it later than midnight
        if you often finish the day in the small hours — the hours before it still
        count for the day before, so a daily ticked at 1&nbsp;a.m. doesn’t land on
        tomorrow. On this device only, and only the checklist uses it; the calendar
        keeps real dates.
      </p>
      <div className="settings-row" style={{ marginTop: 12 }}>
        <span>A day begins at</span>
        <input type="time" value={val} onChange={e => save(e.target.value)} aria-label="Day start time" />
      </div>
      {val && val !== '00:00'
        ? <p className="hint" style={{ marginTop: 8 }}>Set — the day rolls over at {val}.</p>
        : <p className="hint" style={{ marginTop: 8 }}>Midnight (the default).</p>}
      {val && (
        <button className="btn ghost" style={{ marginTop: 10 }} onClick={() => save('')}>
          Reset to midnight
        </button>
      )}
    </section>
  );
}

// The full-screen alarm engine + a test, and the device-local sound/vibrate
// choice it reads (stored under 'fsalarm.settings'). Native only — there is no
// such alarm on the web build. The per-task switch that turns it on for a given
// event/task is wired separately; this is the engine and a way to prove it.
function FullScreenAlarmSection() {
  const [cfg, setCfg] = useState({ sound: true, vibrate: true });
  const [granted, setGranted] = useState(true);
  const [note, setNote] = useState('');

  useEffect(() => {
    storage.get('fsalarm.settings', {}).then(s => setCfg({ sound: true, vibrate: true, ...(s || {}) })).catch(() => {});
    fullScreenAlarm.canUseFullScreen().then(setGranted).catch(() => {});
  }, []);

  async function save(patch) {
    const next = { ...cfg, ...patch };
    setCfg(next);
    await storage.set('fsalarm.settings', next);
  }

  async function test() {
    setNote('');
    const ok = await fullScreenAlarm.canUseFullScreen();
    setGranted(ok);
    if (!ok) { setNote('Grant “Full-screen notifications” first, then test again.'); return; }
    await fullScreenAlarm.schedule({
      id: 1900000001,
      at: Date.now() + 15000,
      title: 'Test alarm',
      body: 'Lock your phone — it fires in ~15 seconds.',
      sound: cfg.sound,
      vibrate: cfg.vibrate
    });
    setNote('Armed. Lock your phone and wait ~15 seconds.');
  }

  return (
    <section className="card">
      <h3 className="card-h">Full-screen alarms</h3>
      <p className="hint">
        An alarm that takes over the screen when a task is due — swipe right for
        “I’m on it”, left to snooze. It rings/vibrates until you answer. (The
        per-task switch comes next; this is the engine and a test.)
      </p>

      <div className="settings-row">
        <span>Full-screen permission</span>
        {granted
          ? <span className="status good">granted</span>
          : <button className="btn ghost" onClick={() => fullScreenAlarm.openSettings()}>Grant…</button>}
      </div>
      <div className="settings-row">
        <span>Sound</span>
        <button className="btn ghost" onClick={() => save({ sound: !cfg.sound })}>{cfg.sound ? 'On' : 'Off'}</button>
      </div>
      <div className="settings-row">
        <span>Vibration</span>
        <button className="btn ghost" onClick={() => save({ vibrate: !cfg.vibrate })}>{cfg.vibrate ? 'On' : 'Off'}</button>
      </div>

      <button className="btn primary wide" onClick={test}>Test alarm (fires in ~15 s)</button>
      {note && <p className="statusline">{note}</p>}
    </section>
  );
}

// The day-review full-screen alarm (services/dayReview.js): on/off and how many
// hours before the day's rollover it fires. Device-local, in planner.settings.
function DayReviewSection() {
  const [on, setOn] = useState(false);
  const [times, setTimes] = useState([]);

  useEffect(() => {
    storage.get('planner.settings', {}).then(s => {
      setOn(!!(s && s.dayReview));
      setTimes(reviewTimes(s || {}));
    }).catch(() => {});
  }, []);

  async function patch(p) {
    const s = (await storage.get('planner.settings', {})) || {};
    await storage.set('planner.settings', { ...s, ...p });
  }
  async function toggle() { const v = !on; setOn(v); await patch({ dayReview: v }); }

  // Every change goes through the functional updater, so it always sees the
  // latest list even on rapid taps — otherwise fast "+ Add" clicks read a stale
  // list, pick the same slot, and collapse on the de-dupe (what looked like a cap
  // at a few times). The list is de-duped and sorted, then persisted. There is no
  // limit on how many times you can add.
  function mutate(fn) {
    setTimes(prev => {
      const next = Array.from(new Set(fn(prev).filter(Boolean))).sort();
      patch({ dayReviewTimes: next });
      return next;
    });
  }
  function setAt(i, v) { if (!v) return; mutate(prev => { const n = prev.slice(); n[i] = v; return n; }); }
  function removeAt(i) { mutate(prev => prev.filter((_, idx) => idx !== i)); }
  // Add a DISTINCT time: pick the first free half-hour slot from noon onward,
  // wrapping, so each tap adds a real new row the user can then set.
  function addTime() {
    mutate(prev => {
      const used = new Set(prev);
      let pick = null;
      for (let k = 0; k < 48; k++) {
        const m = (720 + k * 30) % 1440;
        const t = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
        if (!used.has(t)) { pick = t; break; }
      }
      return pick ? [...prev, pick] : prev;
    });
  }

  return (
    <section className="card">
      <h3 className="card-h">Day review alarm</h3>
      <p className="hint">
        A full-screen alarm that shows the day’s whole checklist × a nudge for what’s
        still open, or a cheer when it’s all done. Swipe to clear or snooze, like any alarm.
        Add a time for each moment you want the nudge. On this phone only.
      </p>
      <div className="settings-row" style={{ marginTop: 12 }}>
        <span>Day review</span>
        <button className="btn ghost" onClick={toggle}>{on ? 'On' : 'Off'}</button>
      </div>
      {on && (
        <>
          <div className="review-times">
            {times.map((t, i) => (
              <div key={i} className="review-time-row">
                <input type="time" value={t} onChange={e => setAt(i, e.target.value)} aria-label="Review time" />
                {times.length > 1 && (
                  <button className="iconbtn" onClick={() => removeAt(i)} aria-label="Remove this time">×</button>
                )}
              </div>
            ))}
          </div>
          <button className="btn ghost wide" style={{ marginTop: 10 }} onClick={addTime}>+ Add a time</button>
          <p className="hint" style={{ marginTop: 8 }}>
            {times.length > 1
              ? `Fires at ${times.join(', ')} each day.`
              : 'Fires once a day at this time.'}
          </p>
        </>
      )}
    </section>
  );
}

export function Settings({ theme, onToggleTheme, alarmState, onFixAlarms, onSynced }) {
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [pending, setPending] = useState(null);   // a parsed backup awaiting confirmation
  const [stats, setStats] = useState(null);
  const fileRef = useRef(null);

  useEffect(() => {
    (async () => {
      const items = (await storage.get('planner.items', [])) || [];
      setStats({
        tasks: items.filter(i => i.kind !== 'fixed').length,
        dailies: items.filter(i => i.kind === 'fixed').length
      });
    })().catch(() => {});
  }, []);

  function reset() { setMsg(''); setErr(''); }

  async function doExport() {
    reset();
    try {
      const r = await exportBackup();
      setMsg(r.method === 'share' ? `Backup ready — choose where to save ${r.name}.` : `Saved ${r.name}.`);
    } catch (e) {
      setErr('Export failed: ' + (e?.message || 'unknown error'));
    }
  }

  async function doCopy() {
    reset();
    try {
      const n = await copyBackupToClipboard();
      setMsg(`Copied ${(n / 1024).toFixed(1)} kB of JSON to the clipboard.`);
    } catch {
      setErr('Could not access the clipboard here.');
    }
  }

  async function onFile(e) {
    reset();
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const check = validateBackup(parsed);
      if (!check.ok) { setErr(check.error); return; }
      setPending(parsed);
    } catch {
      setErr('Could not read that file as JSON.');
    } finally {
      e.target.value = '';
    }
  }

  async function confirmRestore() {
    try {
      await restoreBackup(pending);
      setPending(null);
      setMsg('Restored. Reloading…');
      setTimeout(() => window.location.reload(), 700);
    } catch (e) {
      setErr('Restore failed: ' + (e?.message || 'unknown error'));
      setPending(null);
    }
  }

  const info = pending ? describeBackup(pending) : null;

  return (
    <div className="module stack">
      <section className="card">
        <h3 className="card-h">Appearance</h3>
        <div className="settings-row">
          <span>Theme</span>
          <button className="btn ghost" onClick={onToggleTheme}>
            {theme === 'dark' ? 'Dark' : 'Light'} · switch
          </button>
        </div>
      </section>

      <DayStartSection />

      {Capacitor.isNativePlatform() && (
        <section className="card">
          <h3 className="card-h">Reminders</h3>
          <div className="settings-row">
            <span>Exact alarms</span>
            <span className={'status ' + (alarmState === 'denied' ? 'bad' : 'good')}>
              {alarmState === 'denied' ? 'off' : 'on'}
            </span>
          </div>
          <p className="hint">
            {alarmState === 'denied'
              ? 'Reminders can’t fire at a precise time, and anything already scheduled was cleared when this was switched off.'
              : 'Reminders fire at the exact minute, even when the app is closed.'}
          </p>
          {alarmState === 'denied' && (
            <button className="btn primary wide" onClick={onFixAlarms}>Open alarm settings</button>
          )}
        </section>
      )}

      {Capacitor.isNativePlatform() && <FullScreenAlarmSection />}

      {Capacitor.isNativePlatform() && <DayReviewSection />}

      <SyncSection onSynced={onSynced} />

      <section className="card">
        <h3 className="card-h">Backup</h3>
        <p className="hint">
          Cadence stores everything on this device. Reinstalling the app wipes it,
          so keep an export somewhere safe.
          {stats && ` Right now: ${stats.tasks} task${stats.tasks === 1 ? '' : 's'}, ${stats.dailies} daily.`}
        </p>
        <p className="hint">
          Your sync token and passphrase are deliberately <b>not</b> in the file —
          they’d undo the encryption if it ever leaked. Keep those in a password
          manager. Restoring a backup leaves this device’s sync setup alone.
        </p>

        <div className="row-btns" style={{ marginTop: 12 }}>
          <button className="btn primary" onClick={doExport}>
            {Capacitor.isNativePlatform() ? 'Export & share' : 'Export file'}
          </button>
          <button className="btn ghost" onClick={doCopy}>Copy JSON</button>
        </div>

        <div className="settings-row" style={{ marginTop: 16 }}>
          <span>Restore from a backup</span>
          <button className="btn ghost" onClick={() => fileRef.current?.click()}>Choose file…</button>
        </div>
        <input
          ref={fileRef} type="file" accept="application/json,.json"
          onChange={onFile} style={{ display: 'none' }}
        />

        {pending && (
          <div className="confirm">
            <p>
              <strong>Replace everything with this backup?</strong><br />
              {info.tasks} task{info.tasks === 1 ? '' : 's'}, {info.dailies} daily
              {info.exportedAt && <> · exported {new Date(info.exportedAt).toLocaleString()}</>}
            </p>
            <p className="hint">Your current data on this device will be overwritten. This can’t be undone.</p>
            <div className="row-btns">
              <button className="btn primary" onClick={confirmRestore}>Replace</button>
              <button className="btn ghost" onClick={() => setPending(null)}>Cancel</button>
            </div>
          </div>
        )}

        {msg && <p className="statusline">{msg}</p>}
        {err && <p className="hint warn">{err}</p>}
      </section>
    </div>
  );
}
