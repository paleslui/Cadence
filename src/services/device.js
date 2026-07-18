// device.js — a stable id for this installation.
//
// Needed before any sync exists: when two devices edit the same data, each
// change has to be attributable to a device, both to resolve conflicts and to
// let a device recognise its own writes coming back. Generating it now means the
// id is already in place (and in backups) by the time sync arrives.
import { storage } from './storage.js';

const KEY = 'app.deviceId';
let cached = null;

export async function deviceId() {
  if (cached) return cached;
  let id = await storage.get(KEY);
  if (!id) {
    id = 'dev_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    await storage.set(KEY, id);
  }
  cached = id;
  return id;
}

// Synchronous best-effort for hot paths; resolves properly once warmed up.
export function deviceIdSync() { return cached; }
export function warmDeviceId() { return deviceId().catch(() => null); }
