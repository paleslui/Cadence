// Settings.jsx — skeleton-level settings. Currently: appearance and backup.
// Backup lives here rather than in a module because it covers everything stored.
import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  copyBackupToClipboard, describeBackup, exportBackup, restoreBackup, validateBackup
} from '../services/backup.js';
import { storage } from '../services/storage.js';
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
    <section className="card" style={{ marginTop: 14 }}>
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
    <div className="module">
      <section className="card">
        <h3 className="card-h">Appearance</h3>
        <div className="settings-row">
          <span>Theme</span>
          <button className="btn ghost" onClick={onToggleTheme}>
            {theme === 'dark' ? 'Dark' : 'Light'} · switch
          </button>
        </div>
      </section>

      {Capacitor.isNativePlatform() && (
        <section className="card" style={{ marginTop: 14 }}>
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

      <SyncSection onSynced={onSynced} />

      <section className="card" style={{ marginTop: 14 }}>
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
