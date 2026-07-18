// storage.js — the app's shared persistence, one of the spine services every
// module receives via its context. Backed by Capacitor Preferences, which has a
// native implementation on device and a localStorage fallback in the browser,
// so the same code runs in dev and on the phone.
import { Preferences } from '@capacitor/preferences';

export const storage = {
  async get(key, fallback = null) {
    const { value } = await Preferences.get({ key });
    if (value == null) return fallback;
    try { return JSON.parse(value); } catch { return fallback; }
  },
  async set(key, val) {
    await Preferences.set({ key, value: JSON.stringify(val) });
  },
  async remove(key) {
    await Preferences.remove({ key });
  },
  // Every key currently stored — the basis for a full backup.
  async keys() {
    const { keys } = await Preferences.keys();
    return keys || [];
  },
  async clear() {
    await Preferences.clear();
  }
};
