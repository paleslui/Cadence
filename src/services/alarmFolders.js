// alarmFolders.js — reusable named sets of alarm wallpapers ("folders").
//
// A folder owns its own image files (copies, saved via alarmImages.saveAlarmImage),
// so it is independent of any alarm: deleting an alarm never touches a folder, and
// deleting a folder deletes only its own files. An alarm "uses" a folder by copying
// its images into the alarm's own set, so there is never shared ownership — the one
// thing that makes image lifecycles leak or double-free. Device-local, like the
// images themselves; nothing here syncs.
import { deleteAlarmImage } from './alarmImages.js';

const KEY = 'alarm.folders';
const rand = () => Math.random().toString(36).slice(2, 10);

export async function loadFolders(ctx) {
  return (await ctx.storage.get(KEY, [])) || [];
}
async function saveFolders(ctx, folders) {
  await ctx.storage.set(KEY, folders);
}

/** Create a folder from already-saved, folder-owned image filenames. */
export async function createFolder(ctx, name, images) {
  const folders = await loadFolders(ctx);
  const folder = { id: 'fld_' + rand(), name: (name || 'Folder').trim() || 'Folder', images: [...images] };
  await saveFolders(ctx, [...folders, folder]);
  return folder;
}

export async function getFolder(ctx, id) {
  return (await loadFolders(ctx)).find((f) => f.id === id) || null;
}

/** Delete a folder and the files it owns. */
export async function deleteFolder(ctx, id) {
  const folders = await loadFolders(ctx);
  const folder = folders.find((f) => f.id === id);
  if (folder) { for (const n of folder.images || []) await deleteAlarmImage(n); }
  await saveFolders(ctx, folders.filter((f) => f.id !== id));
}
