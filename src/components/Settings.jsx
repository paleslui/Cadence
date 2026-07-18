// Settings.jsx — skeleton-level settings. Currently: appearance and backup.
// Backup lives here rather than in a module because it covers everything stored.
import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  copyBackupToClipboard, describeBackup, exportBackup, restoreBackup, validateBackup
} from '../services/backup.js';
import { storage } from '../services/storage.js';

export function Settings({ theme, onToggleTheme, alarmState, onFixAlarms }) {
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

      <section className="card" style={{ marginTop: 14 }}>
        <h3 className="card-h">Backup</h3>
        <p className="hint">
          Cadence stores everything on this device. There’s no cloud copy, and
          reinstalling the app wipes its data — so keep an export somewhere safe.
          {stats && ` Right now: ${stats.tasks} task${stats.tasks === 1 ? '' : 's'}, ${stats.dailies} daily.`}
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
