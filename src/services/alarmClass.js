// services/alarmClass.js — the three user-assignable alarm classes.
//
// A full-screen alarm belongs to a class (1, 2 or 3). Each class is a separate
// Android notification channel, so the user can give each its own sound (and
// vibration / Do-Not-Disturb behaviour) in Android settings. The day-review
// checklist has its own fixed channel and is not one of these.
//
// Stored on each alarm item as a string ('1' | '2' | '3'); normalised here so a
// missing or odd value always lands on class 1.

export const ALARM_CLASSES = ['1', '2', '3'];
export const DEFAULT_CLASS = '1';

export function alarmClass(v) {
  const s = String(v == null ? '' : v).trim();
  return ALARM_CLASSES.includes(s) ? s : DEFAULT_CLASS;
}

export const classLabel = v => 'Class ' + alarmClass(v);
