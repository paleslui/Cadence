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

  // trigger: { id:number, title, body, at:Date|number|string, extra?, largeBody?, summaryText?, channelId? }
  async schedule(trigger) {
    const at = trigger.at instanceof Date ? trigger.at : new Date(trigger.at);
    if (!Number.isSafeInteger(trigger.id) || trigger.id > INT_MAX || trigger.id < 1) {
      // Android notification ids are Java ints. Fail loudly here rather than
      // letting the native layer throw something inscrutable.
      throw new Error(`Notification id ${trigger.id} is out of range (1..${INT_MAX}).`);
    }
    await LocalNotifications.schedule({
      notifications: [{
        id: trigger.id,
        title: trigger.title,
        body: trigger.body || '',
        // Optional, Android only: the plugin turns largeBody into a
        // NotificationCompat.BigTextStyle (summaryText is its sub-line), so the
        // notification can be pulled open to its full text. Added only when
        // given — a trigger without them reaches the plugin exactly as before.
        ...(trigger.largeBody ? { largeBody: trigger.largeBody } : {}),
        ...(trigger.summaryText ? { summaryText: trigger.summaryText } : {}),
        // Android only: route this notification to a specific channel (the end
        // nudge has its own, so its sound/vibration are the user's to set).
        ...(trigger.channelId ? { channelId: trigger.channelId } : {}),
        schedule: { at, allowWhileIdle: true },
        extra: trigger.extra || {}
      }]
    });
    return trigger.id;
  },

  async cancel(id) {
    // Cancelling something that isn't scheduled is harmless, and ids saved by
    // older builds may be invalid — never let that break a delete.
    try {
      await LocalNotifications.cancel({ notifications: [{ id }] });
    } catch { /* nothing to cancel */ }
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

// Android notification ids are Java ints, so they must fit in 2^31-1. The first
// version of this multiplied a 5-digit hash by 100000 and produced ids in the
// billions — every schedule() threw on device while working fine in a browser,
// where numbers are doubles. Keep the maximum provably under the limit:
// 999 * 2_000_000 + 1_999_999 = 1_999_999_999.
export const INT_MAX = 2147483647;
const NAMESPACE_SIZE = 2000000;

// Counter rather than pure randomness: within a session ids are guaranteed
// distinct (a collision would silently replace someone else's alarm), and the
// random starting point keeps overlap with ids saved in earlier sessions unlikely.
let counter = Math.floor(Math.random() * NAMESPACE_SIZE);

export function makeId(moduleId) {
  const base = Array.from(String(moduleId))
    .reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 1000, 7);
  counter = (counter + 1) % NAMESPACE_SIZE;
  return base * NAMESPACE_SIZE + counter + 1;
}
