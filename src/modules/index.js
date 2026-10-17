// modules/index.js — the module registry.
//
// A MODULE is a self-contained feature (planner, calendar, vocab, notes,
// reminders…). It lives in its own folder and plugs into the skeleton through the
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
 * @property {(moduleId: string | null, params?: any) => void} navigate
 *                                  Open a module, or null for the dashboard. `params` is
 *                                  handed to the module's Screen so it can open at a
 *                                  particular state (editing a specific record, say).
 * @property {() => void} refresh     Ask the dashboard to re-pull summaries.
 * @property {AppModule[]} modules    The registry, so a module can ask others for
 *                                    contributions (see todayChecks) without importing them.
 *
 * @typedef {Object} TodayCheck       Something a module wants shown for today.
 * @property {string}  id             Unique within the module.
 * @property {string}  label          Shown on the dashboard and the planner's Today view.
 * @property {boolean} done           Whether it's already satisfied today.
 * @property {'daily'|'plan'} [group] 'daily' = a fixed everyday item (default),
 *                                    'plan'  = picked for today via Ivy Lee / 1-3-5.
 * @property {string}  [meta]         Tiny badge, e.g. the Ivy rank or 1-3-5 slot.
 * @property {(ctx: ModuleContext) => Promise<any>} [toggle]
 *                                    Flip the item's done state from wherever it's shown.
 *                                    The module still owns what "done" means; callers only
 *                                    ask. Without this the row is display-only.
 * @property {{id: string, label: string, danger?: boolean,
 *             run: (ctx: ModuleContext) => Promise<any>}[]} [actions]
 *                                    Extra choices behind the row's ⋯ menu.
 *
 * @typedef {Object} Alert           Something needing one decision, shown on the
 *                                  dashboard with a single button.
 * @property {string} id
 * @property {string} label         What's wrong, e.g. "5 unfinished from yesterday".
 * @property {string} action        Button text, e.g. "Carry over".
 * @property {(ctx: ModuleContext) => Promise<any>} run   Performs the action. It may
 *                                  resolve `{ message }` — one line, in the module's own
 *                                  words, that the dashboard shows once it has run.
 *
 * @typedef {Object} TimelineEntry    Something happening at a time today.
 * @property {string} id
 * @property {Date}   at
 * @property {string} label
 *
 * @typedef {Object} AppModule
 * @property {string}  id             Stable slug, e.g. 'planner'.
 * @property {string}  title          Display name.
 * @property {string}  tagline        One line shown on the dashboard tile.
 * @property {string}  accent         Hex accent color for this module.
 * @property {string}  glyph          Icon key (see components/Icons.jsx).
 * @property {boolean} [comingSoon]   If true, tile is shown but marked.
 * @property {(ctx: ModuleContext) => Promise<string[]>} [summary]
 *                                    Short status lines for the dashboard tile.
 * @property {(ctx: ModuleContext) => Promise<TodayCheck[]>} [todayChecks]
 *                                    Today's actions, surfaced on the dashboard and by the
 *                                    planner. Tapping one navigates here. The module owns its
 *                                    own completion state — callers only read and link.
 * @property {(ctx: ModuleContext) => Promise<Alert[]>} [alerts]
 *                                    One-decision prompts for the dashboard. The
 *                                    skeleton renders them and calls run(); it never
 *                                    needs to know what the module is actually doing.
 * @property {(ctx: ModuleContext) => Promise<TimelineEntry[]>} [timeline]
 *                                    Timed entries for today, merged into the dashboard spine.
 * @property {(ctx: ModuleContext) => Promise<boolean>} [reconcile]
 *                                    Write down what the clock has already decided, for records
 *                                    that move on their own while the app sleeps (a task event's
 *                                    planned end passing). The skeleton calls it at start, on every
 *                                    return to the foreground, after every background sync and on
 *                                    its clock tick; it resolves true when it wrote something, so open views
 *                                    reload and a sync is queued. Must be idempotent: called again
 *                                    with nothing new, it writes nothing and resolves false. A write
 *                                    only the device's own bookkeeping reads (Lexicon rebuilding its
 *                                    alarm book) resolves false too: no view shows it, nothing syncs it.
 *                                    It runs on every tick, so it must be cheap when idle and must never
 *                                    prompt for a permission.
 * @property {boolean} [offSpine]     Keep this module off the dashboard spine entirely —
 *                                    its `timeline` entries AND the OS triggers it schedules.
 *                                    For modules whose alarms are prompts rather than
 *                                    appointments: the spine answers "what happens next
 *                                    today", and a nudge that could equally arrive at any
 *                                    hour is not an answer to that. It still schedules and
 *                                    still fires; it just doesn't claim a slot on the clock.
 * @property {(props: { ctx: ModuleContext, now: Date, refreshKey: number }) => JSX.Element} [Glance]
 *                                    A small live panel on the dashboard, between the spine
 *                                    and the tiles — for a module whose "now" is worth reading
 *                                    without opening it, and that offers at most one quick
 *                                    decision there (Lexicon: this week's language and words).
 *                                    It loads its own data (again when ctx changes identity or
 *                                    refreshKey moves), derives anything time-bound from `now`,
 *                                    writes only through its own module's code and calls
 *                                    ctx.refresh() after it has. If it throws while rendering,
 *                                    the dashboard drops it rather than going down with it.
 * @property {(props: { ctx: ModuleContext }) => JSX.Element} [Screen]
 *                                    The full-screen view when the module is opened.
 */

import planner from './planner/index.jsx';
import calendar from './calendar/index.jsx';
import notes from './notes/index.jsx';
import reminders from './reminders/index.jsx';
import vocab from './vocab/index.jsx';

// Order is the tile order on the dashboard: the two halves of a day's work
// first (what, then when), then the things you go to on purpose.
/** @type {AppModule[]} */
export const MODULES = [planner, calendar, vocab, notes, reminders];

export function getModule(id) {
  return MODULES.find(m => m.id === id) || null;
}
