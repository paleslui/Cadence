// alarmBridge.js — the JS side of the native full-screen alarm (AlarmBridge
// plugin, android/.../AlarmBridgePlugin.java). These alarms do NOT go through
// the local-notifications scheduler: that plugin can't post a full-screen
// intent. Instead the native side sets an exact AlarmManager alarm whose
// broadcast brings up the full-screen alarm screen (CadenceAlarmActivity),
// which rings/vibrates until you swipe — right to clear, left to snooze.
//
// Everything a fired alarm needs rides along as the schedule payload, so a
// snooze (set natively from the alarm screen) carries the same title, body and
// sound/vibrate choice. On the web build every method is a no-op.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { alarmClass } from './alarmClass.js';

const AlarmBridge = registerPlugin('AlarmBridge');

const isAndroid = () => Capacitor.getPlatform() === 'android';

export const fullScreenAlarm = {
  isNative: isAndroid,

  // trigger: { id:number, at:Date|number|string, title, body, sound?, vibrate?,
  //            module?, routeId?, image?, mode?, checklist?, cls? }
  // mode 'review' turns the screen into the day's checklist (checklist is a JSON
  // string [{t,d}] of title+done); the default mode is the ordinary alarm.
  // cls ('1'|'2'|'3') is the alarm's class — the Android channel it rings on, so
  // the user can give each class its own sound. Review mode ignores it (it has
  // its own channel).
  async schedule(trigger) {
    if (!isAndroid()) return;
    const at = trigger.at instanceof Date ? trigger.at.getTime()
      : typeof trigger.at === 'number' ? trigger.at
        : new Date(trigger.at).getTime();
    await AlarmBridge.schedule({
      id: trigger.id,
      at,
      title: trigger.title || 'Cadence',
      body: trigger.body || '',
      sound: trigger.sound !== false,
      vibrate: trigger.vibrate !== false,
      module: trigger.module || '',
      routeId: trigger.routeId || '',
      image: trigger.image || '',
      mode: trigger.mode || '',
      checklist: trigger.checklist || '',
      vibration: trigger.vibration || '',
      cls: alarmClass(trigger.cls)
    });
  },

  async cancel(id) {
    if (!isAndroid()) return;
    try { await AlarmBridge.cancel({ id }); } catch { /* nothing to cancel */ }
  },

  // Android 14+ gates full-screen intents behind a per-app permission. True on
  // older Android and on non-native builds (nothing to gate).
  async canUseFullScreen() {
    if (!isAndroid()) return true;
    try { const r = await AlarmBridge.canUseFullScreen(); return !!r.granted; } catch { return false; }
  },

  async openSettings() {
    if (!isAndroid()) return;
    try { await AlarmBridge.openFullScreenSettings(); } catch { /* not available */ }
  }
};
