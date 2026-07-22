// backup.js — export/import of everything the app has stored.
//
// This exists because the app is sideloaded: there's no Play Store, no cloud,
// and an APK signed with a different key can't update an installed one — you'd
// have to uninstall, which wipes app data. A backup file is the safety net.
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { storage } from './storage.js';

export const FORMAT = 'cadence-backup';
export const VERSION = 1;

// Never written to a backup file, and never overwritten by restoring one.
//
// sync.config holds the access token and the encryption passphrase in clear
// text. Putting those in a file you're told to keep "somewhere safe" would
// quietly undo the end-to-end encryption: anyone holding the backup could
// decrypt the server's copy. They belong in a password manager instead.
//
// Keeping them out of restore matters too — a backup taken before sync was set
// up would otherwise wipe a working configuration on the device restoring it.
export const DEVICE_ONLY_KEYS = ['sync.config', 'sync.state'];

export function backupFilename(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `cadence-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`;
}

export async function buildBackup() {
  const keys = await storage.keys();
  const data = {};
  for (const k of keys) {
    if (DEVICE_ONLY_KEYS.includes(k)) continue;
    data[k] = await storage.get(k);
  }
  return { format: FORMAT, version: VERSION, exportedAt: new Date().toISOString(), data };
}

// A human-readable idea of what's in a backup, so a restore isn't a leap of faith.
export function describeBackup(obj) {
  const data = (obj && obj.data) || {};
  const all = Array.isArray(data['planner.items']) ? data['planner.items'] : [];
  const items = all.filter(i => i && !i.deleted);
  return {
    keys: Object.keys(data).length,
    tasks: items.filter(i => i.kind !== 'fixed').length,
    dailies: items.filter(i => i.kind === 'fixed').length,
    deleted: all.length - items.length,
    exportedAt: obj?.exportedAt || null
  };
}

export function validateBackup(obj) {
  if (!obj || typeof obj !== 'object') return { ok: false, error: 'That file isn’t valid JSON.' };
  if (obj.format !== FORMAT) return { ok: false, error: 'That doesn’t look like a Cadence backup.' };
  if (typeof obj.version !== 'number' || obj.version > VERSION) {
    return { ok: false, error: `Backup version ${obj.version} is newer than this app understands.` };
  }
  if (!obj.data || typeof obj.data !== 'object' || Array.isArray(obj.data)) {
    return { ok: false, error: 'The backup has no data section.' };
  }
  return { ok: true };
}

// Replace everything with the backup's contents. Deliberately destructive and
// only ever called behind an explicit confirmation.
export async function restoreBackup(obj) {
  const check = validateBackup(obj);
  if (!check.ok) throw new Error(check.error);

  // Carry this device's own sync setup across the wipe: it isn't in the backup,
  // and losing it would leave the device holding restored data it can't share.
  const keep = {};
  for (const k of DEVICE_ONLY_KEYS) {
    const v = await storage.get(k);
    if (v !== null && v !== undefined) keep[k] = v;
  }

  await storage.clear();
  for (const [k, v] of Object.entries(obj.data)) {
    if (DEVICE_ONLY_KEYS.includes(k)) continue;      // older backups may carry them
    await storage.set(k, v);
  }
  for (const [k, v] of Object.entries(keep)) await storage.set(k, v);

  return describeBackup(obj);
}

// Save/share the backup. Native gets a real file through the share sheet (so you
// can drop it in Files, a cloud folder, wherever); the browser gets a download.
export async function exportBackup() {
  const json = JSON.stringify(await buildBackup(), null, 2);
  const name = backupFilename();

  if (Capacitor.isNativePlatform()) {
    await Filesystem.writeFile({
      path: name, data: json, directory: Directory.Cache, encoding: Encoding.UTF8
    });
    const { uri } = await Filesystem.getUri({ directory: Directory.Cache, path: name });
    await Share.share({ title: 'Cadence backup', files: [uri] });
    return { method: 'share', name };
  }

  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { method: 'download', name };
}

export async function copyBackupToClipboard() {
  const json = JSON.stringify(await buildBackup(), null, 2);
  await navigator.clipboard.writeText(json);
  return json.length;
}
