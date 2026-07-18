// scheduler.js — the trigger core. This is the whole reason the app is native:
// LocalNotifications fire at an exact time from the OS, survive the app being
// closed, and (allowWhileIdle) punch through Android Doze — the thing the old
// web PWA could not do reliably. Every module schedules through this one service.
import { LocalNotifications } from '@capacitor/local-notifications';
import { Capacitor } from '@capacitor/core';

export const scheduler = {
  isNative() {
    return Capacitor.isNativePlatform();
  },

  async permission() {
    const res = await LocalNotifications.checkPermissions();
    return res.display; // 'granted' | 'denied' | 'prompt'
  },

  async requestPermission() {
    const res = await LocalNotifications.requestPermissions();
    return res.display === 'granted';
  },

  // Exact alarms can be switched off per-app even when the permission is held —
  // and switching them off deletes every alarm already scheduled. So this is
  // checked on launch: silent failure is the one outcome this app can't afford.
  async exactAlarmState() {
    if (!Capacitor.isNativePlatform()) return 'granted';
    try {
      const res = await LocalNotifications.checkExactNotificationSetting();
      return res.exact_alarm || 'granted';
    } catch {
      return 'granted'; // older Android: no such setting, exact alarms just work
    }
  },

  async openExactAlarmSettings() {
    try { await LocalNotifications.changeExactNotificationSetting(); } catch { /* not available */ }
  },

  // trigger: { id:number, title, body, at:Date|number|string, extra? }
  async schedule(trigger) {
    const at = trigger.at instanceof Date ? trigger.at : new Date(trigger.at);
    await LocalNotifications.schedule({
      notifications: [{
        id: trigger.id,
        title: trigger.title,
        body: trigger.body || '',
        schedule: { at, allowWhileIdle: true },
        extra: trigger.extra || {}
      }]
    });
    return trigger.id;
  },

  async cancel(id) {
    await LocalNotifications.cancel({ notifications: [{ id }] });
  },

  // Everything the OS currently has queued — powers the dashboard's "what's next".
  async pending() {
    const res = await LocalNotifications.getPending();
    return (res.notifications || [])
      .map(n => ({
        id: n.id,
        title: n.title,
        body: n.body,
        at: n.schedule && n.schedule.at ? new Date(n.schedule.at) : null,
        extra: n.extra || {}
      }))
      .filter(n => n.at)
      .sort((a, b) => a.at - b.at);
  }
};

// LocalNotifications needs integer ids. Namespace per module so they never clash.
export function makeId(moduleId) {
  const base = Array.from(moduleId).reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 100000, 7);
  return base * 100000 + Math.floor(Math.random() * 100000);
}
