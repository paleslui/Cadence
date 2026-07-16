// modules/index.js — the module registry.
//
// A MODULE is a self-contained feature (vocab, reminders, later: habits,
// journal…). It lives in its own folder and plugs into the skeleton through the
// fixed contract below. The skeleton hosts whatever is registered here and knows
// nothing about any module's internals — the interface IS the contract.
//
// To add a branch later: create src/modules/<name>/index.jsx exporting an object
// of this shape, then add it to the array at the bottom. Nothing else changes.
//
/**
 * @typedef {Object} ModuleContext   Injected into every module. The shared spine.
 * @property {import('../services/storage.js').storage} storage
 * @property {import('../services/scheduler.js').scheduler} scheduler
 * @property {(moduleId: string | null) => void} navigate   Open a module, or null for dashboard.
 * @property {() => void} refresh     Ask the dashboard to re-pull summaries.
 *
 * @typedef {Object} AppModule
 * @property {string}  id             Stable slug, e.g. 'reminders'.
 * @property {string}  title          Display name.
 * @property {string}  tagline        One line shown on the dashboard tile.
 * @property {string}  accent         Hex accent color for this module.
 * @property {string}  glyph          Icon key (see components/Icons.jsx).
 * @property {boolean} [comingSoon]   If true, tile is shown but disabled.
 * @property {(ctx: ModuleContext) => Promise<string[]>} [summary]
 *                                    Optional short status lines for the tile.
 * @property {(props: { ctx: ModuleContext }) => JSX.Element} [Screen]
 *                                    The full-screen view when the module is opened.
 */

import reminders from './reminders/index.jsx';
import vocab from './vocab/index.jsx';

/** @type {AppModule[]} */
export const MODULES = [reminders, vocab];

export function getModule(id) {
  return MODULES.find(m => m.id === id) || null;
}
