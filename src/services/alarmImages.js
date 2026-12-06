// alarmImages.js — the per-alarm wallpaper store (reminders module).
//
// An alarm's background is a photo the user picks from the gallery. It is saved
// as a file in the app's own data directory (Directory.Data = the native
// getFilesDir(), where CadenceAlarmActivity reads it from by filename), NOT in
// encrypted sync and NOT base64-stuffed into Preferences: images are large and
// these alarms live on the phone anyway. The alarm record stores just the
// filename; everything here is the file side of that.
//
// On the web build there is no native file store, so these are no-ops / nulls.
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';

const isAndroid = () => Capacitor.getPlatform() === 'android';

/** Save a JPEG data URL; returns the filename to store on the alarm (or null). */
export async function saveAlarmImage(id, dataUrl) {
  if (!isAndroid() || !dataUrl) return null;
  const comma = dataUrl.indexOf(',');
  const base64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
  const name = `alarm-${id}-${Date.now()}.jpg`;
  await Filesystem.writeFile({ path: name, data: base64, directory: Directory.Data });
  return name;
}

export async function deleteAlarmImage(name) {
  if (!isAndroid() || !name) return;
  try { await Filesystem.deleteFile({ path: name, directory: Directory.Data }); } catch { /* already gone */ }
}

/** Read a stored wallpaper back as a data URL — for the editor's preview. */
export async function readAlarmImage(name) {
  if (!isAndroid() || !name) return null;
  try {
    const r = await Filesystem.readFile({ path: name, directory: Directory.Data });
    return 'data:image/jpeg;base64,' + r.data;
  } catch { return null; }
}
