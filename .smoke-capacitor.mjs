// scratch: stand-ins for the Capacitor plugins, so the module's storage-facing
// hooks can be exercised under node. Preferences is a Map; the rest is inert.
const store = new Map();
export const Preferences = {
  async get({ key }) { return { value: store.has(key) ? store.get(key) : null }; },
  async set({ key, value }) { store.set(key, value); },
  async remove({ key }) { store.delete(key); },
  async keys() { return { keys: [...store.keys()] }; },
  async clear() { store.clear(); }
};
export const LocalNotifications = {
  async checkPermissions() { return { display: 'granted' }; },
  async requestPermissions() { return { display: 'granted' }; },
  async checkExactNotificationSetting() { return { exact_alarm: 'granted' }; },
  async changeExactNotificationSetting() {},
  async schedule() {},
  async cancel() {},
  async getPending() { return { notifications: [] }; }
};
export const Capacitor = { isNativePlatform: () => false };
// services/widget.js registers its native plugin at import; anything that pulls
// in App.jsx needs these too (and backup.js the filesystem/share ones).
export function registerPlugin() { return new Proxy({}, { get: () => async () => ({}) }); }
export const Filesystem = {};
export const Directory = {};
export const Encoding = {};
export const Share = {};
