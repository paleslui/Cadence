# Cadence

A personal all-in-one: a **scheduling / trigger core** with **pluggable modules**.
Not built to ship — built for you. The core does one thing well (fire a reliable,
exact-time native notification), and every feature is a module pointed at that core.

This is increment 1: the **skeleton + dashboard**, with the native notification
pipeline wired end-to-end (a working Reminders module proves it), plus a Lexicon
tile stubbed for the next increment.

## Architecture

```
skeleton (this app)
├── services/
│   ├── scheduler.js   native LocalNotifications — the trigger core
│   ├── storage.js     Capacitor Preferences — shared persistence
│   └── time.js        formatting helpers
├── components/        dashboard, day-spine, icons  (skeleton-owned UI)
├── modules/
│   ├── index.js       the REGISTRY + the module contract (read this first)
│   ├── planner/       checklist + calendar + daily plan (the central module)
│   ├── reminders/     the seed module (functional)
│   └── vocab/         Lexicon (stub — ported next)
└── App.jsx            navigation + shared ModuleContext (dependency injection)
```

The skeleton never names a specific module. It iterates the registry, renders a
tile per module, and hands each one a `ModuleContext` (`storage`, `scheduler`,
`navigate`, `refresh`, `modules`). The contract in `src/modules/index.js` is the
boundary — see `docs/ADR-004`.

### The Planner (checklist + calendar)

One module, one data model, three views:

- **Lists** — PARA-style areas (Businesses · School · Private), and inside each,
  ABCDE priorities (A must-do → E eliminate).
- **Calendar** — month grid with per-area density dots, plus the selected day's agenda.
- **Today** — the daily plan, using either **Ivy Lee** (six tasks, ranked, done in
  order) or **1-3-5** (one big, three medium, five small). A capacity meter stops
  you overcommitting.

A task with a date *is* a calendar entry — same record, different view. Items with
a date + time can set a reminder, which schedules a real OS trigger through the core.

### How other modules plug into the checklist

Any module can offer a daily check without the planner knowing it exists:

```js
// in src/modules/<name>/index.jsx
async function dailyChecks(ctx) {
  const done = await hasDoneItToday(ctx);
  return [{ id: 'my-daily', label: 'Do the thing', done }];
}
export default { id: 'mymodule', /* … */, dailyChecks };
```

It then appears under **Planner → Today → Daily checks**, and tapping it opens that
module. Lexicon already does this. A module can also implement `timeline(ctx)` to
put timed entries on the dashboard's day-spine. Both hooks are optional and
read-only — see `docs/ADR-007`.

## Run it in the browser (fast dev loop)

```bash
npm install
npm run dev        # opens a local dev server with hot reload
```
In the browser, Capacitor's plugins use web fallbacks, so the UI works but
notifications are best-effort — the real thing is the Android build below.

## Build the Android app (reliable notifications)

Prerequisite: **Android Studio** installed on your Mac (it bundles the JDK + SDK).

```bash
npm install
npm run build              # produce dist/
npx cap add android        # first time only — scaffolds the native project
npx cap sync               # copy web build + plugins into the native project
npx cap open android       # opens Android Studio
```

In Android Studio: let Gradle finish, then **Run** on a connected device, or
**Build → Build Bundle(s)/APK(s) → Build APK(s)** to get an installable file.

### Sideloading onto GrapheneOS

Transfer the built APK to the phone and open it. GrapheneOS will ask you to allow
installing from that source — allow it, install, launch. On first run Cadence asks
for notification permission (Android 13+ requires it); grant it. Then open
Reminders → **Test in 1 min** and lock your phone — the notification should fire
on time, from the OS, even with the app closed. That is the whole point: this path
does not depend on the browser background wake-up that GrapheneOS was throttling.

Whenever you change the web code, re-run `npm run build && npx cap sync`, then
rebuild in Android Studio.

## Add a module later (the whole workflow)

1. Create `src/modules/<name>/index.jsx` exporting an object matching the
   `AppModule` contract in `src/modules/index.js` (id, title, tagline, accent,
   glyph, a `Screen`, optional `summary`).
2. Register it: add it to the `MODULES` array in `src/modules/index.js`.
3. That's it — a tile appears on the dashboard and it can schedule triggers
   through `ctx.scheduler`. The skeleton needs no changes.

## Definition of Done (increment 1)

Skeleton with a real module registry and injected context · dashboard with the
day-spine fed by actual pending OS triggers · one functional module (Reminders)
exercising permission → schedule → cancel · one stub module proving a second tile
drops in cleanly · native build documented · decisions recorded in `docs/`.

## Next increments (rough order)

1. **Cross-device sync** (laptop + phone). Currently unsolved: storage is on-device,
   so the phone and a laptop browser hold separate data. This is a real architectural
   decision — see "Open question" below.
2. Port **Lexicon** into the vocab module: word bank + the daily trigger via the
   shared scheduler + spaced repetition. Its `dailyChecks` hook is already wired.
3. **Habit tracker** module (streaks, daily check-ins → scheduled nudges).
4. A proper status-bar notification icon, and app launcher icons.
5. Consider SQLite (`@capacitor-community/sqlite`) if a module outgrows key-value
   storage (see `docs/ADR-004` note on storage).

## Open question — laptop + phone sync

The native build gives reliable notifications but stores data on-device, so a phone
and a laptop won't see the same tasks. Options, roughly in order of effort:

- **Manual export/import** of a JSON snapshot — trivial, but not really sync.
- **A hosted sync store** (e.g. Supabase/Firebase, or a small API on Hostpoint) with
  the app staying local-first and syncing in the background. Most flexible, needs
  a backend and an account model.
- **A sync-native local database** (e.g. CouchDB/PouchDB replication) — designed for
  exactly this, at the cost of a heavier dependency.

Whatever we choose, it slots behind `services/storage.js` so modules don't change.
