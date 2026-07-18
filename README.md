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

### One-time setup on this Mac

Nothing Android-related is installed yet — `java`, the SDK and Android Studio are
all missing. Install **Android Studio** (it bundles a JDK and the SDK):

```bash
brew install --cask android-studio     # or download from developer.android.com
```

Open it once and let it finish the first-run SDK download. Then set:

```bash
export ANDROID_HOME="$HOME/Library/Android/sdk"
export PATH="$ANDROID_HOME/platform-tools:$PATH"
```

> **Note on this machine:** your shell exports `NODE_ENV=production`, which makes
> `npm install` delete devDependencies (including Vite). In this project always
> use `npm install --include=dev`, or unset it in `~/.zshrc`.

### Build and run

```bash
npm install --include=dev
npm run build          # web assets -> dist/
npx cap sync android   # copy dist/ + plugins into the native project
npx cap open android   # opens Android Studio
```

In Android Studio: wait for Gradle, then **Run** with the phone connected, or
**Build → Build Bundle(s)/APK(s) → Build APK(s)** for a file to sideload.

Re-run `npm run build && npx cap sync android` after any web change.

### Signing — read this before the first install

Android refuses to update an app signed with a different key. If you rebuild with
a new keystore you must **uninstall first, which erases all app data**. So:

1. Create one keystore and never replace it:
   ```bash
   keytool -genkey -v -keystore ~/keys/cadence.keystore \
     -alias cadence -keyalg RSA -keysize 2048 -validity 10000
   ```
2. Back up that file *and* its password somewhere safe (not this repo — `.gitignore`
   blocks `*.keystore` and `*.jks` deliberately).
3. Export a backup from Settings → Backup before any risky reinstall.

### Installing on GrapheneOS

Transfer the APK and open it; allow installation from that source when asked.
On first launch Cadence asks for notification permission (required from Android 13).

Because there's no Play Store, updates are manual. Two workable routes:

- **Manual:** copy each new APK to the phone and open it (same signing key = updates
  in place, data preserved).
- **Obtainium:** publish signed APKs as GitHub releases and point Obtainium at the
  repo; it then notifies you of updates. Much less friction if you iterate often.

### Why the manifest matters

`android/` is committed to git on purpose. `AndroidManifest.xml` declares:

- **`USE_EXACT_ALARM`** — granted at install on Android 14+, intended for alarm and
  calendar apps. Without it, reminders degrade to inexact and fire "sometime around"
  the right time.
- **`SCHEDULE_EXACT_ALARM`** — the Android 12–13 equivalent. From Android 13 it is
  *denied by default* and must be allowed under Settings › Apps › Cadence ›
  Alarms & reminders.

Regenerating the native project would silently drop these, which is why it's tracked.

Even when granted, exact notifications can be switched off per-app — and doing so
**deletes every alarm already scheduled**. Cadence checks that setting on launch and
whenever it returns to the foreground, and shows a warning on the dashboard rather
than going quiet.

The local-notifications plugin contributes `POST_NOTIFICATIONS`, `WAKE_LOCK`,
`RECEIVE_BOOT_COMPLETED` and a boot receiver, so alarms survive a reboot.

### How repeating reminders are scheduled

Android's *repeating* alarms are inexact by design, which would undo the whole point
of going native. So each occurrence is scheduled as its own exact alarm: a rolling
14-day window per item (`REMIND_HORIZON`), refilled whenever the app is opened, with
days you've already ticked off skipped. See `plannedAlarms()` in
`src/modules/planner/model.js` — it's a pure function so the policy is testable
without a device.

## Backup

Settings (gear icon on the dashboard) → **Backup**. Export writes a JSON snapshot of
everything stored; on the phone it goes through the share sheet, in a browser it
downloads. Restore validates the file, shows what it contains, and asks before
overwriting.

This matters more than usual here: the app is sideloaded, stores everything
on-device, and has no cloud copy — so a keystore mistake or a reinstall is
unrecoverable without an export.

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
